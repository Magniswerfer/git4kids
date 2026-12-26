// The logbook writes itself. This turns a pile of small changes into steps a person would
// recognise ("Ada worked on Cat for ten minutes"), and says what happened as plain facts.
// The facts are put into words, in Danish or English, by whoever shows them.
import { apart } from "./state.ts";
import type { Node, State } from "./state.ts";
import type { Page, Project, Star } from "./project.ts";
import { MAIN, laneOf, momentAfter } from "./project.ts";
import type { Change, Did, Json, Seen } from "./types.ts";
import { ROOT } from "./types.ts";

export type Fact =
  | { k: "new" | "gone"; what: What; name: string; in?: string }
  | { k: "renamed"; what: What; from: string; to: string; in?: string }
  | { k: "redrawn"; what: "costume" | "backdrop" | "sound"; name: string; in?: string }
  | { k: "value"; in: string; from: string; to: string; of?: string }
  | { k: "blocks"; in: string; added: number; removed: number; moved: number }
  | { k: "lines"; in: string; added: number; removed: number; changed: number }
  | { k: "wrote"; in: string; text: string }
  | { k: "did"; did: Did };
export type What = "file" | "sprite" | "costume" | "backdrop" | "sound" | "variable" | "list" | "message" | "script" | "block" | "function" | "comment";

export interface Step {
  /** The first change in it; steps never lose this name while they grow. */
  id: string;
  who: string;
  lane: string;
  start: number;
  end: number;
  changes: string[];
  /** The project just after, and the same without this step (so what others did meanwhile is in both). */
  before: Seen;
  after: Seen;
  facts: Fact[];
  off: "all" | "some" | null;
}

export type Entry =
  | { t: "step"; when: number; step: Step }
  | { t: "page"; when: number; page: Page }
  | { t: "star"; when: number; star: Star };

const PAUSE = 10 * 60_000;
const LONGEST = 45 * 60_000;

const joined = (a: Seen, b: Seen): Seen => {
  const out = { ...a };
  for (const k in b) out[k] = Math.max(out[k] ?? 0, b[k]);
  return out;
};

/** Groups what one person did in one go. */
export function stepsOf(p: Project, lane: string): Step[] {
  const v = p.view(lane);
  const out: Step[] = [];
  const open = new Map<string, Step>();
  const { state } = p.shown(lane);
  const parts = new Map<Step, Change[]>();
  const stars = [...p.stars.values()].filter((s) => s.lane === lane && !s.removed).map((s) => s.when).sort((a, b) => a - b);
  for (const c of v.changes) {
    if (laneOf(c.stream) !== lane) continue;
    // The same person at the same computer, also when an editor and a folder were saved side by side.
    const key = `${c.who}|${c.stream.replace(/\.\d+$/, "")}`;
    const last = open.get(key);
    const plain = !c.did || ["undo", "redo", "room"].includes(c.did.k);
    // Undoing something that was made a moment ago is part of the same sitting.
    const fits = last && plain && Math.abs(c.when - last.end) < PAUSE && c.when - last.start < LONGEST && !stars.some((t) => t > last.end && t <= c.when);
    if (fits) {
      last.changes.push(c.id);
      last.end = Math.max(last.end, c.when);
      last.after = joined(last.after, momentAfter(c));
      parts.get(last)!.push(c);
      continue;
    }
    const step: Step = { id: c.id, who: c.who, lane, start: c.when, end: c.when, changes: [c.id], before: c.seen, after: momentAfter(c), facts: [], off: null };
    out.push(step);
    parts.set(step, [c]);
    // What a project started out as stands alone; otherwise "made the file" would hide the first work on it.
    if (plain && c !== v.changes[0]) open.set(key, step);
    else open.delete(key);
  }
  for (const s of out) {
    const off = s.changes.filter((c) => v.off.has(c)).length;
    s.off = off === 0 ? null : off === s.changes.length ? "all" : "some";
    s.facts = factsOf(state, parts.get(s)!);
    s.before = { ...s.after };
    for (const c of parts.get(s)!) if (c.n - 1 < (s.before[c.stream] ?? 0)) { if (c.n > 1) s.before[c.stream] = c.n - 1; else delete s.before[c.stream]; }
  }
  return out.filter((s) => s.facts.length);
}

/** Everything in a lane, oldest first: what the project noticed, and what people wrote. */
export function storyOf(p: Project, lane: string): Entry[] {
  const out: Entry[] = stepsOf(p, lane).map((step) => ({ t: "step", when: step.end, step }));
  for (const page of p.pages.values()) if (!page.removed && page.lane === lane) out.push({ t: "page", when: page.when, page });
  for (const star of p.stars.values()) if (!star.removed && star.lane === lane) out.push({ t: "star", when: star.when, star });
  return out.sort((a, b) => a.when - b.when);
}

const valueBefore = (n: Node, key: string, by: Change): Json | undefined => {
  const past = n.past.get(key) ?? [];
  for (let i = past.length - 1; i >= 0; i--) if (past[i].by.id === by.id) {
    for (let j = i - 1; j >= 0; j--) if (past[j].by.id !== by.id && !apart(past[j].by, by)) return past[j].val;
    return undefined;
  }
  return undefined;
};
const newest = (n: Node | undefined, key: string): Json | undefined => n?.now.get(key)?.at(-1)?.val ?? n?.past.get(key)?.at(-1)?.val;
const nameOf = (n: Node | undefined): string => String(newest(n, "name") ?? "");

/** The sprite, or the file, that something belongs to. */
function homeOf(state: State, id: string): Node | undefined {
  for (let n = state.nodes.get(id), hops = 0; n && n.id !== ROOT && hops < 5000; hops++, n = state.nodes.get(n.parent)) {
    if (n.kind === "sprite" || n.kind === "stage" || n.parent === ROOT) return n;
  }
  return undefined;
}

const MEDIA: Record<string, What> = { costume: "costume", sound: "sound", var: "variable", list: "list", cast: "message", sprite: "sprite", comment: "comment" };
const FUNCTION = /^(?:export\s+)?(?:async\s+)?(?:def|function\*?|class|void|int|fn|func)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u;

/** A plain value out of the way Scratch and Blockly write them. Null when there is nothing short to show. */
export function sayValue(state: State, v: Json | undefined): string | null {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.length > 60 ? `${v.slice(0, 57)}…` : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return typeof v[0] === "number" ? sayValue(state, v[1]) : sayValue(state, v[0]);
  if (typeof v.ref === "string") return nameOf(state.nodes.get(v.ref)) || null;
  if (v.f && typeof v.f === "object") return sayValue(state, Object.values(v.f as Record<string, Json>)[0]);
  if (v.fields && typeof v.fields === "object") return sayValue(state, Object.values(v.fields as Record<string, Json>)[0]);
  if ("t" in v) return sayValue(state, v.t);
  return null;
}

export function factsOf(state: State, changes: Change[]): Fact[] {
  const added = new Set<string>(), gone = new Set<string>(), moved = new Set<string>();
  const set = new Map<string, { id: string; key: string; from: Json | undefined; to: Json }>();
  const did: Fact[] = [];
  const undone = new Set(changes.flatMap((c) => (c.did?.k === "undo" ? c.did.of : [])));
  for (const c of changes) if (c.did?.k === "redo") c.did.of.forEach((x) => undone.delete(x));
  for (const c of changes) {
    if (undone.has(c.id)) continue;
    if (c.did) {
      // Undoing within the same sitting leaves nothing to tell.
      if ((c.did.k === "undo" || c.did.k === "redo") && c.did.of.every((x) => changes.some((y) => y.id === x))) continue;
      did.push({ k: "did", did: c.did });
      if (c.did.k !== "bring") continue;
    }
    for (const op of c.ops) {
      if (op.o === "add") { if (gone.has(op.id)) gone.delete(op.id); else added.add(op.id); }
      else if (op.o === "del") for (const id of op.ids) { if (added.has(id)) added.delete(id); else gone.add(id); }
      else if (op.o === "move") moved.add(op.id);
      else if (op.o === "set") {
        const n = state.nodes.get(op.id);
        const k = `${op.id}\n${op.key}`, was = set.get(k);
        if (n && op.key[0] !== "~") set.set(k, { id: op.id, key: op.key, from: was ? was.from : valueBefore(n, op.key, c), to: op.to });
      }
    }
  }
  const facts: Fact[] = [];
  const get = (id: string) => state.nodes.get(id);
  const under = (id: string, all: Set<string>): boolean => {
    for (let n = get(id), hops = 0; n && hops < 5000; hops++) { n = get(n.parent); if (n && n.kind !== "script" && n.kind !== "block" && all.has(n.id)) return true; }
    return false;
  };
  const blocks = new Map<string, { added: number; removed: number; moved: number }>();
  const lines = new Map<string, { added: number; removed: number; changed: number }>();
  const home = (id: string) => nameOf(homeOf(state, id));
  const count = <T extends object>(m: Map<string, T>, k: string, zero: T): T => { let x = m.get(k); if (!x) m.set(k, (x = zero)); return x; };
  const inBlocks = (id: string) => count(blocks, home(id), { added: 0, removed: 0, moved: 0 });
  const inLines = (id: string) => count(lines, home(id), { added: 0, removed: 0, changed: 0 });
  const wrote: Fact[] = [];

  const each = (ids: Set<string>, k: "new" | "gone") => {
    for (const id of ids) {
      const n = get(id);
      if (!n || under(id, ids)) continue;
      if (n.kind === "block") { if (!newest(n, "shadow")) inBlocks(id)[k === "new" ? "added" : "removed"]++; }
      else if (n.kind === "line") {
        const t = String(newest(n, "t") ?? "");
        if (!t.trim()) continue;
        inLines(id)[k === "new" ? "added" : "removed"]++;
        const f = FUNCTION.exec(t);
        if (f) facts.push({ k, what: "function", name: f[1], in: home(id) });
        else if (k === "new" && wrote.length < 1) wrote.push({ k: "wrote", in: home(id), text: t.slice(0, 80) });
      } else if (n.parent === ROOT) facts.push({ k, what: "file", name: nameOf(n) });
      else if (MEDIA[n.kind]) facts.push({ k, what: n.kind === "costume" && get(n.parent)?.kind === "stage" ? "backdrop" : MEDIA[n.kind], name: n.kind === "comment" ? String(newest(n, "text") ?? "").slice(0, 60) : nameOf(n), ...(n.kind === "sprite" ? {} : { in: home(id) }) });
    }
  };
  each(added, "new");
  each(gone, "gone");
  for (const id of moved) {
    const n = get(id);
    if (n?.kind === "block" && !added.has(id) && !gone.has(id)) inBlocks(id).moved++;
  }
  const values: Fact[] = [];
  for (const { id, key, from, to } of set.values()) {
    const n = get(id);
    if (!n || added.has(id) || gone.has(id) || under(id, added)) continue;
    if (key === "name") facts.push({ k: "renamed", what: n.parent === ROOT ? "file" : MEDIA[n.kind] ?? "file", from: String(from ?? ""), to: String(to), ...(n.kind === "sprite" || n.parent === ROOT ? {} : { in: home(id) }) });
    else if (key === "pic") facts.push({ k: "redrawn", what: n.kind === "sound" ? "sound" : get(n.parent)?.kind === "stage" ? "backdrop" : "costume", name: nameOf(n), in: home(id) });
    else if (n.kind === "line") { if (key === "t") inLines(id).changed++; if (key === "t") values.push({ k: "value", in: home(id), from: String(from ?? ""), to: String(to) }); }
    else if (n.kind === "block") {
      const a = sayValue(state, from), b = sayValue(state, to);
      if (a && b && a !== b) values.push({ k: "value", in: home(id), from: a, to: b, of: String(newest(n, "op") ?? "") });
      else inBlocks(id);
    }
  }
  if (values.length <= 3) facts.push(...values);
  else for (const f of values) if (f.k === "value" && f.of !== undefined) count(blocks, f.in, { added: 0, removed: 0, moved: 0 }).moved++;
  for (const [name, n] of blocks) if (n.added + n.removed + n.moved) facts.push({ k: "blocks", in: name, ...n });
  for (const [name, n] of lines) if (n.added + n.removed || (n.changed && values.length > 3)) facts.push({ k: "lines", in: name, ...n });
  return [...did, ...facts, ...wrote];
}

// ------------------------------------------------------------ finding things

export interface Hit { step: string; when: number; who: string; text: string; in: string; still: boolean }

/** Looks through everything that was ever there, including what has been taken away since. */
export function findIn(p: Project, lane: string, words: string): Hit[] {
  const want = words.trim().toLowerCase();
  if (!want) return [];
  const { state, things } = p.shown(lane);
  const stepOf = new Map<string, string>();
  for (const s of stepsOf(p, lane)) for (const c of s.changes) stepOf.set(c, s.id);
  const hits: Hit[] = [];
  for (const n of state.nodes.values()) {
    if (n.id === ROOT) continue;
    for (const [key, past] of n.past) {
      if (key[0] === "~") continue;
      for (const e of past) {
        const t = sayValue(state, e.val);
        if (!t || !t.toLowerCase().includes(want)) continue;
        hits.push({ step: stepOf.get(e.by.id) ?? e.by.id, when: e.by.when, who: e.by.who, text: t, in: nameOf(homeOf(state, n.id)), still: things.has(n.id) && n.now.get(key)?.at(-1)?.by.id === e.by.id });
      }
    }
  }
  for (const page of p.pages.values()) if (!page.removed && `${page.text ?? ""} ${page.ask ?? ""}`.toLowerCase().includes(want)) hits.push({ step: page.id, when: page.when, who: page.who, text: page.text ?? "", in: "", still: true });
  return hits.sort((a, b) => b.when - a.when).slice(0, 200);
}

export interface Maker { who: string; when: number; change: string }

/** Who wrote each line of a file, in order. */
export function makersOf(p: Project, lane: string, file: string): Maker[] {
  const { things, state } = p.shown(lane);
  const f = (things.get(ROOT)!.kids.files ?? []).map((id) => things.get(id)!).find((x) => x.props.name === file);
  return (f?.kids.lines ?? []).map((id) => {
    const n = state.nodes.get(id), by = n?.now.get("t")?.at(-1)?.by ?? n?.addedBy;
    return { who: by?.who ?? "", when: by?.when ?? 0, change: by?.id ?? "" };
  });
}

/** How many of the things in the project now were made by whom. */
export function sharesOf(p: Project, lane = MAIN): Record<string, number> {
  const { things, state } = p.shown(lane);
  const out: Record<string, number> = {};
  for (const t of things.values()) {
    if (t.kind !== "line" && t.kind !== "block" && t.kind !== "costume" && t.kind !== "sound") continue;
    const who = state.nodes.get(t.id)?.addedBy.who;
    if (who) out[who] = (out[who] ?? 0) + 1;
  }
  return out;
}
