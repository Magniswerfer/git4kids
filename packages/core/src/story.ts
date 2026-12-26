// The logbook writes itself. This turns a pile of small changes into steps a person would
// recognise ("Ada worked on Cat for ten minutes"), and says what happened as plain facts.
// The facts are put into words, in Danish or English, by whoever shows them.
import { State, apart, saw } from "./state.ts";
import { same } from "./look.ts";
import type { Node } from "./state.ts";
import type { Page, Project, Star } from "./project.ts";
import { MAIN, laneOf, momentAfter } from "./project.ts";
import type { Change, Did, Json, Op, Seen } from "./types.ts";
import { ROOT } from "./types.ts";

export type Fact =
  /** `back`: it was there before, and has been brought back. */
  | { k: "new" | "gone"; what: What; name: string; in?: string; back?: boolean }
  | { k: "renamed"; what: What; from: string; to: string; in?: string }
  | { k: "redrawn"; what: "costume" | "backdrop" | "sound"; name: string; in?: string }
  | { k: "value"; in: string; from: string; to: string; of?: string }
  | { k: "blocks"; in: string; added: number; removed: number; moved: number; back?: boolean }
  | { k: "lines"; in: string; added: number; removed: number; changed: number; text?: string; back?: boolean }
  /** Somebody took it away while `who` was working on it. So it is still there. */
  | { k: "stayed"; who: string; of: Fact }
  | { k: "did"; did: Did };
export type What = "file" | "sprite" | "costume" | "backdrop" | "sound" | "variable" | "list" | "message" | "script" | "block" | "function" | "comment";

export interface Step {
  /** The first change in it; steps never lose this name while they grow. */
  id: string;
  who: string;
  lane: string;
  start: number;
  end: number;
  /** What its switch works on: everything in it, apart from what was undone on the way. */
  changes: string[];
  /** The project just after, and the same without this step (so what others did meanwhile is in both). */
  before: Seen;
  after: Seen;
  facts: Fact[];
  off: "all" | "some" | null;
  /** Who switched it off. */
  offBy?: string;
  /** Later steps that are all about something this one made: without this one, they are not on show either. */
  holds?: string[];
  /** It is on, but the step it was built on is switched off. */
  under?: string;
}

export type Entry =
  | { t: "step"; when: number; step: Step }
  | { t: "page"; when: number; page: Page }
  | { t: "star"; when: number; star: Star };

const PAUSE = 10 * 60_000;
const LONGEST = 45 * 60_000;
/** What was gone again before that was only typing. */
const STOOD = 20_000;

const joined = (a: Seen, b: Seen): Seen => {
  const out = { ...a };
  for (const k in b) out[k] = Math.max(out[k] ?? 0, b[k]);
  return out;
};

/** Switching and undoing show on the steps they are about; lines of their own would only be clutter. */
const quiet = (c: Change): boolean => ["undo", "redo", "off", "on"].includes(c.did?.k ?? "");

/** Which places a change was made in: lines close to each other in a file, or one script, or one drawing. */
function placesIn(state: State): (c: Change) => { at: string[]; around: string[] } {
  const row = new Map<string, number>();
  const rowOf = (n: Node): number => {
    if (!row.has(n.id)) (state.listOf(n) ?? []).forEach((id, i) => row.set(id, i));
    return row.get(n.id) ?? -1;
  };
  return (c) => {
    const at = new Set<string>(), around = new Set<string>();
    const touch = (id: string) => {
      const n = state.nodes.get(id);
      if (!n) return;
      if (n.kind === "line") {
        const i = rowOf(n);
        at.add(`${n.parent} ${i}`);
        for (let k = -3; k <= 3; k++) around.add(`${n.parent} ${i + k}`);
        return;
      }
      for (let x: Node | undefined = n, hops = 0; x && x.id !== ROOT && hops < 5000; hops++, x = state.nodes.get(x.parent)) {
        const up = state.nodes.get(x.parent);
        if (x.kind === "block" && up) continue;
        at.add(x.id); around.add(x.id);
        return;
      }
    };
    for (const op of c.ops) {
      if (op.o === "set") { if (op.key[0] !== "~") touch(op.id); }
      else if (op.o === "add" || op.o === "move") touch(op.id);
      else if (op.o === "del" || op.o === "back") op.ids.forEach(touch);
    }
    return { at: [...at], around: [...around] };
  };
}

/** Groups what one person did in one place in one go. Each of these gets a switch of its own. */
export function stepsOf(p: Project, lane: string): Step[] {
  const v = p.view(lane);
  const { state } = p.shown(lane);
  const wordOn = new Map([...v.words].map(([id, by]) => [id, by[0]]));
  const all = withAll(p, lane);
  const places = placesIn(state);
  type Sitting = { step: Step; parts: Change[]; around: Set<string> };
  const out: Sitting[] = [];
  const open = new Map<string, Sitting>();
  /** Takes away what was made in the same sitting, after it had been there for a while: told together, both would vanish. */
  const takesBack = (c: Change, parts: Change[]): boolean => c.ops.some((op) => op.o === "del" && op.ids.some((id) => {
    const n = all.nodes.get(id);
    if (!n || (n.kind !== "line" && n.kind !== "block")) return !!n && n.kind !== "script";
    if (!parts.includes(n.addedBy) || c.when - n.addedBy.when < STOOD) return false;
    return n.kind === "block" ? !newest(n, "shadow") : (n.past.get("t") ?? []).some((e) => String(e.val).trim());
  }));
  // A star, or something written down, is about what was there at that point. What comes after is something new.
  const marks: { when: number; who: string | null }[] = [...p.stars.values()].filter((s) => s.lane === lane && !s.removed).map((s) => ({ when: s.when, who: null }));
  for (const x of p.pages.values()) if (x.lane === lane && !x.removed && x.kind !== "tip" && x.kind !== "feedback") marks.push({ when: x.when, who: x.who });
  for (const c of v.changes) {
    if (laneOf(c.stream) !== lane || quiet(c)) continue;
    // The same person at the same computer, also when an editor and a folder were saved side by side.
    const key = `${c.who}|${c.stream.replace(/\.\d+$/, "")}`;
    const last = open.get(key);
    if (c.did?.k === "room" && last?.parts.some((x) => c.did!.k === "room" && (c.did as { of: string[] }).of.includes(x.id))) { last.parts.push(c); continue; }
    const { at, around } = places(c);
    const fits = last && !c.did && Math.abs(c.when - last.step.end) < PAUSE && c.when - last.step.start < LONGEST
      && (!at.length || at.some((x) => last.around.has(x)))
      && !marks.some((m) => m.when > last.step.end && m.when <= c.when && (m.who === null || m.who === c.who))
      // Somebody flipped its switch, or went back to before it: then it is finished.
      && !last.parts.some((x) => { const w = wordOn.get(x.id); return !!w && w.did?.k !== "undo" && saw(c, w); })
      && !takesBack(c, last.parts);
    if (fits) {
      last.parts.push(c);
      last.step.end = Math.max(last.step.end, c.when);
      around.forEach((x) => last.around.add(x));
      continue;
    }
    const now: Sitting = { step: { id: c.id, who: c.who, lane, start: c.when, end: c.when, changes: [], before: c.seen, after: c.seen, facts: [], off: null }, parts: [c], around: new Set(around) };
    out.push(now);
    // What a project started out as stands alone; otherwise "made the file" would hide the first work on it.
    if (!c.did && c !== v.changes[0]) open.set(key, now);
    else open.delete(key);
  }
  // What was undone on the way is a step of its own, switched off: the switch of the rest must never put it back.
  const undone = (c: Change) => wordOn.get(c.id)?.did?.k === "undo";
  const apiece = out.flatMap(({ step, parts }) => {
    const real = parts.filter((c) => c.did?.k !== "room"), isOff = (c: Change) => wordOn.has(c.id);
    // Something was written and taken out again, and now only one of the two counts: then they are told one by one.
    const half = real.some(isOff) && !real.every(isOff) && !factsOf(state, real, all).length ? isOff : undone;
    return [real.filter((c) => !half(c)), real.filter(half)].filter((x) => x.length).map((live) => ({
      live, mine: parts.filter((c) => live.includes(c) || (c.did?.k === "room" && c.did.of.every((x) => live.some((l) => l.id === x)))),
      step: { ...step, id: live[0].id, start: live[0].when, end: Math.max(...live.map((c) => c.when)) },
    }));
  });
  // What was taken away while somebody else was working on it, and so is still there.
  const stayed = new Map<string, { ids: Set<string>; who: string }>();
  for (const { k, thing, with: x } of p.shown(lane).notes) if (k === "kept" && x) {
    const by = String(x.by), who = String(x.who), had = stayed.get(by) ?? { ids: new Set(), who };
    for (const op of p.change(by)?.ops ?? []) if (op.o === "del" && op.ids.includes(thing)) op.ids.forEach((id) => had.ids.add(id));
    stayed.set(by, had);
  }
  const wasOff: WasOff = (a, b) => { const w = wordOn.get(a.id); return !!w && saw(b, w); };
  const tell = (changes: Change[]): Fact[] => {
    if (!changes.some((c) => stayed.has(c.id))) return factsOf(state, changes, all, wasOff);
    const only = (c: Change, still: boolean): Change => ({ ...c, ...(still ? { did: undefined } : {}), ops: c.ops.flatMap((op): Op[] => (op.o !== "del" ? (still ? [] : [op]) : [{ ...op, ids: op.ids.filter((id) => !!stayed.get(c.id)?.ids.has(id) === still) }])) });
    return [...factsOf(state, changes.map((c) => only(c, false)), all, wasOff), ...changes.flatMap((c) => (stayed.has(c.id) ? factsOf(state, [only(c, true)], all, wasOff).map((of): Fact => ({ k: "stayed", who: stayed.get(c.id)!.who === c.who ? "" : stayed.get(c.id)!.who, of })) : []))];
  };
  for (const { step: s, live, mine } of apiece) {
    s.changes = mine.map((c) => c.id);
    const off = live.filter((c) => wordOn.has(c.id));
    s.off = off.length === 0 ? null : off.length === live.length ? "all" : "some";
    const by = off.length ? wordOn.get(off.at(-1)!.id)!.who : undefined;
    if (by) s.offBy = by;
    s.facts = tell(mine);
    s.after = momentAfter(mine[mine.length - 1]);
    for (const c of mine) s.after = joined(s.after, momentAfter(c));
    s.before = { ...s.after };
    for (const c of mine) if (c.n - 1 < (s.before[c.stream] ?? 0)) { if (c.n > 1) s.before[c.stream] = c.n - 1; else delete s.before[c.stream]; }
  }
  const steps = apiece.map((x) => x.step).filter((s) => s.facts.length).sort((a, b) => a.end - b.end);
  hangTogether(p, lane, steps, all);
  return steps;
}

/** Which steps are about something that another step made. A line in a function, a block in a sprite. */
function hangTogether(p: Project, lane: string, steps: Step[], all: State): void {
  const { changes, order } = p.view(lane), stepOf = new Map<string, Step>(), byId = new Map(changes.map((c) => [c.id, c]));
  for (const s of steps) for (const c of s.changes) stepOf.set(c, s);
  const madeIn = (n: Node): Step | undefined => stepOf.get(n.addedBy.id) ?? stepOf.get(order.came(n.addedBy).id);
  const known = new Map<string, Set<Step>>();
  /** The steps that made this thing, and everything it is in. */
  const above = (id: string, hops = 0): Set<Step> => {
    const have = known.get(id);
    if (have) return have;
    const n = all.nodes.get(id), out = new Set<Step>();
    if (n && id !== ROOT && hops < 5000) { for (const s of above(n.parent, hops + 1)) out.add(s); const m = madeIn(n); if (m) out.add(m); }
    known.set(id, out);
    return out;
  };
  for (const s of steps) {
    let on: Step[] | null = null;
    for (const id of s.changes) for (const op of byId.get(id)?.ops ?? []) {
      if (op.o !== "add" && op.o !== "set" && op.o !== "move" && op.o !== "del" && op.o !== "back") { if (op.o === "join" || op.o === "off" || op.o === "on") on = []; continue; }
      for (const at of op.o === "add" ? [op.at.in] : op.o === "del" || op.o === "back" ? op.ids : [op.id]) {
        const up = above(at);
        on = on ? on.filter((x) => up.has(x)) : [...up].filter((x) => x !== s);
      }
      if (on && !on.length) break;
    }
    for (const x of on ?? []) {
      (x.holds ??= []).push(s.id);
      if (x.off === "all" && !s.off) s.under ??= x.id;
    }
  }
}

/** The project as if nothing was ever switched off: the logbook, and Find, still know what that was. */
const kept = new WeakMap<State, { all: State; upto: number }>();
function withAll(p: Project, lane: string): State {
  const v = p.view(lane), { state } = p.shown(lane);
  if (!v.off.size) return state;
  let have = kept.get(state);
  if (!have) kept.set(state, (have = { all: State.play(v.changes, new Set()), upto: v.changes.length }));
  // The project goes on growing at the end, and so does this.
  for (; have.upto < v.changes.length; have.upto++) have.all.apply(v.changes[have.upto]);
  return have.all;
}

/** Everything in a lane, oldest first: what the project noticed, and what people wrote. */
export function storyOf(p: Project, lane: string): Entry[] {
  const out: Entry[] = stepsOf(p, lane).map((step) => ({ t: "step", when: step.end, step }));
  for (const page of p.pages.values()) if (!page.removed && page.lane === lane) out.push({ t: "page", when: page.when, page });
  for (const star of p.stars.values()) if (!star.removed && star.lane === lane) out.push({ t: "star", when: star.when, star });
  return out.sort((a, b) => a.when - b.when);
}

type WasOff = (a: Change, when: Change) => boolean;
const valueBefore = (n: Node, key: string, by: Change, wasOff: WasOff): Json | undefined => {
  const past = n.past.get(key) ?? [];
  for (let i = past.length - 1; i >= 0; i--) if (past[i].by.id === by.id) {
    for (let j = i - 1; j >= 0; j--) if (past[j].by.id !== by.id && !apart(past[j].by, by) && !wasOff(past[j].by, by)) return past[j].val;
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

/** `state` is how the project is now, and `all` is the same with everything switched on. */
export function factsOf(state: State, changes: Change[], all: State = state, wasOff: WasOff = () => false): Fact[] {
  const added = new Set<string>(), gone = new Set<string>(), moved = new Set<string>(), back = new Set<string>();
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
      if (c.did.k !== "bring" && c.did.k !== "again") continue;
    }
    for (const op of c.ops) {
      if ((op.o === "set" || op.o === "del") && op.tidy) continue;
      if (op.o === "add") { if (gone.has(op.id)) gone.delete(op.id); else { added.add(op.id); if (c.did?.k === "again") back.add(op.id); } }
      else if (op.o === "del") for (const id of op.ids) { if (added.has(id)) added.delete(id); else gone.add(id); }
      else if (op.o === "move") moved.add(op.id);
      else if (op.o === "set") {
        const n = all.nodes.get(op.id);
        const k = `${op.id}\n${op.key}`, was = set.get(k);
        if (n && op.key[0] !== "~") set.set(k, { id: op.id, key: op.key, from: was ? was.from : valueBefore(n, op.key, c, wasOff), to: op.to });
      }
    }
  }
  const facts: Fact[] = [];
  const get = (id: string) => all.nodes.get(id);
  const under = (id: string, them: Set<string>): boolean => {
    for (let n = get(id), hops = 0; n && hops < 5000; hops++) { n = get(n.parent); if (n && n.kind !== "script" && n.kind !== "block" && them.has(n.id)) return true; }
    return false;
  };
  const blocks = new Map<string, { added: number; removed: number; moved: number }>();
  const lines = new Map<string, { added: number; removed: number; changed: number; text?: string }>();
  const home = (id: string) => nameOf(homeOf(state, id)) || nameOf(homeOf(all, id));
  const count = <T extends object>(m: Map<string, T>, k: string, zero: T): T => { let x = m.get(k); if (!x) m.set(k, (x = zero)); return x; };
  // How many of the added ones in a place were not there before.
  const really = new Set<string>();
  const inBlocks = (id: string) => count(blocks, home(id), { added: 0, removed: 0, moved: 0 });
  const inLines = (id: string) => count(lines, home(id), { added: 0, removed: 0, changed: 0 });

  const each = (ids: Set<string>, k: "new" | "gone") => {
    for (const id of ids) {
      const n = get(id);
      if (!n || under(id, ids)) continue;
      const again = k === "new" && back.has(id) ? { back: true } : {};
      if (k === "new" && !back.has(id)) really.add(home(id));
      if (n.kind === "block") { if (!newest(n, "shadow")) inBlocks(id)[k === "new" ? "added" : "removed"]++; }
      else if (n.kind === "line") {
        const t = String(newest(n, "t") ?? "");
        if (!t.trim()) continue;
        const l = inLines(id), f = FUNCTION.exec(t);
        if (f) { facts.push({ k, what: "function", name: f[1], in: home(id), ...again }); continue; }
        l[k === "new" ? "added" : "removed"]++;
        // One line is best told by saying what it says.
        l.text ??= t.length > 60 ? `${t.slice(0, 57)}…` : t;
      } else if (n.parent === ROOT) facts.push({ k, what: "file", name: nameOf(n), ...again });
      else if (MEDIA[n.kind]) facts.push({ k, what: n.kind === "costume" && get(n.parent)?.kind === "stage" ? "backdrop" : MEDIA[n.kind], name: n.kind === "comment" ? String(newest(n, "text") ?? "").slice(0, 60) : nameOf(n), ...(n.kind === "sprite" ? {} : { in: home(id) }), ...again });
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
      const a = sayValue(all, from), b = sayValue(all, to);
      if (a && b && a !== b) values.push({ k: "value", in: home(id), from: a, to: b, of: String(newest(n, "op") ?? "") });
      else inBlocks(id);
    }
  }
  const came = (where: string, n: number) => (n && back.size && !really.has(where) ? { back: true } : {});
  if (values.length <= 3) facts.push(...values);
  else for (const f of values) if (f.k === "value" && f.of !== undefined) count(blocks, f.in, { added: 0, removed: 0, moved: 0 }).moved++;
  for (const [name, n] of blocks) if (n.added + n.removed + n.moved) facts.push({ k: "blocks", in: name, ...n, ...came(name, n.added) });
  for (const [name, n] of lines) {
    // Lines that were changed are told one by one when there are only a few.
    const changed = values.length > 3 ? n.changed : 0;
    if (n.added + n.removed + changed) facts.push({ k: "lines", in: name, added: n.added, removed: n.removed, changed, ...(n.added + n.removed === 1 && n.text ? { text: n.text } : {}), ...came(name, n.added) });
  }
  // What came back says so itself.
  return [...did.filter((f) => !(f.k === "did" && f.did.k === "again" && facts.some((x) => "back" in x))), ...facts];
}

// ------------------------------------------------------------ finding things

export interface Hit {
  step: string;
  when: number;
  who: string;
  text: string;
  in: string;
  still: boolean;
  /** How to get it back: this thing, as it was after this change. */
  change?: string;
  thing?: string;
  /** Or this page, as it was at that time. */
  page?: string;
  at?: number;
  /** It is not in the lane somebody is looking at, but in this one. */
  lane?: string;
}

/** The same in the ideas (or in the project, for somebody who is in an idea): what is only there, and where that is. */
export function findAnywhere(p: Project, lane: string, words: string): Hit[] {
  const here = findIn(p, lane, words), key = (h: Hit) => (h.page ? `p ${h.page}` : `${h.change} ${h.thing}`), seen = new Set(here.map(key));
  const there = [...p.lanes.keys()].filter((l) => l !== lane).flatMap((l) => findIn(p, l, words).filter((h) => (h.page ? p.pages.get(h.page)!.lane === l : laneOf(h.change!) === l) && !seen.has(key(h))).map((h) => ({ ...h, lane: l })));
  return [...here, ...there.sort((a, b) => b.when - a.when)].slice(0, 200);
}

/** Looks through everything that was ever there, including what has been taken away since. */
export function findIn(p: Project, lane: string, words: string): Hit[] {
  const want = words.trim().toLowerCase();
  if (!want) return [];
  const { things, state: now } = p.shown(lane), state = withAll(p, lane), { order } = p.view(lane);
  const stepOf = new Map<string, string>();
  for (const s of stepsOf(p, lane)) for (const c of s.changes) stepOf.set(c, s.id);
  const hits: Hit[] = [];
  /** Is that what it says now? Or is it woven together with what somebody else wrote in the same line? */
  const shows = (id: string, key: string, val: Json, by: Change): boolean => {
    const says = things.get(id)?.props[key], rivals = now.nodes.get(id)?.now.get(key) ?? [];
    return says !== undefined && (same(says, val) || (rivals.some((e) => e.by.id === by.id) && !rivals.some((e) => same(e.val, says))));
  };
  for (const n of state.nodes.values()) {
    if (n.id === ROOT) continue;
    for (const [key, past] of n.past) {
      // What a kind of block is called inside is nothing anybody ever wrote.
      if (key[0] === "~" || (n.kind === "block" && (key === "op" || key === "shadow"))) continue;
      for (const e of past) {
        const t = sayValue(state, e.val);
        if (!t || !t.toLowerCase().includes(want)) continue;
        hits.push({ step: stepOf.get(e.by.id) ?? stepOf.get(order.came(e.by).id) ?? "", when: e.by.when, who: e.by.who, text: t, in: nameOf(homeOf(state, n.id)), still: shows(n.id, key, e.val, e.by), change: e.by.id, thing: n.id });
      }
    }
  }
  for (const [id, all] of p.versions) {
    const page = p.pages.get(id)!, says = (x: Page) => `${x.text ?? ""} ${x.ask ?? ""}`.toLowerCase().includes(want);
    if (page.lane !== lane) continue;
    if (!page.removed && says(page)) { hits.push({ step: id, when: page.when, who: page.who, text: page.text ?? "", in: "", still: true, page: id }); continue; }
    const old = [...all].reverse().find((x) => !x.page.removed && says(x.page));
    if (old) hits.push({ step: page.removed ? "" : id, when: page.when, who: page.who, text: old.page.text ?? "", in: "", still: false, page: id, at: old.at });
  }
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
