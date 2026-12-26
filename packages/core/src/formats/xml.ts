// Just enough XML for block programs: elements, attributes and text.
export interface El { tag: string; attrs: Record<string, string>; kids: El[]; text: string }

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: "\u00a0" };
const plain = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== "#") return NAMED[e] ?? all;
  const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
const safe = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const safeAttr = (s: string): string => safe(s).replace(/"/g, "&quot;").replace(/\n/g, "&#10;");

/** Returns null for anything that is not well-formed. */
export function parseXml(src: string): El | null {
  const top: El = { tag: "", attrs: {}, kids: [], text: "" };
  const stack = [top];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>[]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/gi;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index !== last) return null;
    last = re.lastIndex;
    const here = stack[stack.length - 1];
    if (m[1] !== undefined) here.text += m[1];
    else if (m[2]) {
      if (stack.length < 2 || here.tag !== m[2]) return null;
      stack.pop();
    } else if (m[3]) {
      if (stack.length > 2000) return null;
      const el: El = { tag: m[3], attrs: {}, kids: [], text: "" };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[a[1]] = plain(a[2] ?? a[3]);
      here.kids.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6] !== undefined) here.text += plain(m[6]);
  }
  return last === src.length && stack.length === 1 && top.kids.length === 1 ? top.kids[0] : null;
}

export function writeXml(el: El): string {
  const attrs = Object.entries(el.attrs).map(([k, v]) => ` ${k}="${safeAttr(v)}"`).join("");
  const inner = el.kids.length ? el.kids.map(writeXml).join("") : safe(el.text);
  return inner ? `<${el.tag}${attrs}>${inner}</${el.tag}>` : `<${el.tag}${attrs}></${el.tag}>`;
}
export const el = (tag: string, attrs: Record<string, string> = {}, kids: El[] = [], text = ""): El => ({ tag, attrs, kids, text });
