// What did they do? Compares the project as it was with the project as it is now,
// and writes the difference down as small steps.
import { lineUp } from "./lineup.ts";
import { same } from "./look.ts";
import type { Op, Spot, Thing } from "./types.ts";
import { ROOT } from "./types.ts";

type Things = Map<string, Thing>;

export function parentsOf(things: Things): Map<string, { in: string; slot: string }> {
  const out = new Map<string, { in: string; slot: string }>();
  for (const t of things.values()) for (const slot in t.kids) for (const k of t.kids[slot]) out.set(k, { in: t.id, slot });
  return out;
}

export function diffThings(before: Things, after: Things, root = ROOT): Op[] {
  const ops: Op[] = [];

  const spotOf = (thing: Thing, slot: string, list: string[], i: number): Spot => {
    const after: (string | null)[] = [];
    if (i > 0) after.push(list[i - 1]);
    if (i > 1) after.push(list[i - 2]);
    // A neighbour that was already there is the steadiest landmark of all.
    for (let j = i - 1; j >= 0; j--) if (before.has(list[j])) { if (!after.includes(list[j])) after.push(list[j]); break; }
    if (i === 0) after.push(null);
    const spot: Spot = { in: thing.id, slot, after };
    if (i > 0) for (let j = i + 1; j < list.length; j++) if (before.has(list[j])) { spot.before = list[j]; break; }
    return spot;
  };

  const visit = (id: string): void => {
    const now = after.get(id)!;
    const old = before.get(id);
    if (old) {
      for (const key of new Set([...Object.keys(old.props), ...Object.keys(now.props)])) {
        const to = now.props[key] ?? null;
        if (!same(old.props[key] ?? null, to)) ops.push({ o: "set", id, key, to });
      }
    }
    for (const slot in now.kids) {
      const list = now.kids[slot];
      const oldList = (old?.kids[slot] ?? []).filter((k) => { const kid = after.get(k); return !!kid; });
      const here = new Set(list);
      const stayed = oldList.filter((k) => here.has(k));
      const stayedSet = new Set(stayed);
      const steady = new Set(lineUp(stayed, list.filter((k) => stayedSet.has(k))).map(([a]) => stayed[a]));
      list.forEach((kid, i) => {
        const t = after.get(kid)!;
        if (!before.has(kid)) {
          const op: Op = { o: "add", id: kid, kind: t.kind, at: spotOf(now, slot, list, i), props: t.props };
          if (t.kind === "line") {
            const near = [list[i - 1], list[i + 1]].map((k) => (k === undefined ? undefined : before.get(k))).find((x) => x && String(x.props.t).trim());
            const landmark = near ?? nearest(list, i, before);
            if (landmark) op.near = [landmark.id, String(landmark.props.i ?? "")];
          }
          ops.push(op);
        } else if (!steady.has(kid)) ops.push({ o: "move", id: kid, at: spotOf(now, slot, list, i) });
        visit(kid);
      });
    }
  };
  if (after.has(root)) visit(root);

  // Removed things, bundled so that a bundle is always kept or removed as a whole.
  const removed = (id: string) => !after.has(id);
  const gather = (id: string, into: string[]) => {
    if (removed(id)) into.push(id);
    const t = before.get(id)!;
    for (const slot in t.kids) for (const k of t.kids[slot]) gather(k, into);
  };
  const sweep = (id: string): void => {
    const t = before.get(id)!;
    for (const slot in t.kids) {
      let run: string[] = [];
      const flush = () => { if (run.length) ops.push({ o: "del", ids: run }); run = []; };
      for (const kid of t.kids[slot]) {
        if (!removed(kid)) { flush(); sweep(kid); continue; }
        if (before.get(kid)!.kind !== "line") flush();
        gather(kid, run);
      }
      flush();
    }
  };
  if (before.has(root)) sweep(root);
  return ops;
}

function nearest(list: string[], i: number, before: Things): Thing | undefined {
  for (let d = 1; d < 40; d++) {
    for (const j of [i - d, i + d]) {
      const t = list[j] === undefined ? undefined : before.get(list[j]);
      if (t && String(t.props.t).trim()) return t;
    }
  }
  return undefined;
}
