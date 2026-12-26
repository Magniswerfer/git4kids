// Before and after, side by side: which scripts, lines and pictures are different, and how.
import { toScratchblocks } from "parse-sb3-blocks";
import type { Shown, Things } from "./formats/format.ts";
import { toProjectJson } from "./formats/scratch.ts";
import { formatOf } from "./formats/index.ts";
import { text } from "./bytes.ts";
import { lineUp } from "./lineup.ts";
import type { Thing } from "./types.ts";
import { ROOT } from "./types.ts";

type J = Record<string, any>;
export type Mark = " " | "+" | "-";
export interface Row { m: Mark; t: string; n?: number }

export type Part =
  | { k: "script"; in: string; id: string; is: "new" | "gone" | "changed"; before: string; after: string; both: string }
  | { k: "picture"; in: string; name: string; is: "new" | "gone" | "changed"; before?: Media; after?: Media }
  | { k: "sound"; in: string; name: string; is: "new" | "gone" | "changed"; before?: Media; after?: Media }
  | { k: "sprite"; name: string; is: "new" | "gone" }
  | { k: "code"; in: string; is: "new" | "gone" | "changed"; rows: Row[] }
  | { k: "blockly"; in: string; before: string; after: string }
  | { k: "file"; in: string; is: "new" | "gone" | "changed" };
export interface Media { blob: string; type: string }

const TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", wav: "audio/wav", mp3: "audio/mpeg" };
const filesOf = (things: Things) => new Map((things.get(ROOT)?.kids.files ?? []).map((id) => [id, things.get(id)!]));
const media = (t: Thing | undefined): Media | undefined => {
  const pic = t?.props.pic as J | undefined;
  return pic?.blob ? { blob: pic.blob, type: TYPES[pic.dataFormat] ?? "application/octet-stream" } : undefined;
};

/** Every script in a Scratch file as text that can be drawn as real blocks. */
export function scriptsAsText(file: Thing, things: Things, locale: string): Map<string, { in: string; text: string }> {
  const out = new Map<string, { in: string; text: string }>();
  const { json } = toProjectJson(file, things);
  (file.kids.targets ?? []).forEach((tid, i) => {
    const target = things.get(tid)!;
    for (const s of target.kids.scripts ?? []) {
      const first = things.get(s)?.kids.do?.[0];
      if (first) out.set(s, { in: String(target.props.name), text: blocksAsText(first.slice(first.indexOf("/") + 1), json.targets[i].blocks, locale) });
    }
  });
  return out;
}

export function blocksAsText(id: string, blocks: J, locale: string): string {
  try {
    return toScratchblocks(id, blocks, locale, { tabs: "  ", variableStyle: "as-needed" }).split("\n").map((l: string) => l.trimEnd()).join("\n");
  } catch {
    // An extension we have no words for: say what it is called rather than nothing.
    const out: string[] = [];
    for (let b: string | null = id; b && blocks[b]; b = Array.isArray(blocks[b]) ? null : blocks[b].next) out.push(`${String(blocks[b].opcode ?? "…").replace(/_/g, " ")} :: grey`);
    return out.join("\n");
  }
}

/** One text with + and - in front of the lines that are different. */
export function bothWays(before: string, after: string): string {
  const a = before ? before.split("\n") : [], b = after ? after.split("\n") : [];
  const out: string[] = [];
  const say = (m: Mark, l: string) => out.push(m === " " || /^\s*(end|slut|else|ellers)\s*$/.test(l) ? l : l.replace(/^\s*/, (s) => `${s}${m} `));
  let i = 0, j = 0;
  for (const [x, y] of [...lineUp(a, b), [a.length, b.length] as [number, number]]) {
    for (; i < x; i++) if (!/^\s*(end|slut|else|ellers)\s*$/.test(a[i])) say("-", a[i]);
    for (; j < y; j++) say("+", b[j]);
    if (i < a.length) out.push(b[y]);
    i++; j++;
  }
  return out.join("\n");
}

export function compare(from: Shown, to: Shown, locale = "en"): Part[] {
  const parts: Part[] = [];
  const a = filesOf(from.things), b = filesOf(to.things);
  const write = (f: Thing | undefined, things: Things) => (f ? text(formatOf(f.kind).write(f, things, () => new Uint8Array())) : "");
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id), y = b.get(id);
    const name = String((y ?? x)!.props.name), kind = (y ?? x)!.kind;
    const is = !x ? "new" : !y ? "gone" : "changed";
    if (kind === "scratch") parts.push(...compareScratch(x, y, from.things, to.things, locale));
    else if (kind === "text") {
      const rows = rowsOf(x, y, from.things, to.things);
      if (rows.some((r) => r.m !== " ")) parts.push({ k: "code", in: name, is, rows });
    } else if (kind.startsWith("blockly")) {
      const p = write(x, from.things), q = write(y, to.things);
      if (p !== q) parts.push({ k: "blockly", in: name, before: p, after: q });
    } else if (JSON.stringify(x?.props) !== JSON.stringify(y?.props)) parts.push({ k: "file", in: name, is });
  }
  return parts;
}

function compareScratch(x: Thing | undefined, y: Thing | undefined, was: Things, now: Things, locale: string): Part[] {
  const parts: Part[] = [];
  const s1 = x ? scriptsAsText(x, was, locale) : new Map<string, { in: string; text: string }>();
  const s2 = y ? scriptsAsText(y, now, locale) : new Map<string, { in: string; text: string }>();
  const targets = new Set([...(x?.kids.targets ?? []), ...(y?.kids.targets ?? [])]);
  for (const id of targets) {
    const p = x?.kids.targets?.includes(id) ? was.get(id) : undefined, q = y?.kids.targets?.includes(id) ? now.get(id) : undefined;
    const name = String((q ?? p)!.props.name);
    if ((q ?? p)!.kind === "sprite" && !(p && q)) parts.push({ k: "sprite", name, is: q ? "new" : "gone" });
    for (const s of new Set([...(p?.kids.scripts ?? []), ...(q?.kids.scripts ?? [])])) {
      const before = s1.get(s)?.text ?? "", after = s2.get(s)?.text ?? "";
      if (before !== after) parts.push({ k: "script", in: name, id: s, is: !before ? "new" : !after ? "gone" : "changed", before, after, both: before && after ? bothWays(before, after) : before || after });
    }
    for (const [slot, k] of [["costumes", "picture"], ["sounds", "sound"]] as const) {
      const l1 = p?.kids[slot] ?? [], l2 = q?.kids[slot] ?? [];
      for (const c of new Set([...l1, ...l2])) {
        const m1 = l1.includes(c) ? media(was.get(c)) : undefined, m2 = l2.includes(c) ? media(now.get(c)) : undefined;
        if (m1?.blob === m2?.blob) continue;
        parts.push({ k, in: name, name: String((now.get(c) ?? was.get(c))!.props.name), is: !m1 ? "new" : !m2 ? "gone" : "changed", ...(m1 ? { before: m1 } : {}), ...(m2 ? { after: m2 } : {}) });
      }
    }
  }
  return parts;
}

/** Lines keep their identity, so a line that was edited is shown as itself, before and after. */
function rowsOf(x: Thing | undefined, y: Thing | undefined, was: Things, now: Things): Row[] {
  const say = (t: Thing) => `${t.props.i}${t.props.t}`;
  const a = (x?.kids.lines ?? []).map((id) => say(was.get(id)!)), b = (y?.kids.lines ?? []).map((id) => say(now.get(id)!));
  const out: Row[] = [];
  let i = 0, j = 0;
  for (const [p, q] of [...lineUp(a, b), [a.length, b.length] as [number, number]]) {
    for (; i < p; i++) out.push({ m: "-", t: a[i] });
    for (; j < q; j++) out.push({ m: "+", t: b[j], n: j + 1 });
    if (i < a.length) out.push({ m: " ", t: b[q], n: q + 1 });
    i++; j++;
  }
  return out;
}
