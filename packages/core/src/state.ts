// Plays a list of changes and works out what the project looks like.
//
// The same set of changes always gives exactly the same project, whatever order
// they arrived in and whichever computer does the work. That is what lets two
// people's work go together without a "merge step" that could go wrong.

import type { Change, Json, Op, Seen, Spot } from "./types.ts";
import { ROOT } from "./types.ts";

export interface Entry {
  val: Json;
  by: Change;
}

export interface Node {
  id: string;
  kind: string;
  parent: string;
  slot: string;
  /** The neighbour it was put after. Keeps things typed together, together. */
  origin: string | null;
  addedBy: Change;
  placedBy: Change;
  /** Its change is switched off. Stays in the list so its neighbours keep their place. */
  ghost: boolean;
  now: Map<string, Entry[]>;
  past: Map<string, Entry[]>;
  kids: Map<string, string[]>;
  dels: { by: Change; ids: string[] }[];
  /** The latest work on it (or in it) by each person, in each strand. */
  touched: Map<string, Change>;
  toucher?: Change;
  near?: [string, string];
}

export const laneOf = (stream: string): string => stream.slice(0, stream.indexOf("~"));

/** Did the person who made `c` have `d` in front of them at the time? */
export const saw = (c: Change, d: Change): boolean => (c.seen[d.stream] ?? 0) >= d.n;
export const apart = (c: Change, d: Change): boolean => c.id !== d.id && !saw(c, d) && !saw(d, c);

export const inOrder = (a: Change, b: Change): number =>
  a.at - b.at || (a.stream < b.stream ? -1 : a.stream > b.stream ? 1 : a.n - b.n);

/**
 * Which of two ideas for the same place is the newest, for picking the one to use meanwhile. By the
 * clock, because that is what people mean by it. If a clock is wrong it is still the same on every
 * computer, and still only a first guess.
 */
export const byClock = (a: Change, b: Change): number => a.when - b.when || inOrder(a, b);

/** Two people, or one person at two computers: nobody has had both in front of them. */
export const elsewhere = (a: Change, b: Change): boolean => a.who !== b.who || computerOf(a) !== computerOf(b);
const computerOf = (c: Change): string => c.stream.slice(c.stream.lastIndexOf("~") + 1).replace(/\.\d+$/, "");

/**
 * Which of two rivals goes last, seen from the lane somebody is looking at. What was tried in an idea
 * is what the idea shows, whatever happens in the project meanwhile. And when the idea is kept, its
 * work counts from that moment: what you saw in the idea is what you get.
 */
export class Order {
  /** The lane that is looked at first, then what it is built on. */
  private chain: string[];
  private joins = new Map<string, { by: Change; with: Seen }[]>();
  constructor(chain: string[] = []) { this.chain = chain; }

  clear(): void { this.joins.clear(); }
  joined(lane: string, by: Change, seen: Seen): void {
    const all = this.joins.get(lane);
    if (all) all.push({ by, with: seen });
    else this.joins.set(lane, [{ by, with: seen }]);
  }

  /** What brought a change here: itself, or the moment its idea was kept. */
  came(c: Change): Change {
    const lane = laneOf(c.stream);
    if (!this.joins.size || this.chain.includes(lane)) return c;
    let first: Change | undefined;
    for (const j of this.joins.get(lane) ?? []) if ((j.with[c.stream] ?? 0) >= c.n && (!first || inOrder(j.by, first) < 0)) first = j.by;
    return first ? this.came(first) : c;
  }

  /** 0 for the lane that is looked at, 1 for the one it is built on, and so on. */
  depth(c: Change): number {
    const i = this.chain.indexOf(laneOf(this.came(c).stream));
    return i < 0 ? this.chain.length : i;
  }

  private compare(a: Change, b: Change, how: (x: Change, y: Change) => number): number {
    if (laneOf(a.stream) === laneOf(b.stream)) return how(a, b);
    const x = this.came(a), y = this.came(b);
    return this.depth(b) - this.depth(a) || (x.id === y.id ? how(a, b) : how(x, y));
  }
  /** Positive when `a` is the later one: by the clock. */
  later(a: Change, b: Change): number { return this.compare(a, b, byClock); }
  /** The same for what nobody is ever asked about: by the agreed order. */
  after(a: Change, b: Change): number { return this.compare(a, b, inOrder); }

  /** One person's own earlier thought about something, which their idea has gone beyond. */
  outdone(old: Change, by: Change): boolean {
    if (old.who !== by.who || laneOf(old.stream) === laneOf(by.stream)) return false;
    const came = this.came(by);
    return this.depth(by) < this.depth(old) || (came.id !== by.id && saw(came, old));
  }
}

/** Keys starting with ~ are "just how it was left" (positions, scores): the latest simply wins. */
export const isLoose = (key: string): boolean => key.charCodeAt(0) === 126;

export class State {
  nodes = new Map<string, Node>();
  /** `crossed`: someone was working without having seen the new name yet, so it may still need passing on. */
  renames: { by: Change; file: string; from: string; to: string; crossed: boolean }[] = [];
  private reach: Seen = {};
  off: Set<string>;
  order: Order;
  last: Change | null = null;
  private saves: Change[] = [];
  private pairs = new Set<string>();
  private met = new Map<string, boolean>();

  constructor(off: Set<string> = new Set(), order = new Order()) {
    this.off = off;
    this.order = order;
    const none: Change = { id: "", stream: "", n: 0, at: 0, when: 0, who: "", seen: {}, ops: [] };
    this.nodes.set(ROOT, {
      id: ROOT, kind: "project", parent: "", slot: "", origin: null, addedBy: none, placedBy: none, ghost: false,
      now: new Map(), past: new Map(), kids: new Map(), dels: [], touched: new Map(),
    });
  }

  static play(changes: Change[], off: Set<string>, order?: Order): State {
    const s = new State(off, order);
    for (const c of changes) s.apply(c);
    return s;
  }

  apply(c: Change): void {
    const ghost = this.off.has(c.id);
    for (const r of this.renames) if (!r.crossed && !saw(c, r.by) && c.id !== r.by.id) r.crossed = true;
    for (const op of c.ops) {
      if (op.o === "add") this.add(op, c, ghost);
      else if (ghost) continue;
      else if (op.o === "set") this.set(op.id, op.key, op.to, c);
      else if (op.o === "move") this.move(op.id, op.at, c);
      else if (op.o === "del") for (const id of op.ids) this.nodes.get(id)?.dels.push({ by: c, ids: op.ids });
      else if (op.o === "back") for (const id of op.ids) this.back(id, c);
      else if (op.o === "both") this.pairs.add([...op.ids].sort().join(" "));
      else if (op.o === "rename") this.renames.push({ by: c, file: op.file, from: op.from, to: op.to, crossed: Object.keys(this.reach).some((s) => this.reach[s] > (c.seen[s] ?? 0) && !(s === c.stream && this.reach[s] === c.n)) });
    }
    if ((this.reach[c.stream] ?? 0) < c.n) this.reach[c.stream] = c.n;
    if (c.file && !ghost) { this.saves.push(c); this.met.clear(); }
    this.last = c;
  }

  /**
   * Two people did these without knowing of each other, and nobody has saved with both in front
   * of them yet. Only then may the system tidy up by itself: afterwards, what is there is there
   * because somebody wanted it so.
   */
  unmet(a: Change, b: Change): boolean {
    if (!apart(a, b)) return false;
    const key = `${a.id}|${b.id}`;
    let yes = this.met.get(key);
    if (yes === undefined) this.met.set(key, (yes = this.saves.some((c) => saw(c, a) && saw(c, b))));
    return !yes;
  }

  /** Did somebody save with both of these on show? Then they belong there, both of them. */
  meant(a: string, b: string): boolean {
    return this.pairs.has([a, b].sort().join(" "));
  }

  private add(op: Extract<Op, { o: "add" }>, c: Change, ghost: boolean): void {
    let node = this.nodes.get(op.id);
    if (node) {
      if (ghost) return;
      if (node.ghost) {
        node.ghost = false;
        node.addedBy = c;
      }
      this.back(op.id, c);
      for (const [k, v] of Object.entries(op.props)) this.set(op.id, k, v, c);
      this.move(op.id, op.at, c);
      return;
    }
    node = {
      id: op.id, kind: op.kind, parent: "", slot: "", origin: null, addedBy: c, placedBy: c, ghost,
      now: new Map(), past: new Map(), kids: new Map(), dels: [], touched: new Map(), near: op.near,
    };
    this.nodes.set(op.id, node);
    for (const [k, val] of Object.entries(op.props)) {
      node.now.set(k, [{ val, by: c }]);
      node.past.set(k, [{ val, by: c }]);
    }
    this.put([op.id], op.at, c);
    if (!ghost) this.touch(op.id, c);
  }

  private back(id: string, c: Change): void {
    const node = this.nodes.get(id);
    if (!node) return;
    node.dels = node.dels.filter((d) => !saw(c, d.by));
    this.touch(id, c);
  }

  private set(id: string, key: string, val: Json, by: Change): void {
    const node = this.nodes.get(id);
    if (!node) return;
    const rivals = (node.now.get(key) ?? []).filter((e) => !saw(by, e.by) && e.by.id !== by.id);
    node.now.set(key, [...rivals, { val, by }]);
    const past = node.past.get(key);
    if (past) past.push({ val, by });
    else node.past.set(key, [{ val, by }]);
    if (!isLoose(key)) this.touch(id, by);
  }

  /** Someone worked on this (or on something inside it), so it must not quietly vanish. */
  private touch(id: string, c: Change): void {
    for (let at = id, hops = 0; at && hops < 200; hops++) {
      const n = this.nodes.get(at);
      if (!n) return;
      n.touched.set(`${c.stream} ${c.who}`, c);
      n.toucher = c;
      at = n.parent;
    }
  }

  private inside(id: string, maybeParent: string): boolean {
    for (let at = maybeParent, hops = 0; at && hops < 5000; hops++) {
      if (at === id) return true;
      at = this.nodes.get(at)?.parent ?? "";
    }
    return false;
  }

  listOf(node: Node): string[] | undefined {
    return this.nodes.get(node.parent)?.kids.get(node.slot);
  }

  private move(id: string, spot: Spot, c: Change): void {
    const node = this.nodes.get(id);
    if (!node || this.inside(id, spot.in)) return;
    const from = this.listOf(node);
    const group = [id];
    if (from) {
      const i = from.indexOf(id);
      // New blocks a friend hung under this one meanwhile come along with it.
      const chain = new Set<string | null>([id]);
      for (let j = i + 1; j < from.length; j++) {
        const e = this.nodes.get(from[j])!;
        if (saw(c, e.placedBy) || e.placedBy.id === c.id || !chain.has(e.origin) || this.inside(e.id, spot.in)) break;
        chain.add(e.id);
        group.push(e.id);
      }
      from.splice(i, group.length);
    }
    node.placedBy = c;
    this.put(group, spot, c);
    this.touch(id, c);
  }

  /** Puts nodes at a spot. If the neighbour has moved, follow it; if it is gone, use the next best. */
  private put(ids: string[], spot: Spot, c: Change): void {
    const lead = this.nodes.get(ids[0])!;
    let list: string[] | undefined;
    let i = -1;
    let anchor: string | null = null;
    let parent = spot.in, slot = spot.slot;
    for (const a of spot.after) {
      if (a === null) {
        list = this.kidList(spot.in, spot.slot);
        i = 0;
        break;
      }
      const n = this.nodes.get(a);
      if (!n || ids.includes(a) || this.inside(ids[0], n.parent)) continue;
      const l = this.listOf(n);
      if (!l) continue;
      list = l;
      parent = n.parent;
      slot = n.slot;
      i = l.indexOf(a) + 1;
      anchor = a;
      break;
    }
    if (i < 0 && spot.before) {
      const n = this.nodes.get(spot.before);
      const l = n && !ids.includes(n.id) ? this.listOf(n) : undefined;
      if (n && l && !this.inside(ids[0], n.parent)) {
        list = l;
        parent = n.parent;
        slot = n.slot;
        i = l.indexOf(n.id);
        anchor = i > 0 ? l[i - 1] : null;
      }
    }
    if (i < 0) {
      list = this.kidList(spot.in, spot.slot);
      i = list ? list.length : 0;
      anchor = i ? list![i - 1] : null;
    }
    lead.origin = anchor;
    lead.parent = parent;
    lead.slot = slot;
    if (!list) return; // its home is not in this view; it sleeps until the home is back
    // Both put something here at the same time: theirs first, then mine, never shuffled.
    const chain = new Set<string | null>([anchor]);
    while (i < list.length) {
      const e = this.nodes.get(list[i])!;
      if (saw(c, e.addedBy) || e.placedBy.id === c.id || !chain.has(e.origin)) break;
      chain.add(e.id);
      i++;
    }
    list.splice(i, 0, ...ids);
    for (const id of ids) {
      const n = this.nodes.get(id)!;
      n.parent = parent;
      n.slot = slot;
    }
  }

  private kidList(id: string, slot: string): string[] | undefined {
    const n = this.nodes.get(id);
    if (!n) return undefined;
    let l = n.kids.get(slot);
    if (!l) n.kids.set(slot, (l = []));
    return l;
  }

  /** Was this thing worked on by someone who had not seen it being removed? Then it stays. */
  saved(del: { by: Change; ids: string[] }): boolean { return !!this.savedBy(del); }
  savedBy(del: { by: Change; ids: string[] }): Change | undefined {
    for (const id of del.ids) {
      const n = this.nodes.get(id);
      if (!n) continue;
      for (const t of n.touched.values()) if (t.id !== del.by.id && !saw(del.by, t) && !this.order.outdone(t, del.by)) return t;
    }
    return undefined;
  }
}
