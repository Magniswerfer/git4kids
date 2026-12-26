// From the pile to something you can look at: a tree of things, plus any open choices.
import { hashOf } from "./bytes.ts";
import type { Entry, Node } from "./state.ts";
import { State, apart, isLoose, saw } from "./state.ts";
import type { Change, Choice, Json, Note, Op, Thing } from "./types.ts";
import { ROOT } from "./types.ts";
import { weaveLine } from "./weave.ts";

/** A choice plus, for each option, exactly what would be written down if a kid picks it. */
export interface OpenChoice extends Choice {
  picks: Op[][];
}

export interface Raw {
  things: Map<string, Thing>;
  choices: OpenChoice[];
  notes: Note[];
  state: State;
  renames: Rename[];
}

export const same = (a: Json | undefined, b: Json | undefined): boolean =>
  a === b || (typeof a === "object" && typeof b === "object" && a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

export function lookRaw(state: State): Raw {
  const raw: Raw = { things: new Map(), choices: [], notes: [], state, renames: renamesOf(state) };
  const gone = decideGone(state, raw);
  const walk = (id: string): Thing => {
    const node = state.nodes.get(id)!;
    const thing: Thing = { id, kind: node.kind, props: {}, kids: {} };
    raw.things.set(id, thing);
    for (const [key, entries] of node.now) thing.props[key] = decide(node, key, entries, raw);
    for (const [slot, ids] of node.kids) {
      const live = ids.filter((k) => !state.nodes.get(k)!.ghost && !gone.has(k));
      if (live.length) thing.kids[slot] = live;
      for (const k of live) walk(k);
    }
    return thing;
  };
  walk(ROOT);
  shiftIndents(state, raw);
  // A choice about something that is no longer in the project is not worth asking.
  raw.choices = raw.choices.filter((c) => raw.things.has(c.thing) || c.kind === "keep");
  return raw;
}

const choiceId = (thing: string, key: string, by: Change[]): string =>
  hashOf(`${thing}|${key}|${by.map((c) => c.id).sort().join()}`).slice(0, 12);

/**
 * Ada renames `score` to `points` everywhere. Bo adds a line using `score` meanwhile: it should
 * say `points` too. And if Bo renamed it to `total` instead, the later name wins, everywhere at once.
 */
function renamesOf(state: State): Rename[] {
  const out: Rename[] = [];
  const crossed = state.renames.filter((r) => r.crossed);
  for (const r of crossed) {
    for (const old of crossed) {
      if (old === r) break;
      if (old.file === r.file && old.from === r.from && old.to !== r.to && apart(old.by, r.by)) out.push({ by: r.by, file: r.file, from: old.to, to: r.to, crossed: true });
    }
    out.push(r);
  }
  return out;
}
type Rename = State["renames"][number];

function withRenames(node: Node, entries: Entry[], raw: Raw): Entry[] {
  const mine = raw.renames.filter((r) => r.file === node.parent);
  if (!mine.length) return entries;
  return entries.map((e) => {
    let val = String(e.val);
    for (const r of mine) {
      if (!val.includes(r.from) || !apart(e.by, r.by)) continue;
      const next = swapName(val, r.from, r.to);
      if (next === val) continue;
      val = next;
      raw.notes.push({ k: "renamed", thing: node.id, with: { from: r.from, to: r.to, by: r.by.id } });
    }
    return val === e.val ? e : { val, by: e.by };
  });
}

function decide(node: Node, key: string, entries: Entry[], raw: Raw): Json {
  if (key === "t" && node.kind === "line") entries = withRenames(node, entries, raw);
  if (entries.length === 1) return entries[0].val;
  entries = [...entries].sort((a, b) => raw.state.order.after(a.by, b.by));
  const last = entries[entries.length - 1];
  if (isLoose(key)) return last.val;
  const different: Entry[] = [];
  for (const e of entries) {
    const twin = different.findIndex((d) => same(d.val, e.val));
    if (twin >= 0) different[twin] = e;
    else different.push(e);
  }
  if (different.length === 1) return last.val;
  const before = commonBefore(node, key, different);

  let woven: Json | undefined = different[0].val;
  for (const e of different.slice(1)) {
    woven = woven === undefined ? undefined : weaveValue(node.kind, key, before, woven, e.val);
  }
  if (woven !== undefined) return woven;
  if (key === "name") return last.val;

  const real = different.filter((e) => !same(e.val, before)).sort((a, b) => raw.state.order.later(a.by, b.by));
  if (real.length === 1) return real[0].val;
  // The same person on two computers: what they did last is what they want.
  if (new Set(real.map((e) => e.by.who)).size === 1) return real[real.length - 1].val;
  raw.choices.push({
    id: choiceId(node.id, key, real.map((e) => e.by)),
    kind: key === "pic" || key === "blob" ? "picture" : "value",
    thing: node.id,
    key,
    before: before ?? null,
    options: real.map((e) => ({ value: e.val, who: e.by.who, change: e.by.id, when: e.by.when })),
    now: real.length - 1,
    ...(real.every((e) => isSmall(node.kind, key, real[0].val, e.val)) ? { small: true as const } : {}),
    picks: real.map((e) => [{ o: "set", id: node.id, key, to: e.val }]),
  });
  return real[real.length - 1].val;
}

/** 10 became 12 for one and 15 for the other. The newest is as good a guess as any, and easy to change. */
function isSmall(kind: string, key: string, first: Json, val: Json): boolean {
  if (kind === "line") {
    const plain = (s: Json) => String(s ?? "").replace(/(?<![\p{L}_])-?\d+(\.\d+)?|\b(True|False|true|false)\b/gu, "#");
    return key === "t" && plain(first) === plain(val);
  }
  if (kind !== "block") return typeof val !== "string" && typeof val !== "object";
  if (/^[fm]:/.test(key)) return !(typeof val === "string" && (/\s/.test(val) || val.length > 24));
  // Scratch marks its numbers 4 to 8 and its colours 9; everything else that is typed in is somebody's words.
  if (key.startsWith("n:")) return Array.isArray(val) ? Number(val[0]) <= 9 || (val[1] !== "" && !Number.isNaN(Number(val[1]))) : JSON.stringify(val).includes('"math_');
  return false;
}

function commonBefore(node: Node, key: string, entries: Entry[]): Json | undefined {
  const past = node.past.get(key) ?? [];
  for (let i = past.length - 1; i >= 0; i--) {
    if (entries.every((e) => e.by.id !== past[i].by.id && saw(e.by, past[i].by))) return past[i].val;
  }
  return undefined;
}

function weaveValue(kind: string, key: string, base: Json | undefined, a: Json, b: Json): Json | undefined {
  if (same(a, b) || same(b, base)) return a;
  if (same(a, base)) return b;
  if ((kind === "line" && key === "t") || key === "text") {
    if (typeof a !== "string" || typeof b !== "string") return undefined;
    const woven = weaveLine(typeof base === "string" ? base : "", a, b);
    if (woven !== null && (typeof base === "string" || key === "text")) return woven;
    return key === "text" ? `${a}\n${b}` : undefined;
  }
  if (kind === "line" && key === "i") return b;
  if (key === "proto") return weaveProto(base, a, b);
  return undefined;
}

/** Two people each gave the same custom block a new input: it gets both. */
function weaveProto(base: Json | undefined, a: Json, b: Json): Json | undefined {
  type P = { proccode: string; ids: string[]; names: string[]; defaults: Json[]; warp: Json };
  const [o, x, y] = [base, a, b] as unknown as P[];
  if (!o || !x || !y) return undefined;
  if (!x.proccode.startsWith(o.proccode) || !y.proccode.startsWith(o.proccode)) return undefined;
  const more = <T>(l: T[], n: number) => l.slice(n);
  if (!o.ids.every((id, i) => x.ids[i] === id && y.ids[i] === id)) return undefined;
  const n = o.ids.length;
  return {
    proccode: x.proccode + y.proccode.slice(o.proccode.length),
    ids: [...x.ids, ...more(y.ids, n)],
    names: [...x.names, ...more(y.names, n)],
    defaults: [...x.defaults, ...more(y.defaults, n)],
    warp: same(x.warp, o.warp) ? y.warp : x.warp,
  };
}

/** Removed things are gone, unless someone was still working on them. */
function decideGone(state: State, raw: Raw): Set<string> {
  const gone = new Set<string>();
  const verdict = new Map<string[], boolean>();
  const asked = new Set<string[]>();
  for (const node of state.nodes.values()) {
    if (!node.dels.length || node.ghost) continue;
    let dead = false;
    for (const del of node.dels) {
      let kept = verdict.get(del.ids);
      if (kept === undefined) verdict.set(del.ids, (kept = state.saved(del)));
      if (!kept) { dead = true; continue; }
      const worker = del.ids.map((id) => state.nodes.get(id)).find((n) => n?.toucher && !saw(del.by, n.toucher) && n.toucher.id !== del.by.id)?.toucher;
      const instead = node.kind === "line" ? inItsPlace(state, del, worker) : [];
      if (!instead.length) {
        if (!asked.has(del.ids)) raw.notes.push({ k: "kept", thing: node.id, with: { by: del.by.id, who: state.savedBy(del)?.who ?? "" } });
        asked.add(del.ids);
        continue;
      }
      // They wrote something new in its place, so both versions at once would make no sense.
      dead = true;
      if (asked.has(del.ids)) continue;
      asked.add(del.ids);
      if (!worker || worker.who === del.by.who) continue;
      const over = instead.filter((id) => { const n = state.nodes.get(id)!; return n.addedBy.id === del.by.id && !n.dels.length; });
      raw.choices.push({
        id: choiceId(del.ids[0], "keep", [del.by, worker]),
        kind: "keep",
        thing: del.ids[0],
        key: "keep",
        before: null,
        options: [
          { value: "keep", who: worker.who, change: worker.id, when: worker.when },
          { value: "drop", who: del.by.who, change: del.by.id, when: del.by.when },
        ],
        now: 1,
        // Taking the old one back means that what was written over it goes; both at once is nobody's idea.
        picks: [[{ o: "back", ids: del.ids }, ...(over.length ? [{ o: "del" as const, ids: over }] : [])], [{ o: "del", ids: del.ids }]],
      });
    }
    if (dead) gone.add(node.id);
  }
  return gone;
}

/** If the remover wrote something new in its place, their version is the one that works on its own. */
function inItsPlace(state: State, del: { by: Change; ids: string[] }, worker?: Change): string[] {
  const first = state.nodes.get(del.ids[0]), last = state.nodes.get(del.ids[del.ids.length - 1]);
  const list = first && state.listOf(first);
  if (!list || !last) return [];
  const mine = (id: string | undefined): id is string => {
    const n = id === undefined ? undefined : state.nodes.get(id);
    return !!n && !n.ghost && n.addedBy.who === del.by.who && n.addedBy.stream === del.by.stream && Math.abs(n.addedBy.n - del.by.n) <= 40 && !(worker && saw(worker, n.addedBy)) && !del.ids.includes(n.id);
  };
  const out: string[] = [];
  // What is switched off is not there: look past it.
  const step = (i: number, by: number): number => { for (i += by; list[i] !== undefined && state.nodes.get(list[i])!.ghost; i += by); return i; };
  for (let i = step(list.indexOf(first.id), -1); mine(list[i]); i = step(i, -1)) out.unshift(list[i]);
  for (let i = step(list.indexOf(last.id), 1); mine(list[i]); i = step(i, 1)) out.push(list[i]);
  return out;
}

/**
 * Ada wraps some lines in an `if`, so they all move right. Bo adds a line among them
 * at the same time. Bo's line should move right too.
 */
function shiftIndents(state: State, raw: Raw): void {
  for (const thing of raw.things.values()) {
    if (thing.kind !== "line") continue;
    const node = state.nodes.get(thing.id)!;
    if (!node.near || (node.now.get("i")?.length ?? 0) !== 1 || node.now.get("i")![0].by.id !== node.addedBy.id) continue;
    const [nearId, then] = node.near;
    const past = state.nodes.get(nearId)?.past.get("i");
    if (!past) continue;
    let now: Json | undefined;
    for (const e of past) if (apart(e.by, node.addedBy)) now = e.val;
    if (typeof now !== "string" || now === then) continue;
    const mine = String(thing.props.i ?? "");
    if (now.startsWith(then)) thing.props.i = now.slice(then.length) + mine;
    else if (then.startsWith(now) && mine.startsWith(then.slice(now.length))) thing.props.i = mine.slice(then.length - now.length);
  }
}

export function swapName(line: string, from: string, to: string): string {
  return line.replace(/[\p{L}_$][\p{L}\p{N}_$]*/gu, (w) => (w === from ? to : w));
}
