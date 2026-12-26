// Lining two lists up: which items are the same thing in both?

/** Longest common subsequence (Myers), as [indexInA, indexInB] pairs. */
export function lineUp<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean = (x, y) => x === y): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && same(a[start], b[start])) start++;
  let ea = a.length, eb = b.length;
  while (ea > start && eb > start && same(a[ea - 1], b[eb - 1])) { ea--; eb--; }
  const pairs: [number, number][] = [];
  for (let i = 0; i < start; i++) pairs.push([i, i]);
  middle(a, b, start, ea, start, eb, same, pairs);
  for (let i = 0; ea + i < a.length; i++) pairs.push([ea + i, eb + i]);
  return pairs;
}

const LIMIT = 1500;

function middle<T>(a: readonly T[], b: readonly T[], a0: number, a1: number, b0: number, b1: number, same: (x: T, y: T) => boolean, out: [number, number][]): void {
  const n = a1 - a0, m = b1 - b0;
  if (!n || !m) return;
  const max = Math.min(n + m, LIMIT);
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && same(a[a0 + x], b[b0 + y])) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break outer; }
    }
  }
  if (found < 0) return rough(a, b, a0, a1, b0, b1, same, out);
  const back: [number, number][] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const pv = trace[d];
    const k = x - y;
    const pk = k === -d || (k !== d && pv[off + k - 1] < pv[off + k + 1]) ? k + 1 : k - 1;
    const px = pv[off + pk], py = px - pk;
    while (x > px && y > py) { x--; y--; back.push([a0 + x, b0 + y]); }
    x = px; y = py;
  }
  while (x > 0 && y > 0) { x--; y--; back.push([a0 + x, b0 + y]); }
  for (let i = back.length - 1; i >= 0; i--) out.push(back[i]);
}

/** For lists that share almost nothing: pair up items that occur once in each, in order. */
function rough<T>(a: readonly T[], b: readonly T[], a0: number, a1: number, b0: number, b1: number, same: (x: T, y: T) => boolean, out: [number, number][]): void {
  let j = b0;
  for (let i = a0; i < a1; i++) {
    const stop = Math.min(b1, j + 400);
    for (let k = j; k < stop; k++) if (same(a[i], b[k])) { out.push([i, k]); j = k + 1; break; }
  }
}

/**
 * Best order-preserving pairing when items are only *similar*.
 * `score` returns 0..1; pairs below `atLeast` are never made.
 */
export function lineUpSimilar<T>(a: readonly T[], b: readonly T[], score: (x: T, y: T) => number, atLeast: number): [number, number][] {
  const n = a.length, m = b.length;
  if (!n || !m) return [];
  if (n * m > 250_000) return [];
  const best = new Float64Array((n + 1) * (m + 1));
  const pick = new Uint8Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = score(a[i], b[j]);
      const pair = s >= atLeast ? s + best[(i + 1) * w + j + 1] : -1;
      const skipA = best[(i + 1) * w + j], skipB = best[i * w + j + 1];
      if (pair >= skipA && pair >= skipB) { best[i * w + j] = pair; pick[i * w + j] = 1; }
      else if (skipA >= skipB) { best[i * w + j] = skipA; pick[i * w + j] = 2; }
      else { best[i * w + j] = skipB; pick[i * w + j] = 3; }
    }
  }
  const out: [number, number][] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    const p = pick[i * w + j];
    if (p === 1) out.push([i++, j++]);
    else if (p === 2) i++;
    else j++;
  }
  return out;
}
