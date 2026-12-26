// Weaving two edits of the same piece of text together, word by word.
import { lineUp } from "./lineup.ts";

const WORDS = /[\p{L}_$][\p{L}\p{N}_$]*|\p{N}+(?:\.\p{N}+)?|\s+|[^\s\p{L}\p{N}_$]/gu;
export const words = (s: string): string[] => s.match(WORDS) ?? [];

const equal = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Three lists in, one list out: everything `a` changed and everything `b` changed.
 * Returns null when both changed the very same spot to different things.
 */
export function weaveLists<T>(base: readonly T[], a: readonly T[], b: readonly T[], clash?: (base: T[], a: T[], b: T[], left: T[]) => T[] | null): T[] | null {
  const ma = new Map(lineUp(base, a)), mb = new Map(lineUp(base, b));
  const out: T[] = [];
  let i = 0, ja = 0, jb = 0;
  for (let k = 0; k <= base.length; k++) {
    const end = k === base.length;
    if (!end && (!ma.has(k) || !mb.has(k))) continue;
    const ea = end ? a.length : ma.get(k)!, eb = end ? b.length : mb.get(k)!;
    const piece = weavePiece(base.slice(i, k), a.slice(ja, ea), b.slice(jb, eb), clash, out);
    if (!piece) return null;
    out.push(...piece);
    if (!end) out.push(base[k]);
    i = k + 1;
    ja = ea + 1;
    jb = eb + 1;
  }
  return out;
}

function weavePiece<T>(o: T[], a: T[], b: T[], clash: ((base: T[], a: T[], b: T[], left: T[]) => T[] | null) | undefined, left: T[]): T[] | null {
  if (equal(a, b) || equal(o, b)) return a;
  if (equal(o, a)) return b;
  const ra = changedRange(o, a), rb = changedRange(o, b);
  const samePoint = ra.from === ra.to && rb.from === rb.to && ra.from === rb.from;
  if (!samePoint && ra.to <= rb.from) return [...o.slice(0, ra.from), ...ra.now, ...o.slice(ra.to, rb.from), ...rb.now, ...o.slice(rb.to)];
  if (!samePoint && rb.to <= ra.from) return [...o.slice(0, rb.from), ...rb.now, ...o.slice(rb.to, ra.from), ...ra.now, ...o.slice(ra.to)];
  return clash ? clash(o, a, b, left) : null;
}

function changedRange<T>(o: T[], x: T[]): { from: number; to: number; now: T[] } {
  let s = 0;
  while (s < o.length && s < x.length && o[s] === x[s]) s++;
  let e = 0;
  while (e < o.length - s && e < x.length - s && o[o.length - 1 - e] === x[x.length - 1 - e]) e++;
  return { from: s, to: o.length - e, now: x.slice(s, x.length - e) };
}

/** Two edits of one line. Both adding to the same (list, of, things) is fine: keep both. */
export function weaveLine(base: string, a: string, b: string): string | null {
  if (a === b || b === base) return a;
  if (a === base) return b;
  // One enormous line is data, not something a person typed: never guess inside it.
  if (Math.max(base.length, a.length, b.length) > 400) return null;
  // Both moved brackets around: every word would be kept, but it could come to mean something else.
  if (movesBrackets(base, a) && movesBrackets(base, b)) return null;
  const out = weaveLists(words(base), words(a), words(b), (o, x, y, left) => {
    if (o.length) return null;
    const depth = left.reduce((d, w) => d + ("([{".includes(w) ? 1 : ")]}".includes(w) ? -1 : 0), 0);
    const listy = (p: string[]) => {
      const t = p.join("").trim();
      return t.startsWith(",") !== t.endsWith(",");
    };
    if (depth > 0 && listy(x) && listy(y) && x.join("").trim().startsWith(",") === y.join("").trim().startsWith(",")) return [...x, ...y];
    return null;
  });
  return out ? out.join("") : null;
}

/** Did this edit add or remove a lone bracket somewhere, rather than whole (pairs)? */
function movesBrackets(from: string, to: string): boolean {
  const a = words(from), b = words(to);
  const pairs = [...lineUp(a, b), [a.length, b.length]];
  let i = 0, j = 0;
  const lone = (list: string[]) => {
    let open = 0;
    for (const w of list) {
      if ("([{".includes(w)) open++;
      else if (")]}".includes(w) && --open < 0) return true;
    }
    return open !== 0;
  };
  for (const [x, y] of pairs) {
    if (lone(a.slice(i, x)) || lone(b.slice(j, y))) return true;
    i = x + 1;
    j = y + 1;
  }
  return false;
}

/** How alike two lines are, 0..1, with most of the weight on names and numbers. */
export function alike(a: string, b: string): number {
  if (a === b) return 1;
  const wa = words(a).filter((w) => w.trim()), wb = words(b).filter((w) => w.trim());
  if (!wa.length || !wb.length) return 0;
  const weigh = (w: string) => (/[\p{L}\p{N}]/u.test(w) ? 3 : 1);
  const total = [...wa, ...wb].reduce((n, w) => n + weigh(w), 0);
  let shared = 0;
  for (const [i] of lineUp(wa, wb)) shared += 2 * weigh(wa[i]);
  return shared / total;
}
