import type { Raw } from "../look.ts";
import type { Change, Thing } from "../types.ts";

export type Things = Map<string, Thing>;

/** The project as shown to people: the raw look, tidied so that it always runs. */
export interface Shown extends Raw {
  /** Things kept out of sight while a choice about them is open. */
  waiting: Set<string>;
  /** The same, for single settings of a thing. */
  waitingKeys: [string, string][];
  /** Which two were taken for two ideas for the same place. */
  clashes: [string, string][];
}

export interface ReadTo {
  /** The same file as it was before, so that things keep their identity. */
  was?: Thing;
  before: Things;
  /** Where to put the things that were read. */
  out: Things;
  mint: () => string;
  keepBlob: (bytes: Uint8Array) => string;
}

export interface Format {
  kind: string;
  /** Returns null when this is not a file of this kind after all. */
  read(name: string, bytes: Uint8Array, to: ReadTo): Thing | null;
  /** `stamp` is a number the file may carry along, unseen, so that it can be told later which version it was. */
  write(file: Thing, things: Things, blob: (hash: string) => Uint8Array, stamp?: number): Uint8Array;
  tidy?(file: Thing, shown: Shown): void;
  /** Do two files say the same thing? Left out when only identical bytes will do. */
  equal?(a: Uint8Array, b: Uint8Array): boolean;
  /** A bag of small fingerprints, for telling which earlier version a file grew from. */
  marks(bytes: Uint8Array): Map<string, number>;
  /** The same marks, taken from a file that is in the project already. Only worth having where writing the file out is slow. */
  marksOf?(file: Thing, things: Things): Map<string, number>;
}

export const extOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

export function addMark(m: Map<string, number>, k: string): void {
  m.set(k, (m.get(k) ?? 0) + 1);
}

/**
 * Two people put the same things in the same place without knowing of each other. One lot is enough. One of
 * them may have made more than the other: then it is the shorter one that is too many.
 */
export function onlyOnce(ids: string[], by: (id: string) => Change | undefined, unmet: (a: string, b: string) => boolean, same: (a: string, b: string) => boolean, counts: (id: string) => boolean = () => true): string[] {
  const within = (few: string[], many: string[]) => few.some(counts) && many.some((_, at) => at + few.length <= many.length && few.every((id, i) => same(many[at + i], id)));
  const out: string[] = [];
  let run: string[] = [];
  for (let k = 0; k < ids.length;) {
    let e = k + 1;
    while (e < ids.length && by(ids[e])?.stream === by(ids[k])?.stream && by(ids[e])?.who === by(ids[k])?.who) e++;
    let next = ids.slice(k, e);
    k = e;
    // Where two passages meet, only that counts which neither had seen of the other's.
    let from = run.length, to = 0;
    while (from > 0 && unmet(run[from - 1], next[0])) from--;
    while (run.length && to < next.length && unmet(run[run.length - 1], next[to])) to++;
    const a = run.slice(from), b = next.slice(0, to);
    if (b.length <= a.length && within(b, a)) next = next.slice(to);
    else if (b.length > a.length && within(a, b)) out.length -= a.length;
    if (!next.length) continue;
    out.push(...next);
    run = next;
  }
  return out;
}
