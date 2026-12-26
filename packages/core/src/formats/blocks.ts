// What all block languages share: keeping stacks of blocks legal when two people built on them.
import { apart, elsewhere, inOrder } from "../state.ts";
import type { Op, Thing } from "../types.ts";
import type { Shown, Things } from "./format.ts";

export const at = (things: Things, id: string): Thing => things.get(id)!;
export const kids = (t: Thing | undefined, slot: string): string[] => t?.kids[slot] ?? [];

/** What a block says, ignoring which block it is. Two blocks with one signature do the same job. */
export function sayBlock(things: Things, id: string): string {
  const t = things.get(id);
  if (!t) return "";
  const props = Object.keys(t.props).filter((k) => k[0] !== "~" && t.props[k] !== null).sort().map((k) => `${k}=${JSON.stringify(t.props[k])}`);
  const slots = Object.keys(t.kids).filter((s) => t.kids[s].length).sort().map((s) => `${s}(${t.kids[s].map((k) => sayBlock(things, k)).join(";")})`);
  return `${props.join(",")}|${slots.join(",")}`;
}

export function everyId(things: Things, id: string, into: string[] = []): string[] {
  const t = things.get(id);
  if (!t) return into;
  into.push(id);
  for (const s in t.kids) for (const k of t.kids[s]) everyId(things, k, into);
  return into;
}

const madeBy = (shown: Shown, id: string) => shown.state.nodes.get(id)?.addedBy;
export const madeApart = (shown: Shown, a: string, b: string): boolean => {
  const x = madeBy(shown, a), y = madeBy(shown, b);
  return !!x && !!y && apart(x, y);
};

/** As above, and nobody has saved with both of them on the screen since. */
export const unmet = (shown: Shown, a: string, b: string): boolean => {
  const x = madeBy(shown, a), y = madeBy(shown, b);
  return !!x && !!y && shown.state.unmet(x, y);
};

/** Both added the very same blocks in the same place: one lot is enough. */
export function hideTwinRuns(shown: Shown, list: string[]): string[] {
  const out: string[] = [];
  let run: string[] = [];
  for (let k = 0; k < list.length;) {
    const by = madeBy(shown, list[k]);
    let e = k + 1;
    while (e < list.length && madeBy(shown, list[e])?.stream === by?.stream && madeBy(shown, list[e])?.who === by?.who) e++;
    const next = list.slice(k, e);
    k = e;
    if (run.length >= next.length) {
      const tail = run.slice(run.length - next.length);
      if (tail.every((id, i) => unmet(shown, id, next[i]) && sayBlock(shown.things, id) === sayBlock(shown.things, next[i]))) continue;
    }
    out.push(...next);
    run = next;
  }
  return out;
}

/** Two things in one hole. Shows the newest, and offers the choice. */
export function settleSlot(shown: Shown, block: Thing, slot: string, loose?: { key: string }): void {
  const list = kids(block, slot);
  const looseValue = loose ? block.props[loose.key] ?? null : null;
  if (list.length + (looseValue !== null ? 1 : 0) < 2) return;
  const node = shown.state.nodes.get(block.id);
  type Rival = { id: string | null; say: string; by: ReturnType<typeof madeBy> };
  const rivals: Rival[] = list.map((id) => ({ id, say: sayBlock(shown.things, id), by: shown.state.nodes.get(id)?.placedBy }));
  if (looseValue !== null) rivals.push({ id: null, say: JSON.stringify(looseValue), by: node?.now.get(loose!.key)?.at(-1)?.by });
  rivals.sort((a, b) => (a.by && b.by ? shown.state.order.later(a.by, b.by) : 0));
  const different = rivals.filter((r, i) => rivals.findIndex((x) => x.say === r.say) === i);
  const now = different[different.length - 1];
  if (now.id) {
    block.kids[slot] = [now.id];
    if (loose) block.props[loose.key] = null;
  } else delete block.kids[slot];
  if (different.length < 2) return;
  for (const r of rivals) if (r !== now) { if (r.id) shown.waiting.add(r.id); else shown.waitingKeys.push([block.id, loose!.key]); }
  if (!different.some((d) => d.by && now.by && elsewhere(d.by, now.by))) return;
  const drop = (keep: Rival): Op[] => rivals.filter((r) => r !== keep).map((r): Op => (r.id ? { o: "del", ids: everyId(shown.things, r.id) } : { o: "set", id: block.id, key: loose!.key, to: null }));
  shown.choices.push({
    id: `slot:${block.id}:${slot}:${different.map((d) => d.by?.id).join()}`, kind: "slot", thing: block.id, key: slot, before: null,
    options: different.map((d) => ({ value: d.id ? { block: d.id } : looseValue, who: d.by?.who ?? "", change: d.by?.id ?? "", when: d.by?.when ?? 0 })),
    now: different.length - 1,
    picks: different.map(drop),
  });
}

/** Moves new scripts apart when two people dropped theirs on the same spot of the desk. */
export function spreadOut(shown: Shown, scripts: string[]): void {
  const box = (id: string) => {
    const t = at(shown.things, id);
    return { x: Number(t.props["~x"] ?? 0), y: Number(t.props["~y"] ?? 0), h: 60 + 48 * everyId(shown.things, id).length };
  };
  for (let i = 1; i < scripts.length; i++) {
    for (let j = 0, tries = 0; j < i && tries < 50; j++) {
      if (!unmet(shown, scripts[i], scripts[j])) continue;
      const a = box(scripts[i]), b = box(scripts[j]);
      if (Math.abs(a.x - b.x) < 260 && a.y < b.y + b.h && b.y < a.y + a.h) {
        at(shown.things, scripts[i]).props["~y"] = Math.round(b.y + b.h);
        j = -1;
        tries++;
      }
    }
  }
}

/** New scripts that say exactly the same, made at the same time by two people. */
export function hideTwinScripts(shown: Shown, scripts: string[], slot = "do"): string[] {
  const said = new Map<string, string>();
  return scripts.filter((id) => {
    const say = kids(shown.things.get(id), slot).map((b) => sayBlock(shown.things, b)).join(";");
    const twin = said.get(say);
    if (twin && unmet(shown, twin, id)) return false;
    said.set(say, id);
    return true;
  });
}
