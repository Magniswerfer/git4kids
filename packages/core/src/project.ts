// A project: a pile of changes, some lanes for looking at it, and a logbook.
import { hashOf, sameBytes } from "./bytes.ts";
import { diffThings, parentsOf } from "./difftree.ts";
import { formatFor, formatOf, formatsFor } from "./formats/index.ts";
import type { Shown, Things } from "./formats/format.ts";
import { stampOfSb3 } from "./formats/scratch.ts";
import { findRename, isCode } from "./formats/text.ts";
import { lookRaw, same } from "./look.ts";
import type { OpenChoice } from "./look.ts";
import type { Node } from "./state.ts";
import { Order, State, inOrder, laneOf, saw } from "./state.ts";
import type { Store } from "./store.ts";
import type { Change, Did, Json, Lane, Op, Seen, Thing } from "./types.ts";
import { ROOT } from "./types.ts";
import { alike } from "./weave.ts";

export type Files = Map<string, Uint8Array>;

export type PageKind = "note" | "picture" | "drawing" | "sound" | "video" | "decision" | "feedback" | "tip";

/** One entry in the logbook, written by a person. The project writes the rest by itself. */
export interface Page {
  id: string;
  kind: PageKind;
  who: string;
  /** Everyone who made it: pairs often keep one logbook together. */
  with?: string[];
  when: number;
  lane: string;
  chapter?: string;
  /** The question that was being answered, if any. */
  ask?: string;
  text?: string;
  blob?: string;
  type?: string;
  /** The moment in the project this is about, so you can play it again. */
  moment?: Seen;
  /** The try-out this decision was about, and what was decided. */
  about?: { lane: string; chose: "kept" | "aside" };
  star?: boolean;
  removed?: boolean;
}

export interface Chapter { id: string; name: string }

export interface Info {
  id: string;
  name: string;
  /** scratch, blocks or code: only used to suggest the right buttons. */
  kind: string;
  color: string;
  chapters: Chapter[];
  from?: { project: string; who: string; name: string };
}

type Rec =
  | { t: "change"; c: Change }
  | { t: "lane"; at: number; by: string; lane: Lane }
  /** `who` did this to the page, which need not be who wrote it. `back`: it is an earlier version again. */
  | { t: "page"; at: number; by: string; page: Page; who?: string; back?: number }
  | { t: "info"; at: number; by: string; info: Info }
  | { t: "star"; at: number; by: string; star: Star };

/** A moment with a name: "Works!", "Handed in". */
export interface Star { id: string; name: string; lane: string; moment: Seen; when: number; who: string; removed?: boolean }

export const MAIN = "main";
/** Somebody else's version of the project, given to it as an idea. What they do after it was kept waits for a new yes. */
export const isOffer = (lane: string): boolean => lane.startsWith("r");
export { laneOf };

const mergeSeen = (into: Seen, more: Seen): Seen => {
  for (const s in more) if ((into[s] ?? 0) < more[s]) into[s] = more[s];
  return into;
};
export const sameSeen = (a: Seen, b: Seen): boolean => {
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
};
export const within = (a: Seen, b: Seen): boolean => Object.keys(a).every((k) => (b[k] ?? 0) >= a[k]);

/** What someone has in front of them once this change is made. */
export const momentAfter = (c: Change): Seen => {
  const seen = mergeSeen({ ...c.seen }, { [c.stream]: c.n });
  for (const op of c.ops) if (op.o === "join") mergeSeen(seen, op.with);
  return seen;
};

/** A page as it was at some time, and who made it so. */
export interface PageVersion { at: number; by: string; who: string; page: Page; back?: number }

export interface View {
  changes: Change[];
  off: Set<string>;
  /** For what is off: the changes that say so, the latest first. */
  words: Map<string, Change[]>;
  /** Switched off by someone, but still here because somebody else was working on it without knowing. */
  spared: Set<string>;
  order: Order;
  seen: Seen;
  /** Lanes this one is built on, itself included. */
  lanes: Set<string>;
  /** A joined try-out mentions work that has not arrived here yet. */
  short: boolean;
  /** Every try-out that was put in, also those that were taken out again. */
  joins: Join[];
}

/**
 * `reach` is how much of the try-out came along. That is what was in it when it was kept, and also what
 * somebody was doing in it without knowing yet that it had been kept: their work is for the project too.
 */
export interface Join { by: Change; op: Extract<Op, { o: "join" }>; reach: Seen }

export type SaveResult =
  /** Kept. */
  | { is: "saved"; change: Change; moment: Seen; woven: boolean }
  /** Nothing new in there. */
  | { is: "same"; moment: Seen }
  /** It is an older version, exactly. Nothing to keep that we do not already have. */
  | { is: "old"; moment: Seen };

export interface SaveOptions {
  who: string;
  /** What they had in front of them when they started. Leave out and it is worked out. */
  base?: Seen | Seen[];
  /** True when `files` is the whole project, so files that are missing were deleted. */
  whole?: boolean;
  /** Saved a moment ago from a window that is most likely still open, and not an old copy that somebody has found. */
  live?: boolean;
  /** Many people hand in files here, so only what this person has handed in tells something about their window. */
  mine?: boolean;
  /** The files that were really written just now, when `files` has more than those. */
  fresh?: string[];
  when?: number;
}

/** Has the file been read since it was put in the folder? At once is most likely a program that keeps an eye on it. */
export type Opened = "no" | "atOnce" | "later";

interface Cached { view: View; state: State; shown: Shown; upto: number; laneRev: number }

export class Project {
  readonly store: Store;
  readonly device: string;
  info!: Info;
  lanes = new Map<string, Lane>();
  pages = new Map<string, Page>();
  /** Everything a page has ever said, oldest first. */
  versions = new Map<string, PageVersion[]>();
  stars = new Map<string, Star>();
  private streams = new Map<string, Change[]>();
  private newest = new Map<string, { at: number; by: string }>();
  private known = new Set<string>();
  private marksKnown = new Map<string, Map<string, number>>();
  private marksCount = 0;
  private stamps = new Map<number, number>();
  private stampsUpto = 0;
  /** Every word about switching a change on or off. */
  private said = new Map<string, { by: Change; on: boolean }[]>();
  private saidUpto = 0;
  /** The highest place in the agreed order so far. */
  top = 0;
  private cache = new Map<string, Cached>();
  /** Every change in the order this program heard of it. */
  private heard: Change[] = [];
  private laneRev = 0;
  /** Goes up whenever a page or a star changes. */
  pagesRev = 0;
  private forked = new Map<string, Change[]>();
  /** Problems found while reading (a damaged record, say). Shown, never hidden. */
  problems: string[] = [];

  private constructor(store: Store, device: string) {
    this.store = store;
    this.device = device;
  }

  static open(store: Store, device: string): Project {
    const p = new Project(store, device);
    for (const line of store.records()) p.learn(line);
    if (!p.info) throw new Error("This is not a git4kids project");
    return p;
  }

  static create(store: Store, device: string, who: string, info: Omit<Info, "chapters"> & { chapters?: Chapter[] }, files: Files = new Map(), when = Date.now()): Project {
    const p = new Project(store, device);
    p.setInfo(who, { chapters: [], ...info });
    p.setLane(who, { id: MAIN, name: MAIN, who, when, is: "open" });
    if (files.size) p.save(MAIN, files, { who, base: {}, whole: true, when });
    return p;
  }

  // ---------------------------------------------------------------- records

  private learn(line: string): boolean {
    const key = hashOf(line).slice(0, 24);
    if (this.known.has(key)) return false;
    let r: Rec;
    try {
      r = JSON.parse(line) as Rec;
    } catch {
      this.problems.push("A record could not be read and was skipped.");
      return false;
    }
    this.known.add(key);
    if (r.t === "change") {
      this.place(r.c);
      this.top = Math.max(this.top, r.c.at);
      return true;
    }
    this.top = Math.max(this.top, r.at);
    if (r.t === "page") {
      const all = this.versions.get(r.page.id) ?? [];
      all.push({ at: r.at, by: r.by, who: r.who ?? r.page.who, page: r.page, ...(r.back === undefined ? {} : { back: r.back }) });
      all.sort((a, b) => a.at - b.at || (a.by < b.by ? -1 : 1));
      this.versions.set(r.page.id, all);
      this.pagesRev++;
    }
    const slot = r.t === "lane" ? `lane:${r.lane.id}` : r.t === "page" ? `page:${r.page.id}` : r.t === "star" ? `star:${r.star.id}` : "info";
    const old = this.newest.get(slot);
    if (old && (old.at > r.at || (old.at === r.at && old.by >= r.by))) return true;
    this.newest.set(slot, { at: r.at, by: r.by });
    if (r.t === "lane") { this.lanes.set(r.lane.id, this.stillGoing(r.lane)); this.laneRev++; }
    else if (r.t === "page") { this.pages.set(r.page.id, r.page); this.pagesRev++; }
    else if (r.t === "star") { this.stars.set(r.star.id, r.star); this.pagesRev++; }
    else this.info = r.info;
    return true;
  }

  private place(c: Change): void {
    const s = this.streams.get(c.stream) ?? [];
    if (this.forked.has(c.stream) || s[c.n - 1] || (c.n > 1 && s[c.n - 2] && c.prev && c.prev !== printOf(s[c.n - 2]))) return this.untangle(c);
    // Something from before has only arrived now: what was worked out about that time no longer holds.
    if (s.length >= c.n) this.marksKnown.clear();
    s[c.n - 1] = c;
    this.streams.set(c.stream, s);
    this.heard.push(c);
    const lane = this.lanes.get(laneOf(c.stream));
    if (lane?.is === "aside" && this.stillGoing(lane) !== lane) { this.lanes.set(lane.id, this.stillGoing(lane)); this.laneRev++; }
  }

  /** Somebody who was working in an idea when it was put away goes on working in it. */
  private stillGoing(lane: Lane): Lane {
    const { upto } = lane;
    if (lane.is !== "aside" || !upto) return lane;
    for (const [s, list] of this.streams) if (laneOf(s) === lane.id && list.length > (upto[s] ?? 0)) return { ...lane, is: "open" };
    return lane;
  }

  /**
   * Two different changes with the same name. It takes a copied hard disk or a restored backup to
   * get here: two computers that both believe they are the same one. All of it is kept. The strand
   * that comes last in an agreed order, the same on every computer, gets a name of its own.
   */
  private untangle(c: Change): void {
    const all = this.forked.get(c.stream) ?? [...(this.streams.get(c.stream) ?? [])].filter(Boolean);
    all.push(c);
    this.forked.set(c.stream, all);
    for (const s of [...this.streams.keys()]) if (s === c.stream || s.startsWith(`${c.stream}.x`)) this.streams.delete(s);
    const prints = new Map(all.map((x) => [x, printOf(x)]));
    const lay = (first: Change | undefined, from: number, name: string): void => {
      const out: Change[] = [];
      this.streams.set(name, out);
      for (let now = first, n = from; now; n++) {
        out.push(name === c.stream ? now : renamed(now, c.stream, name, from));
        used.add(now);
        const print = prints.get(now)!;
        const next = all.filter((x) => !used.has(x) && x.n === n + 1 && x.prev === print).sort((a, b) => (prints.get(a)! < prints.get(b)! ? -1 : 1));
        now = next[0];
        for (const x of next.slice(1)) aside.push(x);
      }
    };
    const used = new Set<Change>(), aside: Change[] = [];
    const starts = all.filter((x) => x.n === 1).sort((a, b) => (prints.get(a)! < prints.get(b)! ? -1 : 1));
    lay(starts[0], 1, c.stream);
    aside.push(...starts.slice(1));
    for (let x = aside.shift(); x; x = aside.shift()) lay(x, x.n, `${c.stream}.x${prints.get(x)}`);
    // Whatever does not hang together with anything yet stands on its own until the rest arrives.
    for (const x of all) if (!used.has(x)) lay(x, x.n, `${c.stream}.x${prints.get(x)}`);
    this.heard = [...this.streams.values()].flat();
    this.cache.clear();
    this.marksKnown.clear();
    this.said.clear();
    this.saidUpto = 0;
  }

  /** Takes in what another program has written to the same pile since we last looked. */
  refresh(): number {
    let n = 0;
    for (const line of this.store.refresh?.() ?? []) if (this.learn(line)) n++;
    if (n) this.reopenUnfinished();
    return n;
  }

  private keep(r: Rec, blobs: Uint8Array[] = []): void {
    const line = JSON.stringify(r);
    this.store.add([line], blobs); // on disk first; only then does the rest of the program hear of it
    this.learn(line);
  }

  /** Everything we have, by short fingerprint: for working out what another copy is missing. */
  fingerprints(): string[] {
    return [...this.known];
  }

  recordsMissingFrom(theirs: Set<string>): string[] {
    return this.store.records().filter((l) => !theirs.has(hashOf(l).slice(0, 24)));
  }

  /** Puts another copy's records together with ours. Cannot clash, cannot fail, order does not matter. */
  absorb(records: string[], blobs: Uint8Array[] = []): number {
    this.refresh();
    const fresh = records.filter((l) => !this.known.has(hashOf(l).slice(0, 24)));
    if (!fresh.length && !blobs.length) return 0;
    this.store.add(fresh, blobs);
    let n = 0;
    for (const l of fresh) if (this.learn(l)) n++;
    if (n) this.reopenUnfinished();
    return n;
  }

  // ------------------------------------------------------------------ lanes

  private setLane(who: string, lane: Lane): Lane {
    this.keep({ t: "lane", at: this.top + 1, by: `${this.device}:${who}`, lane });
    return lane;
  }

  setInfo(who: string, info: Info): void {
    this.keep({ t: "info", at: this.top + 1, by: `${this.device}:${who}`, info });
  }

  /** Try something without touching the real thing. It keeps up with `on` by itself. */
  tryOut(who: string, name: string, on: string = MAIN, when = Date.now()): Lane {
    const id = `t${hashOf(`${this.device}|${when}|${this.top}|${name}`).slice(0, 10)}`;
    return this.setLane(who, { id, name, on, who, when, is: "open" });
  }

  renameLane(who: string, id: string, name: string): void {
    this.setLane(who, { ...this.lane(id), name });
  }

  lane(id: string): Lane {
    const l = this.lanes.get(id);
    if (!l) throw new Error("That idea is not here");
    return l;
  }

  /**
   * The try-out worked: put it into what it was built on. If it went back to an earlier moment to begin
   * there, then what was made in the project since stays, unless the project is to be `like` the try-out.
   */
  keepTryOut(who: string, id: string, when = Date.now(), like = false): Change {
    const lane = this.lane(id);
    const into = lane.on ?? MAIN;
    const { backs, steps, returned } = this.wentWithout(id), v = this.view(id), ops: Op[] = [{ o: "join", lane: id, with: v.seen }];
    if (!like && steps.length + returned.length) {
      // Going back does not count for the project. What it did inside the idea itself still does.
      const mine = v.changes.filter((c) => laneOf(c.stream) === id && !c.ops.every((o) => o.o === "off" || o.o === "on")), said = new Set(backs.flatMap((c) => c.ops.flatMap((o) => (o.o === "off" || o.o === "on" ? o.changes : []))));
      const off = mine.filter((c) => said.has(c.id) && v.off.has(c.id)).map((c) => c.id), on = mine.filter((c) => said.has(c.id) && !v.off.has(c.id)).map((c) => c.id);
      if (off.length) ops.push({ o: "off", changes: off });
      if (on.length) ops.push({ o: "on", changes: on });
      ops.push({ o: "off", changes: backs.map((c) => c.id) });
    }
    const c = this.write(into, who, ops, this.view(into).seen, when, { k: "keep", lane: id, name: lane.name });
    this.setLane(who, { ...lane, is: "kept" });
    return c;
  }

  /** What an idea is without (or has again) only because it went back to an earlier moment of the project. */
  wentWithout(id: string): { backs: Change[]; steps: Change[]; returned: Change[] } {
    const v = this.view(id), backs = v.changes.filter((c) => laneOf(c.stream) === id && c.did?.k === "back" && !v.off.has(c.id));
    if (!backs.length) return { backs, steps: [], returned: [] };
    const on = this.view(this.lane(id).on ?? MAIN), back = new Set(backs), again = new Set(backs.flatMap((c) => c.ops.flatMap((o) => (o.o === "on" ? o.changes : []))));
    return {
      backs,
      steps: on.changes.filter((c) => !on.off.has(c.id) && v.words.get(c.id)?.every((w) => back.has(w))),
      returned: on.changes.filter((c) => on.off.has(c.id) && again.has(c.id) && !v.off.has(c.id)),
    };
  }

  /** Not this time. It moves to the shelf, where it can always be picked up again. */
  setAside(who: string, id: string): void {
    this.setLane(who, { ...this.lane(id), is: "aside", upto: this.lengths(id) });
  }

  /** Is everything that was ever done in an idea in the project as well? */
  private allIn(id: string): boolean {
    const { seen } = this.view(this.lane(id).on ?? MAIN);
    return [...this.streams].every(([s, list]) => laneOf(s) !== id || (seen[s] ?? 0) >= list.length);
  }

  /** An idea counts as kept while somebody else has work in it that is not in the project. Then it goes on. */
  private reopenUnfinished(): void {
    for (const l of [...this.lanes.values()]) {
      if (l.is !== "kept") continue;
      const on = this.view(l.on ?? MAIN);
      if (!on.short && on.joins.some((j) => j.op.lane === l.id) && !this.allIn(l.id)) this.reopen(l.who, l.id);
    }
  }

  /** Something was saved in an idea that was finished. Unless it went into the project, the idea goes on. */
  wake(who: string, id: string): "open" | "in" | null {
    const lane = this.lane(id);
    if (id === MAIN || lane.is === "open") return null;
    if (lane.is === "kept" && this.allIn(id)) return "in";
    this.reopen(who, id);
    return "open";
  }

  reopen(who: string, id: string): void {
    this.setLane(who, { ...this.lane(id), is: "open" });
  }

  /** The try-outs that are in the project now because they were kept. */
  keptIn(laneId: string): Set<string> {
    const v = this.view(laneId);
    return new Set(v.changes.flatMap((c) => (v.off.has(c.id) ? [] : c.ops.flatMap((o) => (o.o === "join" ? [o.lane] : [])))));
  }

  /** After switching or undoing: a try-out that fell out again is open, one that is back in is finished. */
  followSwitches(who: string, laneId: string, before: Set<string>): void {
    const after = this.keptIn(laneId);
    for (const l of before) if (!after.has(l) && this.lanes.get(l)?.is === "kept") this.reopen(who, l);
    for (const l of after) if (!before.has(l) && this.lanes.get(l)?.is === "open" && this.allIn(l)) this.setLane(who, { ...this.lane(l), is: "kept" });
  }

  /** Bring one change (or a few) from anywhere into this lane, without the rest. */
  bring(who: string, into: string, from: string, changeIds: string[], when = Date.now()): Change | null {
    const here = this.current(into).state, there = this.shown(from).things;
    const parents = parentsOf(there);
    const ops: Op[] = [];
    const have = new Set([...here.nodes.values()].filter((n) => !n.ghost).map((n) => n.id));
    // A change to something that is not here yet needs that something to come along.
    const need = (id: string): boolean => {
      if (have.has(id)) return true;
      const t = there.get(id), p = parents.get(id);
      if (!t || !p || !need(p.in)) return false;
      const list = there.get(p.in)!.kids[p.slot], i = list.indexOf(id);
      ops.push({ o: "add", id, kind: t.kind, at: { in: p.in, slot: p.slot, after: i ? [list[i - 1], list[i - 2] ?? null] : [null] }, props: t.props });
      have.add(id);
      return true;
    };
    for (const id of changeIds) {
      const c = this.change(id), next = c && this.streams.get(c.stream)?.[c.n];
      const freed = new Set(next?.did?.k === "room" ? next.ops.flatMap((o) => (o.o === "back" ? o.ids : [])) : []);
      for (const op of c?.ops ?? []) {
        if (op.o === "add") { if (need(op.at.in)) { ops.push(op); have.add(op.id); } }
        else if (op.o === "set") { if (need(op.id)) ops.push(op); }
        else if (op.o === "move") { if (need(op.id) && need(op.at.in)) ops.push(op); }
        else if (op.o === "del") { const ids = op.ids.filter((x) => have.has(x) && !freed.has(x)); if (ids.length) ops.push({ o: "del", ids }); }
        else if (op.o === "rename" || op.o === "both") ops.push(op);
      }
    }
    return ops.length ? this.act(into, who, ops, when, { k: "bring", from }) : null;
  }

  // ------------------------------------------------------------------ views

  /** Everything that counts in a lane right now, or (with `cap`) at an earlier moment. */
  view(laneId: string, cap?: Seen): View {
    return cap ? this.workOut(laneId, cap) : this.current(laneId).view;
  }

  private workOut(laneId: string, cap?: Seen): View {
    let short = false;
    const seen: Seen = {};
    const lanesIn = new Set<string>();
    for (let l: string | undefined = laneId, hops = 0; l && hops < 50; hops++) {
      lanesIn.add(l);
      l = this.lanes.get(l)?.on;
    }
    const order = new Order([...lanesIn]);
    const lengthOf = (s: string): number => {
      const list = this.streams.get(s);
      if (!list) return 0;
      // A gap means a piece has not arrived yet: stop there, the rest shows up when it does.
      let n = 0;
      while (n < list.length && list[n]) n++;
      return cap ? Math.min(n, cap[s] ?? 0) : n;
    };
    for (const s of this.streams.keys()) if (lanesIn.has(laneOf(s))) { const n = lengthOf(s); if (n) seen[s] = n; }

    // Everything a try-out that was kept brings along, and what was kept into it before that. The work
    // of one that was kept and then switched off stays in the list, switched off, so that its
    // neighbours keep their place and it can come back to exactly where it was.
    const all: Seen = { ...seen }, joins = new Map<Op, Join>(), everything: Seen = {}, brought = new Set<string>(), upto: Seen = {};
    for (const s of this.streams.keys()) everything[s] = lengthOf(s);
    for (let grew = true; grew;) {
      grew = false;
      for (const s of Object.keys(all)) for (const c of (this.streams.get(s) ?? []).slice(0, all[s])) for (const op of c.ops) {
        if (op.o !== "join" || joins.has(op)) continue;
        const reach: Seen = {};
        if (Object.keys(op.with).some((j) => laneOf(j) === op.lane && lengthOf(j) < op.with[j])) short = true;
        // Only its own work: what it had seen of other try-outs has a switch of its own.
        for (const [j, list] of this.streams) {
          if (laneOf(j) !== op.lane) continue;
          const most = lengthOf(j);
          let n = Math.min(op.with[j] ?? 0, most);
          if (!isOffer(op.lane) && !isOffer(laneOf(c.stream))) {
            // Taken out, worked on, and put in again: then it comes as it is by now.
            const now = this.inForce(everything, c);
            while (n < most && (now ? !this.inForce(list[n].seen, c) : !saw(list[n], c))) n++;
          }
          if (n) reach[j] = n;
          if (n > (all[j] ?? 0)) all[j] = n;
        }
        joins.set(op, { by: c, op, reach });
        brought.add(op.lane);
        grew = true;
      }
      // Whatever somebody has had in front of them, they may have worked on. So that stays in the list, too.
      if (brought.size) for (const s of Object.keys(all)) for (; (upto[s] ?? 0) < all[s]; upto[s] = (upto[s] ?? 0) + 1) {
        const c = this.streams.get(s)![upto[s] ?? 0];
        for (const j in c.seen) if (brought.has(laneOf(j)) && c.seen[j] > (all[j] ?? 0)) { const n = Math.min(c.seen[j], everything[j] ?? 0); if (n > (all[j] ?? 0)) { all[j] = n; grew = true; } }
      }
    }
    const changes = this.gather(all), put = [...joins.values()];
    return { changes, ...whatCounts(changes, seen, order, put), order, seen: all, lanes: lanesIn, short, joins: put };
  }

  /**
   * As far as somebody knew who had seen this much: was that change there, and not switched off?
   * Only what was said in the same lane counts: an idea may leave out what it likes.
   */
  private inForce(seen: Seen, x: Change, hops = 0): boolean {
    return (seen[x.stream] ?? 0) >= x.n && (this.lastWord(seen, x, hops)?.on ?? true);
  }

  private lastWord(seen: Seen, x: Change, hops = 0): { by: Change; on: boolean } | undefined {
    for (; this.saidUpto < this.heard.length; this.saidUpto++) {
      const c = this.heard[this.saidUpto];
      for (const op of c.ops) if (op.o === "off" || op.o === "on") for (const id of op.changes) { const all = this.said.get(id); if (all) all.push({ by: c, on: op.o === "on" }); else this.said.set(id, [{ by: c, on: op.o === "on" }]); }
    }
    let last: { by: Change; on: boolean } | undefined;
    if (hops < 200) for (const w of this.said.get(x.id) ?? []) if (laneOf(w.by.stream) === laneOf(x.stream) && (!last || inOrder(w.by, last.by) > 0) && this.inForce(seen, w.by, hops + 1)) last = w;
    return last;
  }

  private gather(seen: Seen): Change[] {
    const out: Change[] = [];
    for (const s in seen) for (const c of (this.streams.get(s) ?? []).slice(0, seen[s])) if (c) out.push(c);
    return out.sort(inOrder);
  }

  private shownFrom(view: View): Shown {
    return tidy(State.play(view.changes, view.off, view.order));
  }

  /** The project in a lane, right now. */
  shown(laneId: string): Shown {
    return this.current(laneId).shown;
  }

  /** What it would look like if these steps were taken. Nothing is written down. */
  imagine(laneId: string, ops: Op[]): Shown {
    const v = this.view(laneId);
    const s = State.play(v.changes, v.off, v.order);
    s.apply(this.draft(laneId, "", ops, v.seen, 0));
    return tidy(s);
  }

  shownAt(laneId: string, moment: Seen): Shown {
    const now = this.current(laneId);
    return sameSeen(now.view.seen, moment) ? now.shown : this.shownFrom(this.view(laneId, moment));
  }

  private current(laneId: string): Cached {
    const old = this.cache.get(laneId);
    if (old && old.laneRev === this.laneRev) {
      if (old.upto === this.heard.length) return old;
      const next = this.carryOn(old);
      if (next) {
        const now: Cached = { view: next.view, state: old.state, shown: next.fresh ? tidy(old.state) : old.shown, upto: this.heard.length, laneRev: this.laneRev };
        this.cache.set(laneId, now);
        return now;
      }
    }
    const view = this.workOut(laneId);
    const state = State.play(view.changes, view.off, view.order);
    const now: Cached = { view, state, shown: tidy(state), upto: this.heard.length, laneRev: this.laneRev };
    this.cache.set(laneId, now);
    return now;
  }

  /** Usually it is just a few new changes at the end: no need to play years of work again. */
  private carryOn(old: Cached): { view: View; fresh: number } | null {
    const seen = { ...old.view.seen };
    const fresh: Change[] = [];
    const words = new Set([...old.view.words.values()].flat());
    let last = old.view.changes.at(-1);
    for (let i = old.upto; i < this.heard.length; i++) {
      const c = this.heard[i];
      if (!old.view.lanes.has(laneOf(c.stream))) {
        // Work in a try-out from before anybody there knew that it was kept.
        if (old.view.short || old.view.joins.some((j) => j.op.lane === laneOf(c.stream) && !this.inForce(c.seen, j.by))) return null;
        continue;
      }
      if (c.n !== (seen[c.stream] ?? 0) + 1 || (last && inOrder(last, c) >= 0) || c.ops.some((o) => o.o === "off" || o.o === "on" || o.o === "join")) return null;
      if (old.view.joins.length) for (const s in c.seen) if (c.seen[s] > (seen[s] ?? 0) && old.view.joins.some((j) => j.op.lane === laneOf(s))) return null;
      // Somebody was working without knowing what had been switched off: that may bring it back.
      for (const w of words) if (!saw(c, w)) return null;
      seen[c.stream] = c.n;
      fresh.push(c);
      last = c;
    }
    if (!fresh.length) return { view: old.view, fresh: 0 };
    // The missing piece has come, and what we heard before it counts from now on too.
    if (fresh.some((c) => this.streams.get(c.stream)![seen[c.stream]])) return null;
    for (const c of fresh) old.state.apply(c);
    return { view: { ...old.view, changes: old.view.changes.concat(fresh), seen }, fresh: fresh.length };
  }

  filesOf(shown: Shown, stamp = 0): Files {
    const out: Files = new Map();
    for (const id of shown.things.get(ROOT)!.kids.files ?? []) {
      const f = shown.things.get(id)!;
      out.set(String(f.props.name), formatOf(f.kind).write(f, shown.things, (h) => this.needBlob(h), stamp));
    }
    return out;
  }

  /** The files as they are now, for somebody to open in another program and save again. */
  handOut(laneId: string): Files {
    const last = this.heard.at(-1);
    return this.filesOf(this.shown(laneId), last ? this.stampFor(last) : 0);
  }

  filesAt(laneId: string, moment?: Seen): Files {
    return this.filesOf(moment ? this.shownAt(laneId, moment) : this.shown(laneId));
  }

  needBlob(hash: string): Uint8Array {
    const b = this.store.blob(hash);
    if (!b) throw new Error(`A picture or sound is still on its way (${hash.slice(0, 8)})`);
    return b;
  }

  // ----------------------------------------------------------------- saving

  private write(lane: string, who: string, ops: Op[], seen: Seen, when: number, did?: Did): Change {
    const c = this.draft(lane, who, ops, seen, when);
    if (did) c.did = did;
    this.keep({ t: "change", c });
    return c;
  }

  private draft(lane: string, who: string, ops: Op[], seen: Seen, when: number): Change {
    // A stream is one unbroken strand of work. If this work started from something older than
    // the end of our strand (a second window, an old copy), it gets a strand of its own.
    // So "seen up to number 7" can never claim a change that was not really in front of anyone.
    const mine = `${lane}~${this.device}`;
    let stream = mine;
    for (let k = 1; (seen[stream] ?? 0) < (this.streams.get(stream)?.length ?? 0); k++) stream = `${mine}.${k}`;
    const n = (this.streams.get(stream)?.length ?? 0) + 1;
    const last = this.streams.get(stream)?.at(-1);
    return { id: `${stream}#${n}`, stream, n, at: this.top + 1, when, who, seen: { ...seen }, ...(last ? { prev: printOf(last) } : {}), ops };
  }

  /** Writes steps straight into a lane: how choices are answered. */
  act(lane: string, who: string, ops: Op[], when = Date.now(), did?: Did): Change {
    return this.write(lane, who, ops, this.view(lane).seen, when, did);
  }

  /**
   * Keeps whatever is in these files. This never refuses, never asks, and never
   * overwrites what someone else did in the meantime.
   */
  save(laneId: string, files: Files, opts: SaveOptions): SaveResult {
    const now = this.view(laneId).seen;
    const wanted = opts.base === undefined ? null : Array.isArray(opts.base) ? opts.base : [opts.base];
    let base: Seen;
    if (wanted?.length === 1) base = wanted[0];
    else {
      const found = wanted ? this.grewFrom(laneId, files, wanted) : this.handedIn(laneId, files, opts);
      if (found.exact && !wanted && !sameSeen(found.moment, now)) return { is: "old", moment: found.moment };
      base = found.moment;
    }
    // A base from another lane, or from a computer that is ahead of us, is cut down to what we know.
    const head = sameSeen(base, now) ? this.current(laneId) : null;
    const from = head ? head.view : this.view(laneId, base);
    const atHead = !!head || sameSeen(from.seen, now);
    // The work is tried out on the real thing: if it cannot be written down, that copy is thrown away.
    const trial = head ? head.state : State.play(from.changes, from.off, from.order);
    const shown = head ? head.shown : tidy(trial);
    // Files that were taken away meanwhile, but not for whoever has just saved them.
    const there = (s: Shown, name: string): string | undefined => (s.things.get(ROOT)!.kids.files ?? []).find((id) => s.things.get(id)!.props.name === name);
    const missed = atHead ? [] : (opts.fresh ?? (opts.whole ? [] : [...files.keys()])).filter((name) => { const f = there(shown, name); return f && !this.shown(laneId).things.has(f); });
    const c: Change = { ...this.draft(laneId, opts.who, [], from.seen, opts.when ?? Date.now()), file: true };
    const blobs: Uint8Array[] = [];
    let k = 0;
    const mint = () => `${c.id}.${k++}`;
    const blobNow = new Map<string, Uint8Array>();
    const next = this.readFiles(shown, files, opts.whole ?? false, mint, (b) => { const h = hashOf(b); if (!blobNow.has(h) && !this.store.hasBlob(h)) { blobNow.set(h, b); blobs.push(b); } return h; });

    // Which program wrote the file is nothing anybody did.
    if (diffThings(shown.things, next).every((op) => op.o === "set" && op.key === "~meta")) return this.bringAlong(laneId, files, missed, shown, opts) ?? { is: "same", moment: from.seen };
    // Working on top of a tidied project makes the tidying real. Open choices stay open.
    const ops = diffThings(untidied(trial, shown), next);
    // But that is not something the person did, so nobody is told that they did.
    for (const op of ops) {
      if (op.o === "set" && same(shown.things.get(op.id)?.props[op.key] ?? null, op.to)) op.tidy = true;
      if (op.o === "del" && !op.ids.some((x) => shown.things.has(x))) op.tidy = true;
    }
    for (const id of next.get(ROOT)!.kids.files ?? []) {
      const f = next.get(id)!, was = shown.things.get(id);
      if (f.kind !== "text" || !was || !isCode(String(f.props.name))) continue;
      const r = findRename((was.kids.lines ?? []).map((l) => shown.things.get(l)!), (f.kids.lines ?? []).map((l) => next.get(l)!));
      if (r) ops.push({ o: "rename", file: id, ...r });
    }
    c.ops = ops;
    const sb3 = (opts.fresh ?? [...files.keys()]).filter((n) => /\.sb3$/i.test(n));
    if (sb3.length === 1) { const stamp = stampOfSb3(files.get(sb3[0])!); if (stamp !== null) c.stamp = stamp; }

    // Prove it before promising it: play it back and check it says exactly what they made.
    if (head) this.cache.delete(laneId);
    trial.apply(c);
    let check = tidy(trial);
    // Two that look like two ideas for one place, but the kid has them both right there in the file.
    const allowBoth = () => {
      for (let round = 0; round < 20; round++) {
        const meant = check.clashes.filter(([a, b]) => next.has(a) && next.has(b)).map((ids): Op => ({ o: "both", ids }));
        if (!meant.length) return;
        trial.apply({ ...c, ops: meant });
        c.ops.push(...meant);
        check = tidy(trial);
      }
    };
    allowBoth();
    for (let round = 0; round < 4 && diffThings(check.things, next).length; round++) {
      const left = diffThings(round % 2 ? check.things : untidied(trial, check), next);
      if (!left.length) continue;
      const more: Change = { ...c, ops: left };
      trial.apply(more);
      c.ops.push(...left);
      check = tidy(trial);
      allowBoth();
    }
    const blobOf = (h: string) => blobNow.get(h) ?? this.needBlob(h);
    for (const [name, bytes] of files) {
      if (this.saysTheSame(check, name, bytes, blobOf)) continue;
      // Should never happen. If it does, keep the file itself, byte for byte.
      const why = JSON.stringify(diffThings(check.things, next).slice(0, 3)).slice(0, 600);
      const plain = formatFor("blob").read(name, bytes, { before: new Map(), out: new Map(), mint, keepBlob: (b) => { const h = hashOf(b); blobNow.set(h, b); blobs.push(b); return h; } })!;
      const fix: Op[] = [];
      for (const id of check.things.get(ROOT)!.kids.files ?? []) if (check.things.get(id)!.props.name === name) fix.push({ o: "del", ids: [id] });
      fix.push({ o: "add", id: plain.id, kind: "blob", at: { in: ROOT, slot: "files", after: [] }, props: plain.props });
      trial.apply({ ...c, ops: fix });
      c.ops.push(...fix);
      check = tidy(trial);
      this.problems.push(`${name} was kept whole, because it could not be taken apart safely. ${why}`);
    }
    // Something was waiting for a choice, and now its rival is gone or has another name. The file does
    // not have it, so this change leaves it out; but nobody asked for that, so it comes right back.
    const waited = (id: string): boolean => { for (let at = id; at && at !== ROOT; at = trial.nodes.get(at)?.parent ?? "") if (shown.waiting.has(at)) return true; return false; };
    const freed = shown.waiting.size ? [...new Set(c.ops.flatMap((o) => (o.o === "del" ? o.ids.filter(waited) : [])))] : [];
    const upto = this.heard.length;
    this.keep({ t: "change", c }, blobs);
    if (head) this.cache.set(laneId, { view: { ...from, changes: from.changes.concat(c), seen: { ...from.seen, [c.stream]: c.n } }, state: trial, shown: check, upto: upto + 1, laneRev: this.laneRev });
    if (freed.length) this.write(laneId, opts.who, [{ o: "back", ids: freed }], momentAfter(c), c.when, { k: "room", of: [c.id] });
    return this.bringAlong(laneId, files, missed, shown, opts) ?? { is: "saved", change: c, moment: momentAfter(c), woven: !atHead || freed.length > 0 };
  }

  /**
   * Somebody saved a file that had been taken away here in the meantime. They have all of it in front
   * of them, so all of it comes back, just as they saved it.
   */
  private bringAlong(laneId: string, files: Files, names: string[], then: Shown, opts: SaveOptions): SaveResult | null {
    let last: SaveResult | null = null;
    for (const name of names) {
      const bytes = files.get(name)!, when = opts.when ?? Date.now();
      if (this.saysTheSame(this.shown(laneId), name, bytes, (h) => this.needBlob(h))) continue;
      const f = then.things.get(ROOT)!.kids.files.find((id) => then.things.get(id)!.props.name === name)!;
      const ops = this.putBack(laneId, f, () => then);
      const change = ops.length ? this.act(laneId, opts.who, ops, when, { k: "again" }) : undefined;
      const r = this.save(laneId, new Map([[name, bytes]]), { who: opts.who, base: this.view(laneId).seen, when });
      if (r.is === "saved") last = { ...r, woven: true };
      else if (change) last = { is: "saved", change, moment: r.moment, woven: true };
    }
    return last;
  }

  private saysTheSame(shown: Shown, name: string, bytes: Uint8Array, blob: (h: string) => Uint8Array): boolean {
    for (const id of shown.things.get(ROOT)!.kids.files ?? []) {
      const f = shown.things.get(id)!;
      if (f.props.name !== name) continue;
      const format = formatOf(f.kind);
      const written = format.write(f, shown.things, blob);
      return format.equal ? format.equal(written, bytes) : hashOf(written) === hashOf(bytes);
    }
    return false;
  }

  private readFiles(shown: Shown, files: Files, whole: boolean, mint: () => string, keepBlob: (b: Uint8Array) => string): Things {
    const out: Things = new Map();
    const before = shown.things;
    const root = before.get(ROOT)!;
    const list: string[] = [];
    const byName = new Map((root.kids.files ?? []).map((id) => [String(before.get(id)!.props.name), before.get(id)!]));
    const missing = whole ? [...byName].filter(([n]) => !files.has(n)).map(([, f]) => f) : [];
    const read = (name: string, bytes: Uint8Array, was?: Thing): string => {
      for (const format of formatsFor(name)) {
        const t = format.read(name, bytes, { was: was?.kind === format.kind ? was : undefined, before, out, mint, keepBlob });
        if (t) return t.id;
      }
      throw new Error("unreachable: any file can be kept as it is");
    };
    const done = new Set<string>();
    for (const id of root.kids.files ?? []) {
      const f = before.get(id)!;
      const name = String(f.props.name);
      const bytes = files.get(name);
      if (bytes) list.push(read(name, bytes, f));
      else if (!whole) { copyThing(id, before, out); list.push(id); }
      done.add(name);
    }
    for (const [name, bytes] of files) {
      if (done.has(name)) continue;
      // A new name with old contents is a file that was renamed.
      const i = missing.findIndex((f) => similar(this.quietWrite(f, before), bytes, f.kind));
      const was = i >= 0 ? missing.splice(i, 1)[0] : undefined;
      list.push(read(name, bytes, was));
    }
    out.set(ROOT, { id: ROOT, kind: "project", props: {}, kids: list.length ? { files: list } : {} });
    return out;
  }

  private quietWrite(f: Thing, things: Things): Uint8Array | null {
    try {
      return formatOf(f.kind).write(f, things, (h) => this.needBlob(h));
    } catch {
      return null;
    }
  }

  // ----------------------------------------------- which version is this from?

  /**
   * Someone hands us a file. From a USB stick, an email, a downloads folder full of
   * "Game (3) FINAL.sb3". Which moment did it grow out of? The one it differs from least.
   */
  grewFrom(laneId: string, files: Files, among?: Seen[]): { moment: Seen; exact: boolean } {
    const marks = new Map([...files].map(([n, b]) => [n, formatsFor(n).map((f) => f.marks(b))[0]]));
    const distance = (seen: Seen): number => {
      let d = 0;
      for (const [name, m] of marks) {
        const o = this.marksAt(laneId, seen, name);
        for (const [k, n] of m) d += Math.max(0, n - (o.get(k) ?? 0));
        for (const [k, n] of o) d += Math.max(0, n - (m.get(k) ?? 0));
      }
      return d;
    };
    const moments = among?.length ? among.map((seen) => ({ seen })) : this.moments(laneId);
    const picks: number[] = [];
    // All of the newest, then fewer and fewer. Always the same old ones, so their marks are known already.
    for (let i = moments.length - 1, step = 1; i >= 0; i = Math.floor((i - 1) / step) * step) { picks.push(i); if (picks.length > 40 && picks.length % 4 === 0) step *= 2; }
    if (!picks.includes(0) && moments.length) picks.push(0);
    let best = { i: moments.length - 1, d: Infinity };
    const tried = new Set<number>();
    const look = (i: number) => {
      if (i < 0 || i >= moments.length || tried.has(i)) return;
      tried.add(i);
      const d = distance(moments[i].seen);
      if (d < best.d || (d === best.d && i > best.i)) best = { i, d };
    };
    for (const i of picks) { look(i); if (best.d === 0) break; }
    // The skipped ones around the best guess might be better still.
    if (best.d > 0) for (let i = best.i - 25; i <= best.i + 25; i++) look(i);
    return moments.length ? { moment: moments[best.i].seen, exact: best.d === 0 } : { moment: {}, exact: false };
  }

  /** A number for each change this computer has heard of. It means: the project as it was here just then. */
  private stampFor(c: Change): number {
    return (parseInt(hashOf(`${this.info.id}|${this.device}|${c.id}`).slice(0, 8), 16) & 0x3fffffff) || 1;
  }

  /** Was a Scratch file with this number handed out from this project, on this computer? */
  gaveOut(stamp: number): boolean { return this.placeOfStamp(stamp) !== undefined; }

  private placeOfStamp(stamp: number): number | undefined {
    // After two computers had one name, nobody knows any more in which order things came.
    if (!stamp || this.forked.size) return undefined;
    for (; this.stampsUpto < this.heard.length; this.stampsUpto++) this.stamps.set(this.stampFor(this.heard[this.stampsUpto]), this.stampsUpto);
    return this.stamps.get(stamp);
  }

  /** What was on show in a lane when a file with this number was handed out here. */
  private momentOfStamp(laneId: string, stamp: number): Seen | null {
    const i = this.placeOfStamp(stamp);
    if (i === undefined) return null;
    const upto: Seen = {};
    for (const c of this.heard.slice(0, i + 1)) if ((upto[c.stream] ?? 0) < c.n) upto[c.stream] = c.n;
    return this.view(laneId, upto).seen;
  }

  /** What has been saved here from the window that had this number, oldest first. */
  private savedWith(laneId: string, stamp: number, who?: string): Change[] {
    const mine = `${laneId}~${this.device}`;
    return this.view(laneId).changes.filter((c) => c.stamp === stamp && (c.stream === mine || c.stream.startsWith(`${mine}.`)) && (who === undefined || c.who === who));
  }

  /**
   * A file that comes from outside: dropped here, or found in Downloads. There may be many old ones
   * lying about, so what it looks like comes first, and the number it carries helps.
   */
  private handedIn(laneId: string, files: Files, opts: SaveOptions): { moment: Seen; exact: boolean } {
    const [[name, bytes]] = files.size === 1 ? files : [["", new Uint8Array()]];
    const stamp = /\.sb3$/i.test(name) ? stampOfSb3(bytes) : null;
    const looks = this.grewFrom(laneId, files);
    if (stamp === null || (looks.exact && !opts.live)) return looks;
    const start = this.momentOfStamp(laneId, stamp), saves = this.savedWith(laneId, stamp, opts.mine ? opts.who : undefined);
    const last = saves.at(-1);
    if (!last) return start && !looks.exact ? { moment: start, exact: false } : looks;
    const chain = [...(start ? [start] : []), ...saves.map(momentAfter)];
    const near = stamp ? this.grewFrom(laneId, files, chain) : looks, newest = chain.at(-1)!;
    if (Math.abs((opts.when ?? Date.now()) - last.when) < 2 * 3_600_000) {
      const m = formatsFor(name)[0].marks(bytes), end = this.marksAt(laneId, newest, name), was = this.marksAt(laneId, last.seen, name), then = this.marksAt(laneId, near.moment, name);
      const has = (a: Map<string, number>, k: string): number => a.get(k) ?? 0;
      // The same window a little later, without what was made there last: that was deleted again. Or it
      // still has something from there. If neither is so, it is an older copy that somebody has gone on from.
      const lacks = [...end.keys()].filter((k) => has(m, k) < has(end, k));
      if (lacks.every((k) => has(was, k) < has(end, k)) || [...m.keys()].some((k) => has(end, k) > has(then, k))) return { moment: newest, exact: false };
    }
    return looks.exact ? looks : near;
  }

  /**
   * A program has just written this file in the project's folder. Which version did it have open?
   * `had` are the versions the file has had there since a program last saved it, that save first.
   * `opened` says whether anybody has read the newest of them, and how soon after it was put there.
   */
  baseOf(laneId: string, name: string, bytes: Uint8Array, had: Seen[], opened?: Opened): { base: Seen; unsure?: true } {
    const from = this.openedAs(laneId, name, bytes, had, opened), now = this.view(laneId).seen;
    if (sameSeen(from.base, now) || /\.sb3$/i.test(name)) return from;
    // They were still at it when the idea was kept, and that is worth knowing: their work goes along.
    if (this.view(laneId).joins.some((j) => j.op.lane === laneId && this.inForce(now, j.by) && !this.inForce(from.base, j.by))) return from;
    // When only other things have changed since, this file was as new as can be.
    const then = this.filesAt(laneId, from.base).get(name), is = this.filesAt(laneId).get(name);
    return then && is && sameBytes(then, is) ? { ...from, base: now } : from;
  }

  private openedAs(laneId: string, name: string, bytes: Uint8Array, had: Seen[], opened?: Opened): { base: Seen; unsure?: true } {
    const now = had.at(-1)!;
    if (/\.sb3$/i.test(name)) {
      const stamp = stampOfSb3(bytes), last = stamp === null ? undefined : this.savedWith(laneId, stamp).at(-1);
      const base = last ? momentAfter(last) : stamp ? this.momentOfStamp(laneId, stamp) : null;
      if (base) return { base };
    }
    if (had.length < 2) return { base: now };
    const old = this.grewFrom(laneId, new Map([[name, bytes]]), had).moment;
    if (sameSeen(old, now)) return { base: now };
    // It looks more like an earlier version than like the one that is there. Either it is an old window
    // that has not noticed anything, or somebody has just deleted what was new. Those must not be mixed up.
    if (opened === "no") return { base: old };
    if (opened === "later") return { base: now };
    const m = formatsFor(name)[0].marks(bytes), n = this.marksAt(laneId, now, name), o = this.marksAt(laneId, old, name), before = this.marksAt(laneId, had[0], name);
    const more = (a: Map<string, number>, b: Map<string, number>, k: string): boolean => (a.get(k) ?? 0) > (b.get(k) ?? 0);
    const lacks = [...n.keys()].filter((k) => more(n, m, k));
    // The one who saves had all of it in their own last save, so they know about it.
    if (lacks.every((k) => (before.get(k) ?? 0) >= n.get(k)!)) return { base: now };
    // It still has something that is gone from the newest one: nobody types that in again by chance.
    if ([...m.keys()].some((k) => more(o, n, k) && more(m, n, k))) return { base: old };
    const own = [...m.keys()].filter((k) => more(m, n, k) && more(m, o, k)), isText = formatsFor(name)[0].kind === "text";
    if (!own.length && lacks.length) return { base: now, unsure: true };
    // It has a part of what was new, or the same with other words.
    if ([...m.keys()].some((k) => more(m, o, k) && more(n, o, k) && (!isText || (k.trim().length > 11 && !/^\s*(import|from|#include|using|<)/.test(k))))) return { base: now, unsure: true };
    if (isText && lacks.length && lacks.every((k) => own.some((x) => alike(k.trim(), x.trim()) > 0.55))) return { base: now };
    return { base: old };
  }

  /** The project is being put in a folder just now: note what the files are made of while that is easy to see. */
  willAsk(laneId: string): void {
    const { view, shown } = this.current(laneId);
    for (const id of shown.things.get(ROOT)!.kids.files ?? []) this.marksAt(laneId, view.seen, String(shown.things.get(id)!.props.name));
  }

  /** The ids and pictures that were made here, after the project began. Nobody else's file has those by chance. */
  ownMarks(): Set<string> {
    const first = this.view(MAIN).changes[0]?.id, out = new Set<string>();
    for (const all of this.streams.values()) for (const c of all) {
      if (!c || c.id === first) continue;
      for (const op of c.ops) {
        if (op.o === "add" && op.kind === "block") out.add(op.id.slice(op.id.indexOf("/") + 1));
        const pic = op.o === "add" ? op.props.pic : op.o === "set" && op.key === "pic" ? op.to : undefined;
        if (pic && typeof pic === "object" && !Array.isArray(pic) && typeof pic.assetId === "string") out.add(pic.assetId);
      }
    }
    return out;
  }

  /** What a file was made of at some moment. The past does not change, so it is worked out once. */
  private marksAt(laneId: string, seen: Seen, name: string): Map<string, number> {
    const key = `${this.laneRev}|${laneId}|${name}|${Object.keys(seen).sort().map((s) => `${s}#${seen[s]}`).join()}`;
    if (!this.marksKnown.size) this.marksCount = 0;
    let m = this.marksKnown.get(key);
    if (m) { this.marksKnown.delete(key); this.marksKnown.set(key, m); return m; }
    m = new Map();
    const shown = this.shownAt(laneId, seen);
    for (const id of shown.things.get(ROOT)!.kids.files ?? []) {
      const f = shown.things.get(id)!, format = formatOf(f.kind);
      if (f.props.name === name) m = format.marksOf && format === formatsFor(name)[0] ? format.marksOf(f, shown.things) : formatsFor(name)[0].marks(format.write(f, shown.things, (h) => this.needBlob(h)));
    }
    this.marksKnown.set(key, m);
    this.marksCount += m.size;
    for (const [k, old] of this.marksKnown) { if (this.marksCount < 600_000 || k === key) break; this.marksKnown.delete(k); this.marksCount -= old.size; }
    return m;
  }

  /** Every moment this lane has been through, oldest first. */
  moments(laneId: string): { seen: Seen; change: Change }[] {
    const out: { seen: Seen; change: Change }[] = [];
    const seen: Seen = {};
    for (const c of this.view(laneId).changes) {
      mergeSeen(seen, { [c.stream]: c.n });
      for (const op of c.ops) if (op.o === "join") mergeSeen(seen, op.with);
      out.push({ seen: { ...seen }, change: c });
    }
    return out;
  }

  // ----------------------------------------------------- switches and choices

  switchOff(laneId: string, who: string, changes: string[], when = Date.now(), did: Did = { k: "off", of: changes }): Change {
    return this.act(laneId, who, [{ o: "off", changes }], when, did);
  }

  switchOn(laneId: string, who: string, changes: string[], when = Date.now(), did: Did = { k: "on", of: changes }): Change {
    return this.act(laneId, who, [{ o: "on", changes }], when, did);
  }

  /** Takes back this person's own latest work, and nobody else's. */
  undo(laneId: string, who: string, when = Date.now()): Change | Page | null {
    const c = this.latestBy(laneId, who), page = this.latestPageBy(laneId, who);
    if (page && page.at > (c?.at ?? 0)) return this.pageAgain(who, page.id, page.to);
    return c ? this.switchOff(laneId, who, [c.id], when, { k: "undo", of: [c.id] }) : null;
  }
  canUndo(laneId: string, who: string): boolean { return !!this.latestBy(laneId, who) || !!this.latestPageBy(laneId, who); }

  /** What Redo would bring back: the last Undo, as long as nothing new was made since. */
  undone(laneId: string, who: string): Change | null {
    const v = this.view(laneId);
    for (let i = v.changes.length - 1; i >= 0; i--) {
      const c = v.changes[i];
      if (c.who !== who || laneOf(c.stream) !== laneId || v.off.has(c.id) || c.did?.k === "redo") continue;
      return c.did?.k === "undo" ? c : null;
    }
    return null;
  }

  /** Takes the Undo itself back. So whatever was switched off before it is switched off again, too. */
  redo(laneId: string, who: string, when = Date.now()): Change | null {
    const u = this.undone(laneId, who);
    return u && this.switchOff(laneId, who, [u.id], when, { k: "redo", of: u.did!.k === "undo" ? u.did!.of : [] });
  }

  /** Makes a lane look the way it did then. Everything since is switched off, not lost. */
  goBack(laneId: string, who: string, moment: Seen, when = Date.now()): Change | null {
    const now = this.view(laneId), then = this.view(laneId, moment);
    const had = new Set(then.changes.map((c) => c.id));
    // Switches are never switched: what they are about is told directly.
    const only = new Set(now.changes.filter((c) => c.ops.every((o) => o.o === "off" || o.o === "on")).map((c) => c.id));
    /** Should it be off? Null when that is for something else to say. */
    const beOff = (c: Change, joins: Join[], off: Set<string>): boolean | null => {
      if (only.has(c.id)) return null;
      // What an idea brought along goes and comes with the idea. But what came into it later was not there then.
      if (!now.lanes.has(laneOf(c.stream)) && !joins.some((j) => !off.has(j.by.id) && (j.reach[c.stream] ?? 0) >= c.n)) return null;
      if (had.has(c.id)) return then.off.has(c.id);
      // What had to make way in a save, and came right back, is not something that happened later.
      return !(c.did?.k === "room" && c.did.of.every((x) => had.has(x)));
    };
    // Whatever is only here for the sake of something else needs a word of its own, or it goes when that goes.
    const loose = now.spared.size + then.spared.size > 0, off = new Set<string>(), on = new Set<string>();
    for (const c of now.changes) {
      const be = now.lanes.has(laneOf(c.stream)) ? beOff(c, [], now.off) : null;
      if (be && (loose || !now.off.has(c.id))) off.add(c.id);
      else if (be === false && (now.off.has(c.id) || now.spared.has(c.id))) on.add(c.id);
    }
    // An idea that was in it then and is not now comes back with what it had in it then.
    const joins = new Map<string, Seen>();
    for (const j of then.joins) if (!then.off.has(j.by.id) && now.off.has(j.by.id) && !now.lanes.has(j.op.lane)) joins.set(j.op.lane, mergeSeen(joins.get(j.op.lane) ?? {}, j.reach));
    let ops: Op[] = [];
    // One word may bring others with it, or take them along. So it is tried first, and what is not right yet is said as well.
    for (let round = 0; round < 6; round++) {
      ops = [...joins].map(([lane, reach]) => ({ o: "join" as const, lane, with: reach }));
      if (off.size) ops.push({ o: "off", changes: [...off] });
      if (on.size) ops.push({ o: "on", changes: [...on] });
      const c: Change = { ...this.draft(laneId, who, ops, now.seen, when), did: { k: "back", to: 0 } }, is = ops.length ? this.pretend(c, () => this.workOut(laneId)) : now;
      const wrong = is.changes.filter((x) => { const be = x.id === c.id ? null : beOff(x, is.joins, is.off); return be !== null && be !== is.off.has(x.id) && !(be ? off : on).has(x.id); });
      if (!wrong.length) break;
      for (const x of wrong) (beOff(x, is.joins, is.off) ? off : on).add(x.id);
    }
    return ops.length === 0 ? null : this.act(laneId, who, ops, when, { k: "back", to: then.changes.at(-1)?.when ?? 0 });
  }

  /** How much there is in a lane by now. */
  private lengths(lane: string): Seen {
    const out: Seen = {};
    for (const [s, list] of this.streams) if (laneOf(s) === lane) out[s] = list.length;
    return out;
  }

  /** How things would be if this had been written down. */
  private pretend<T>(c: Change, look: () => T): T {
    const list = this.streams.get(c.stream) ?? [], upto = this.heard.length;
    this.streams.set(c.stream, list);
    list.push(c);
    this.heard.push(c);
    try { return look(); } finally {
      list.pop();
      if (!list.length) this.streams.delete(c.stream);
      this.heard.pop();
      if (this.saidUpto > upto) {
        this.saidUpto = upto;
        for (const op of c.ops) if (op.o === "off" || op.o === "on") for (const id of op.changes) this.said.get(id)?.pop();
      }
    }
  }

  choices(laneId: string): OpenChoice[] {
    return this.shown(laneId).choices;
  }

  /** Picks an option. It is an ordinary change, so it can be undone or changed later like any other. */
  choose(laneId: string, who: string, choiceId: string, pick: number | { value: Json }, when = Date.now()): Change | null {
    const c = this.choices(laneId).find((x) => x.id === choiceId);
    if (!c) return null;
    const ops: Op[] = typeof pick === "number" ? c.picks[pick] : [{ o: "set", id: c.thing, key: c.key, to: pick.value }];
    return ops ? this.act(laneId, who, ops, when, { k: "choose", choice: c.id, what: c.kind }) : null;
  }

  // ---------------------------------------------------------------- logbook

  /** `by`: who does this to it, when that is not the one who wrote it. */
  addPage(page: Omit<Page, "id" | "when"> & { id?: string; when?: number }, blob?: Uint8Array, by = page.who): Page {
    const when = page.when ?? Date.now();
    const full: Page = { ...page, when, id: page.id ?? `p${hashOf(`${this.device}|${when}|${this.top}|${page.who}`).slice(0, 12)}` };
    if (blob) full.blob = hashOf(blob);
    this.keep({ t: "page", at: this.top + 1, by: `${this.device}:${page.who}`, page: full, ...(by === page.who ? {} : { who: by }) }, blob ? [blob] : []);
    return full;
  }

  /** Takes a page out of the logbook. It can always be found, and put back. */
  removePage(who: string, id: string): void {
    const p = this.pages.get(id);
    if (p && !p.removed) this.addPage({ ...p, removed: true }, undefined, who);
  }

  /** Makes a page what it was at some earlier time. */
  pageAgain(who: string, id: string, at: number): Page | null {
    const old = this.versions.get(id)?.find((v) => v.at === at);
    if (!old) return null;
    this.keep({ t: "page", at: this.top + 1, by: `${this.device}:${who}`, page: old.page, who, back: at });
    return old.page;
  }

  /** The last page this person changed or took out, and the version before that: Undo is for those as well. */
  private latestPageBy(laneId: string, who: string): { id: string; at: number; to: number } | null {
    let best: { id: string; at: number; to: number } | null = null;
    for (const [id, all] of this.versions) {
      // Where it stands now, once every "back to that one" has been followed.
      let i = all.length - 1;
      while (i > 0 && all[i].back !== undefined) i = all.findIndex((v) => v.at === all[i].back);
      if (i <= 0 || all[i].who !== who || all[i].page.lane !== laneId || all[i].at <= (best?.at ?? 0)) continue;
      best = { id, at: all[i].at, to: all[i - 1].back ?? all[i - 1].at };
    }
    return best;
  }

  // --------------------------------------------------------- getting things back

  /** The project as it was the last time this was in it. `from`: something that was made in it. */
  private lastWith(laneId: string, id: string, from?: Node): Shown | null {
    const { view, state } = this.current(laneId), n = state.nodes.get(id);
    if (!n) return null;
    const ends: Change[] = n.dels.map((d) => d.by), after: Seen[] = [];
    for (const w of view.words.get(n.addedBy.id) ?? []) ends.push(w);
    for (const c of view.changes) for (const op of c.ops) if (op.o === "join" && op.lane === laneOf(n.addedBy.stream)) { ends.push(...(view.words.get(c.id) ?? [])); after.push(momentAfter(c)); }
    const moments = [...new Set(ends)].sort((a, b) => inOrder(b, a)).map((c) => c.seen);
    for (const m of [...moments, ...(from ? [momentAfter(from.addedBy), from.addedBy.seen] : []), ...after.reverse(), momentAfter(n.addedBy)]) {
      const s = this.shownAt(laneId, m);
      if (s.things.has(id)) return s;
    }
    // It has never been on show here, but it has been where it was made.
    for (const c of from ? [from.addedBy, n.addedBy] : [n.addedBy]) {
      const lane = laneOf(c.stream), s = this.lanes.has(lane) ? this.shownAt(lane, momentAfter(c)) : null;
      if (s?.things.has(id)) return s;
    }
    return null;
  }

  /** The steps that put something back in its old place, with everything that was in it. */
  private putBack(laneId: string, id: string, then: (id: string, from?: Node) => Shown | null): Op[] {
    const { shown, state } = this.current(laneId), here = new Set(shown.things.keys()), ops: Op[] = [];
    const bring = (x: string, hops = 0, from?: Node): void => {
      if (here.has(x) || hops > 5000) return;
      const n = state.nodes.get(x);
      if (n?.parent) bring(n.parent, hops + 1, from ?? n);
      const old = here.has(x) ? null : then(x, from);
      if (!old) return;
      const parents = parentsOf(old.things);
      const put = (y: string): void => {
        const t = old.things.get(y)!, p = parents.get(y);
        if (!p) return;
        if (!here.has(y)) {
          const list = old.things.get(p.in)!.kids[p.slot], i = list.indexOf(y);
          ops.push({ o: "add", id: y, kind: t.kind, at: { in: p.in, slot: p.slot, after: i ? list.slice(Math.max(0, i - 4), i).reverse() : [null], ...(list[i + 1] ? { before: list[i + 1] } : {}) }, props: t.props });
          here.add(y);
        }
        for (const slot in t.kids) t.kids[slot].forEach(put);
      };
      put(x);
    };
    bring(id);
    return ops;
  }

  /** What a change took away is there again, and whatever else it did stays. */
  bringBack(laneId: string, who: string, changeId: string, when = Date.now()): Change | null {
    const ids = this.change(changeId)?.ops.flatMap((o) => (o.o === "del" && !o.tidy ? o.ids : [])) ?? [];
    return ids.length ? this.act(laneId, who, [{ o: "back", ids }], when, { k: "again" }) : null;
  }

  /** Something that is not there any more, or says something else now, as it was after that change. */
  again(laneId: string, who: string, changeId: string, thing: string, when = Date.now()): Change | null {
    const c = this.change(changeId);
    if (!c) return null;
    const ops = this.putBack(laneId, thing, (id, from) => this.lastWith(laneId, id, from));
    const again = ops.find((o) => o.o === "add" && o.id === thing) as Extract<Op, { o: "add" }> | undefined;
    const now = this.shown(laneId).things.get(thing)?.props ?? again?.props;
    if (!now) return null;
    const said: Record<string, Json> = {};
    for (const op of c.ops) if (op.o === "add" && op.id === thing) Object.assign(said, op.props); else if (op.o === "set" && op.id === thing) said[op.key] = op.to;
    for (const key in said) {
      if (key[0] === "~" || same(now[key] ?? null, said[key])) continue;
      if (again) again.props = { ...again.props, [key]: said[key] };
      else ops.push({ o: "set", id: thing, key, to: said[key] });
    }
    return ops.length ? this.act(laneId, who, ops, when, { k: "again" }) : null;
  }

  addStar(star: Omit<Star, "id" | "when"> & { id?: string; when?: number }): Star {
    const when = star.when ?? Date.now();
    const full: Star = { ...star, when, id: star.id ?? `s${hashOf(`${this.device}|${when}|${this.top}`).slice(0, 12)}` };
    this.keep({ t: "star", at: this.top + 1, by: `${this.device}:${star.who}`, star: full });
    return full;
  }

  change(id: string): Change | undefined {
    const [stream, n] = [id.slice(0, id.lastIndexOf("#")), Number(id.slice(id.lastIndexOf("#") + 1))];
    return this.streams.get(stream)?.[n - 1];
  }

  /** The last thing this person did that still counts, whatever it was: what the Undo button means. */
  latestBy(laneId: string, who: string): Change | undefined {
    const v = this.view(laneId);
    for (let i = v.changes.length - 1; i >= 0; i--) {
      const c = v.changes[i];
      if (c.who === who && !v.off.has(c.id) && laneOf(c.stream) === laneId && !["undo", "redo", "room"].includes(c.did?.k ?? "")) return c;
    }
    return undefined;
  }
}

const prints = new WeakMap<Change, string>();
function printOf(c: Change): string {
  let p = prints.get(c);
  if (!p) prints.set(c, (p = hashOf(JSON.stringify(c)).slice(0, 10)));
  return p;
}

/** The same change, in a strand with another name that begins at number `from`. */
function renamed(c: Change, was: string, name: string, from: number): Change {
  const safe = JSON.stringify(was).slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const swapped = JSON.parse(JSON.stringify(c).replace(new RegExp(`${safe}#(\\d+)`, "g"), (all, n: string) => (Number(n) >= from ? `${name}#${Number(n) - from + 1}` : all))) as Change;
  const seen: Seen = { ...c.seen };
  if ((seen[was] ?? 0) >= from) { seen[name] = seen[was] - from + 1; if (from > 1) seen[was] = from - 1; else delete seen[was]; }
  return { ...swapped, stream: name, n: c.n - from + 1, seen };
}

/**
 * What somebody made in their own copy of a project, as a try-out in the project it came from.
 * Doing it again later adds only what is new since.
 */
export function offering(copy: Project, home: Project, lane: Lane): { records: string[]; blobs: Uint8Array[] } {
  const fresh = copy.view(MAIN).changes.filter((c) => { const h = home.change(c.id); return !h || printOf(h) !== printOf(c); });
  const from = new Map<string, number>();
  for (const c of fresh) if (laneOf(c.stream) === MAIN) from.set(c.stream, Math.min(from.get(c.stream) ?? Infinity, c.n));
  const nameOf = (stream: string) => `${lane.id}~${stream.slice(stream.indexOf("~") + 1)}`;
  const seen = (s: Seen): Seen => {
    const out: Seen = {};
    for (const k in s) { const f = from.get(k); if (f && s[k] >= f) { out[nameOf(k)] = s[k] - f + 1; if (f > 1) out[k] = f - 1; } else out[k] = s[k]; }
    return out;
  };
  // Names of things and changes look like "main~a1b2#12"; nothing a kid writes does.
  const swap = <T>(v: T): T => JSON.parse(JSON.stringify(v).replace(/(main~[\w.-]+)#(\d+)/g, (all, stream: string, n: string) => { const f = from.get(stream); return f && Number(n) >= f ? `${nameOf(stream)}#${Number(n) - f + 1}` : all; })) as T;
  const last = new Map<string, Change>(), out: Rec[] = [{ t: "lane", at: copy.top, by: `offer:${lane.who}`, lane }];
  for (const c of fresh) {
    const f = from.get(c.stream);
    const now: Change = { ...c, ...(f ? { stream: nameOf(c.stream), n: c.n - f + 1 } : {}), seen: seen(c.seen), ops: swap(c.ops).map((op) => (op.o === "join" ? { ...op, with: seen(op.with) } : op)) };
    now.id = `${now.stream}#${now.n}`;
    delete now.prev;
    delete now.did;
    if (c.did?.k === "keep") now.did = c.did;
    const before = last.get(now.stream);
    if (before) now.prev = printOf(before);
    last.set(now.stream, now);
    out.push({ t: "change", c: now });
  }
  // Try-outs that were kept in the copy come along, so that what they joined is there.
  for (const l of new Set(fresh.map((c) => laneOf(c.stream)))) if (l !== MAIN && !home.lanes.has(l)) out.push({ t: "lane", at: copy.top, by: `offer:${lane.who}`, lane: copy.lane(l) });
  return { records: out.map((r) => JSON.stringify(r)), blobs: copy.store.blobs().filter((h) => !home.store.hasBlob(h)).map((h) => copy.store.blob(h)!) };
}

type Words = { words: Map<string, Change[]>; off: Set<string>; spared: Set<string> };

/**
 * What counts, and what is switched off by whom. Switching is a change like any other, so it can be
 * switched off too, and then it does not count. The latest word goes first, since only something
 * later can have switched it off. What was switched off inside an idea only counts while the idea is kept.
 *
 * And as with things that were removed: if somebody went on working on it, without having seen that it
 * was switched off, then it stays.
 */
function whatCounts(changes: Change[], own: Seen, order: Order, joins: Join[]): Words {
  const spared = new Set<string>(), reachOf = new Map<Op, Seen>(joins.map((j) => [j.op, j.reach]));
  for (;;) {
    const r = readWords(changes, own, order, spared, reachOf);
    const more = stillWanted(changes, r, order, joins);
    if (!more.size) return r;
    for (const x of more) spared.add(x);
  }
}

/** Somebody may have gone on in an idea without knowing that it was kept, and so later than that. */
function readWords(changes: Change[], own: Seen, order: Order, spared: Set<string>, reachOf: Map<Op, Seen>): Words {
  let start = own;
  for (let round = 0; ; round++) {
    const r = readOnce(changes, start, order, spared, reachOf), next = { ...own };
    for (const { reach, after } of r.kept) if (after) mergeSeen(next, reach);
    if (round > 8 || sameSeen(next, start)) return r;
    start = next;
  }
}

function readOnce(changes: Change[], own: Seen, order: Order, spared: Set<string>, reachOf: Map<Op, Seen>): Words & { kept: { reach: Seen; after: boolean }[] } {
  const words = new Map<string, Change[]>(), on = new Set(spared), off = new Set<string>(), reach = { ...own }, kept: { reach: Seen; after: boolean }[] = [];
  order.clear();
  for (let i = changes.length - 1; i >= 0; i--) {
    const c = changes[i];
    if (c.n > (reach[c.stream] ?? 0)) off.add(c.id);
    if (off.has(c.id)) continue;
    for (let k = c.ops.length - 1; k >= 0; k--) {
      const op = c.ops[k];
      if (op.o === "join") {
        const brought = reachOf.get(op) ?? {};
        order.joined(op.lane, c, brought);
        mergeSeen(reach, brought);
        kept.push({ reach: brought, after: Object.keys(brought).some((j) => brought[j] > (op.with[j] ?? 0)) });
      } else if (op.o === "on") { for (const id of op.changes) on.add(id); }
      else if (op.o === "off") for (const id of op.changes) {
        if (on.has(id)) continue;
        const said = words.get(id);
        if (said) said.push(c);
        else { words.set(id, [c]); off.add(id); }
      }
    }
  }
  return { words, off, spared, kept };
}

function stillWanted(changes: Change[], { words, off }: Words, order: Order, joins: Join[]): Set<string> {
  const out = new Set<string>(), all = [...new Set([...words.values()].flat())];
  if (!all.length) return out;
  // Nearly always everybody had seen everything, and then there is nothing to look into.
  const last: Seen = {}, known: Seen = { ...all[0].seen };
  for (const w of all) {
    last[w.stream] = Math.max(last[w.stream] ?? 0, w.n);
    for (const s in known) known[s] = Math.min(known[s], w.seen[s] ?? 0);
  }
  const unaware = (c: Change, w: Change): boolean => c.id !== w.id && !saw(c, w) && !saw(w, c) && !saw(order.came(w), c) && order.depth(c) <= order.depth(w);
  const works = (c: Change) => !off.has(c.id) && c.ops.some((o) => o.o === "add" || o.o === "set" || o.o === "move" || o.o === "back");
  const late = changes.filter((c) => c.n > (known[c.stream] ?? 0) && Object.keys(last).some((s) => (c.seen[s] ?? 0) < last[s]) && works(c) && all.some((w) => unaware(c, w)));
  if (!late.length) return out;

  const makers = new Map<string, Change[]>(), home = new Map<string, string>();
  for (const c of changes) for (const op of c.ops) {
    if (op.o === "add") { const m = makers.get(op.id); if (m) m.push(c); else makers.set(op.id, [c]); }
    if (op.o === "add" || op.o === "move") home.set(op.id, op.at.in);
  }
  for (const c of late) {
    const spare = (x: Change): void => {
      if (words.has(x.id) && words.get(x.id)!.every((w) => unaware(c, w))) out.add(x.id);
      if (off.has(x.id)) for (const j of joins) if ((j.reach[x.stream] ?? 0) >= x.n && words.get(j.by.id)?.every((w) => unaware(c, w))) out.add(j.by.id);
    };
    const touch = (id: string): void => { for (let at: string | undefined = id, hops = 0; at && at !== ROOT && hops < 5000; hops++, at = home.get(at)) for (const x of makers.get(at) ?? []) if (x.id !== c.id && saw(c, x)) spare(x); };
    for (const op of c.ops) {
      if (op.o === "set") { if (op.key[0] !== "~") touch(op.id); }
      else if (op.o === "add") touch(op.at.in);
      else if (op.o === "move") { touch(op.id); touch(op.at.in); }
      else if (op.o === "back") op.ids.forEach(touch);
    }
  }
  return out;
}

function tidy(state: State): Shown {
  const shown: Shown = { ...lookRaw(state), waiting: new Set(), waitingKeys: [], clashes: [] };
  const root = shown.things.get(ROOT)!;
  const names = new Map<string, string>();
  for (const id of root.kids.files ?? []) {
    const f = shown.things.get(id)!;
    formatOf(f.kind).tidy?.(f, shown);
    // Two new files with one name: the second gets a number.
    let name = String(f.props.name);
    for (let n = 2; names.has(name.toLowerCase()); n++) name = String(f.props.name).replace(/( \d+)?(\.[^.]*)?$/, (_, __, ext: string | undefined) => ` ${n}${ext ?? ""}`);
    names.set(name.toLowerCase(), id);
    f.props.name = name;
  }
  return shown;
}

/** The project before tidying, minus whatever is waiting for a choice. */
function untidied(state: State, shown: Shown): Things {
  const { things } = lookRaw(state);
  if (shown.waiting.size) for (const t of things.values()) for (const slot in t.kids) if (t.kids[slot].some((k) => shown.waiting.has(k))) t.kids[slot] = t.kids[slot].filter((k) => !shown.waiting.has(k));
  if (shown.waiting.size) {
    const live = new Set<string>();
    const walk = (id: string) => { live.add(id); const t = things.get(id)!; for (const s in t.kids) t.kids[s].forEach(walk); };
    walk(ROOT);
    for (const id of [...things.keys()]) if (!live.has(id)) things.delete(id);
  }
  for (const [id, key] of shown.waitingKeys) { const t = things.get(id); if (t) t.props[key] = null; }
  return things;
}

function copyThing(id: string, from: Things, to: Things): void {
  const t = from.get(id)!;
  to.set(id, t);
  for (const slot in t.kids) for (const k of t.kids[slot]) copyThing(k, from, to);
}

const similar = (a: Uint8Array | null, b: Uint8Array, kind: string): boolean => !!a && likeness(a, b, kind) >= 0.5;

/** 0: nothing in common. 1: the same. */
export function likeness(a: Uint8Array, b: Uint8Array, kind: string): number {
  const f = formatOf(kind);
  let ma: Map<string, number>, mb: Map<string, number>;
  try { ma = f.marks(a); mb = f.marks(b); } catch { return 0; }
  let shared = 0, total = 0;
  for (const [k, n] of ma) { total += n; shared += Math.min(n, mb.get(k) ?? 0); }
  for (const n of mb.values()) total += n;
  return total > 0 ? (2 * shared) / total : 0;
}
