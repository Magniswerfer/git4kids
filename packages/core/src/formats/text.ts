// Code and other text: every line is a thing with its own identity.
import { text, textOrNull, utf8 } from "../bytes.ts";
import { lineUp, lineUpSimilar } from "../lineup.ts";
import { apart, elsewhere } from "../state.ts";
import type { Thing } from "../types.ts";
import { alike } from "../weave.ts";
import type { Format, ReadTo, Shown } from "./format.ts";
import { addMark, extOf } from "./format.ts";

const MAX_BYTES = 1_000_000;
const MAX_LINES = 20_000;

interface Line {
  i: string;
  t: string;
  /** What it said before somebody cleared it, most likely to type something else. */
  was?: string;
}

function split(s: string): { eol: string; end: boolean; lines: Line[] } {
  const crlf = s.includes("\n") && !/(^|[^\r])\n/.test(s);
  const eol = crlf ? "\r\n" : "\n";
  const parts = s.split(eol);
  const end = parts[parts.length - 1] === "";
  if (end) parts.pop();
  return { eol, end, lines: parts.map((p) => { const i = /^[ \t]*/.exec(p)![0]; return { i, t: p.slice(i.length) }; }) };
}

export const textFormat: Format = {
  kind: "text",

  read(name, bytes, to) {
    if (bytes.length > MAX_BYTES) return null;
    const s = textOrNull(bytes);
    if (s === null) return null;
    const { eol, end, lines } = split(s);
    if (lines.length > MAX_LINES || lines.some((l) => l.t.length > 20_000)) return null;
    const file: Thing = { id: to.was?.id ?? `f:${to.mint()}`, kind: "text", props: { name, "~eol": eol, "~end": end }, kids: {} };
    to.out.set(file.id, file);
    const old = (to.was?.kids.lines ?? []).map((id) => to.before.get(id)!);
    const ids = matchLines(old.map((l) => ({ i: String(l.props.i), t: String(l.props.t), ...(l.props["~was"] ? { was: String(l.props["~was"]) } : {}) })), lines);
    if (lines.length) {
      file.kids.lines = lines.map((l, n) => {
        const before = ids[n] >= 0 ? old[ids[n]] : undefined, id = before?.id ?? to.mint();
        const was = before && !l.t ? String(before.props.t) || before.props["~was"] : null;
        to.out.set(id, { id, kind: "line", props: { i: l.i, t: l.t, ...(was ? { "~was": was } : {}) }, kids: {} });
        return id;
      });
    }
    return file;
  },

  write(file, things) {
    const eol = String(file.props["~eol"] ?? "\n");
    const lines = (file.kids.lines ?? []).map((id) => sayLine(things.get(id)!));
    return utf8(lines.join(eol) + (file.props["~end"] && lines.length ? eol : ""));
  },

  tidy(file, shown) {
    hideTwins(file, shown);
    settleTwice(file, shown);
  },

  marks(bytes) {
    const m = new Map<string, number>();
    for (const l of text(bytes).split("\n")) if (l.trim()) addMark(m, l.trimEnd());
    return m;
  },
};

/** For each new line, which old line is it? -1 when it is brand new. */
export function matchLines(old: Line[], now: Line[]): number[] {
  const to = new Array<number>(now.length).fill(-1);
  const used = new Set<number>();
  const pair = (a: number, b: number) => { to[b] = a; used.add(a); };
  for (const [a, b] of lineUp(old, now, (x, y) => x.t === y.t && x.i === y.i)) pair(a, b);

  // Inside each gap: same words but moved sideways, then lines that were edited.
  const gaps = (fn: (as: number[], bs: number[]) => void) => {
    let as: number[] = [], bs: number[] = [], a = 0;
    const flush = () => { if (as.length && bs.length) fn(as, bs); as = []; bs = []; };
    for (let b = 0; b <= now.length; b++) {
      if (b < now.length && to[b] < 0) { bs.push(b); continue; }
      const stop = b < now.length ? to[b] : old.length;
      for (; a < stop; a++) if (!used.has(a)) as.push(a);
      flush();
      a = stop + 1;
    }
  };
  gaps((as, bs) => { for (const [x, y] of lineUp(as, bs, (p, q) => old[p].t === now[q].t)) pair(as[x], bs[y]); });
  gaps((as, bs) => {
    // One line gone and one new right there: that is the same line, typed again.
    // An empty line is anybody's, unless it was cleared to make room for the new words.
    const was = as.filter((a) => old[a].t || old[a].was), is = bs.filter((b) => now[b].t);
    if (was.length === 1 && is.length === 1) { pair(was[0], is[0]); return; }
    if (as.length === 1 && bs.length === 1 && was.length) { pair(as[0], bs[0]); return; }
    for (const [x, y] of lineUpSimilar(as, bs, (p, q) => (old[p].t.trim() && now[q].t.trim() ? alike(old[p].t, now[q].t) : 0), 0.55)) pair(as[x], bs[y]);
  });

  // Whole passages carried somewhere else in the file.
  const lost = new Map<string, number[]>();
  old.forEach((l, a) => { if (!used.has(a) && l.t.trim()) lost.set(l.t, [...(lost.get(l.t) ?? []), a]); });
  if (lost.size) {
    for (let b = 0; b < now.length; b++) {
      if (to[b] >= 0) continue;
      for (const a0 of lost.get(now[b].t) ?? []) {
        let n = 0, weight = 0;
        while (b + n < now.length && a0 + n < old.length && to[b + n] < 0 && !used.has(a0 + n) && old[a0 + n].t === now[b + n].t) weight += old[a0 + n++].t.length;
        if (n < 2 || weight < 16) continue;
        for (let k = 0; k < n; k++) pair(a0 + k, b + k);
        break;
      }
    }
  }
  return to;
}

const sayLine = (t: Thing) => `${t.props.i}${t.props.t}`;

/** Both added exactly the same lines in the same place: one copy is enough. */
function hideTwins(file: Thing, shown: Shown): void {
  const ids = file.kids.lines;
  if (!ids) return;
  const by = (id: string) => shown.state.nodes.get(id)!.addedBy;
  const out: string[] = [];
  let run: string[] = [];
  for (let k = 0; k < ids.length;) {
    let e = k + 1;
    while (e < ids.length && by(ids[e]).stream === by(ids[k]).stream && by(ids[e]).who === by(ids[k]).who) e++;
    const next = ids.slice(k, e);
    if (run.length && next.length <= run.length) {
      const tail = run.slice(run.length - next.length);
      if (tail.every((id, i) => shown.state.unmet(by(id), by(next[i])) && sayLine(shown.things.get(id)!) === sayLine(shown.things.get(next[i])!)) && next.some((id) => shown.things.get(id)!.props.t)) {
        k = e;
        continue;
      }
    }
    out.push(...next);
    run = next;
    k = e;
  }
  // The same import written in two different places.
  const seen = new Map<string, string>();
  file.kids.lines = out.filter((id) => {
    const l = sayLine(shown.things.get(id)!);
    if (!/^(import|from|#include|using|require)\b/.test(l)) return true;
    const first = seen.get(l);
    if (first && shown.state.unmet(by(first), by(id))) return false;
    if (!first) seen.set(l, id);
    return true;
  });
}

const MAKES: Record<string, RegExp> = {
  py: /^(?:async\s+)?(?:def|class)\s+([\p{L}_][\p{L}\p{N}_]*)|^([\p{L}_][\p{L}\p{N}_]*)\s*=(?!=)/u,
  js: /^(?:export\s+)?(?:async\s+)?(?:function\*?|class|let|const|var)\s+([\p{L}_$][\p{L}\p{N}_$]*)/u,
};
MAKES.ts = MAKES.mjs = MAKES.jsx = MAKES.tsx = MAKES.js;
export const isCode = (name: string): boolean => /^(py|js|mjs|jsx|ts|tsx|html?|css|java|cs|cpp|c|h|ino|lua|rb|go|rs|swift|kt|php)$/.test(extOf(name));

/** Both made a `jump` at the same time, and they are different: a project can only have one. */
function settleTwice(file: Thing, shown: Shown): void {
  const makes = MAKES[extOf(String(file.props.name))];
  const ids = file.kids.lines;
  if (!makes || !ids) return;
  const lines = ids.map((id) => shown.things.get(id)!);
  const by = (id: string) => shown.state.nodes.get(id)!.addedBy;
  const found = new Map<string, number>();
  const hide = new Set<string>();
  for (let k = 0; k < lines.length; k++) {
    const m = makes.exec(String(lines[k].props.t));
    if (!m) continue;
    const key = `${lines[k].props.i}|${m[1] ?? m[2]}`;
    const first = found.get(key);
    if (first === undefined) { found.set(key, k); continue; }
    if (!apart(by(ids[first]), by(ids[k])) || shown.state.meant(ids[first], ids[k])) { found.set(key, k); continue; }
    const a = wholeOf(lines, first), b = wholeOf(lines, k);
    if (a[1] > b[0]) continue;
    // In Python, `x = 1` further down is ordinary code. Only side by side is it a clash.
    if (m[2] && (b[0] - a[1] > 1 || [first, k].some((x) => (String(lines[x].props.t).match(new RegExp(`(?<![\\p{L}\\p{N}_])${m[2]}(?![\\p{L}\\p{N}_])`, "gu")) ?? []).length > 1))) continue;
    const idsA = ids.slice(...a), idsB = ids.slice(...b);
    if (idsA.map((i) => shown.things.get(i)!.props.t).join("\n").trim() === idsB.map((i) => shown.things.get(i)!.props.t).join("\n").trim()) {
      if (shown.state.unmet(by(ids[first]), by(ids[k]))) idsB.forEach((i) => hide.add(i));
      continue;
    }
    // The newest is used, the other one waits.
    const [ca, cb] = [by(ids[first]), by(ids[k])], now = shown.state.order.later(ca, cb) < 0 ? 1 : 0;
    (now ? idsA : idsB).forEach((i) => { hide.add(i); shown.waiting.add(i); });
    shown.clashes.push([ids[first], ids[k]]);
    if (now) found.set(key, k);
    if (!elsewhere(ca, cb)) continue;
    shown.choices.push({
      id: `twice:${ids[first]}:${ids[k]}`, kind: "twice", thing: ids[first], key: m[1] ?? m[2], before: null,
      options: [
        { value: idsA.map((i) => sayLine(shown.things.get(i)!)).join("\n"), who: ca.who, change: ca.id, when: ca.when },
        { value: idsB.map((i) => sayLine(shown.things.get(i)!)).join("\n"), who: cb.who, change: cb.id, when: cb.when },
      ],
      now,
      picks: [[{ o: "del", ids: idsB }], [{ o: "del", ids: idsA }]],
    });
  }
  if (hide.size) file.kids.lines = ids.filter((id) => !hide.has(id));
}

/** The lines that make up the function (or class, or setting) starting at line k. */
function wholeOf(lines: Thing[], k: number): [number, number] {
  const first = lines[k];
  const width = String(first.props.i).length;
  let depth = 0, e = k;
  const count = (t: string) => { for (const ch of t.replace(/(["'`])(?:\\.|(?!\1).)*\1|\/\/.*|#.*/g, "")) { if ("([{".includes(ch)) depth++; else if (")]}".includes(ch)) depth--; } };
  count(String(first.props.t));
  e++;
  const indented = /:\s*(#.*)?$/.test(String(first.props.t));
  if (depth > 0) while (e < lines.length && depth > 0) count(String(lines[e++].props.t));
  else if (indented) {
    while (e < lines.length && (!String(lines[e].props.t).trim() || String(lines[e].props.i).length > width)) e++;
    while (e > k + 1 && !String(lines[e - 1].props.t).trim()) e--;
  }
  return [k, e];
}

/** `score` is gone and every place that had it now says `points`: that is a new name, not new code. */
export function findRename(before: Thing[], after: Thing[]): { from: string; to: string } | null {
  const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
  const old = new Map(before.map((l) => [l.id, String(l.props.t)]));
  let from = "", to = "";
  for (const l of after) {
    const a = old.get(l.id), b = String(l.props.t);
    if (a === undefined || a === b) continue;
    const wa = a.match(NAME) ?? [], wb = b.match(NAME) ?? [];
    if (wa.length !== wb.length || a.replace(NAME, "\0") !== b.replace(NAME, "\0")) continue;
    for (let k = 0; k < wa.length; k++) {
      if (wa[k] === wb[k]) continue;
      if (from && (from !== wa[k] || to !== wb[k])) return null;
      from = wa[k];
      to = wb[k];
    }
  }
  if (!from || !to) return null;
  const has = (ls: Thing[], w: string) => ls.some((l) => (String(l.props.t).match(NAME) as string[] | null)?.includes(w));
  return has(after, from) ? null : { from, to };
}

export type { ReadTo };
