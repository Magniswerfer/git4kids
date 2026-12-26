// Block programs made with Blockly: MakeCode for micro:bit, App Inventor, and many more.
// They come as JSON or as XML; inside, both are the same stacks of blocks.
import { hashOf, textOrNull, utf8 } from "../bytes.ts";
import { diffThings } from "../difftree.ts";
import type { Json, Thing } from "../types.ts";
import { ROOT } from "../types.ts";
import { at, everyId, hideTwinRuns, hideTwinScripts, kids, madeApart, settleSlot, spreadOut } from "./blocks.ts";
import type { Format, ReadTo, Shown, Things } from "./format.ts";
import { addMark } from "./format.ts";
import type { El } from "./xml.ts";
import { el, parseXml, writeXml } from "./xml.ts";

/** One block as both file kinds agree on it. */
interface B {
  id: string;
  props: Record<string, Json>;
  x?: number;
  y?: number;
  values: Record<string, B>;
  stacks: Record<string, B[]>;
}
interface Doc {
  props: Record<string, Json>;
  vars: { id: string; name: string; type: string }[];
  tops: { x: number; y: number; stack: B[] }[];
}

const STACK_NAMES = /^(DO|ELSE|STACK|HANDLER|SUBSTACK|BODY|LOOP|SETUP|THEN|STATEMENTS?)\d*$/i;
const tail = (id: string): string => id.slice(id.indexOf("/") + 1);

function toThings(name: string, kind: string, doc: Doc, to: ReadTo): Thing | null {
  const file: Thing = { id: to.was?.id ?? `f:${to.mint()}`, kind, props: { name, ...doc.props }, kids: {} };
  const put = (id: string, k: string, props: Record<string, Json>, ks: Record<string, string[]> = {}): string => { to.out.set(id, { id, kind: k, props, kids: ks }); return id; };
  to.out.set(file.id, file);
  const known = new Set(doc.vars.map((v) => v.id));
  const seen = new Set<string>();
  let twice = false;
  const block = (b: B): string => {
    const id = `${file.id}/${b.id}`;
    if (seen.has(id)) twice = true;
    seen.add(id);
    const ks: Record<string, string[]> = {};
    for (const n in b.values) ks[`in:${n}`] = [block(b.values[n])];
    for (const n in b.stacks) ks[`do:${n}`] = b.stacks[n].map(block);
    const props = { ...b.props };
    for (const k in props) {
      const v = props[k];
      if (k.startsWith("f:") && v && typeof v === "object" && !Array.isArray(v) && typeof v.var === "string" && known.has(v.var)) props[k] = { ref: `${file.id}/v:${v.var}` };
    }
    return put(id, "block", props, ks);
  };
  if (doc.vars.length) file.kids.vars = order(kids(to.was, "vars"), doc.vars.map((v) => put(`${file.id}/v:${v.id}`, "var", { name: v.name, ...(v.type ? { type: v.type } : {}) })));
  const home = new Map<string, string>();
  for (const s of kids(to.was, "scripts")) for (const b of kids(to.before.get(s), "do")) home.set(b, s);
  const taken = new Set<string>();
  const scripts = doc.tops.map((t) => {
    const list = t.stack.map(block);
    let id = list.map((b) => home.get(b)).find((s) => s && !taken.has(s)) ?? `${file.id}/s:${t.stack[0].id}`;
    if (taken.has(id)) id += `:${to.mint()}`;
    taken.add(id);
    return put(id, "script", { "~x": t.x, "~y": t.y }, { do: list });
  });
  if (scripts.length) file.kids.scripts = order(kids(to.was, "scripts"), scripts);
  return twice ? null : file;
}

const order = (old: string[], now: string[]): string[] => {
  const has = new Set(now), had = new Set(old);
  return [...old.filter((x) => has.has(x)), ...now.filter((x) => !had.has(x))];
};

function fromThings(file: Thing, things: Things): Doc {
  const block = (id: string): B => {
    const t = at(things, id);
    const b: B = { id: tail(id), props: {}, values: {}, stacks: {} };
    for (const k in t.props) {
      let v = t.props[k];
      if (v === null) continue;
      if (v && typeof v === "object" && !Array.isArray(v) && typeof v.ref === "string") v = { var: tail(v.ref).slice(2) };
      b.props[k] = v;
    }
    for (const s in t.kids) {
      if (s.startsWith("in:") && t.kids[s].length) b.values[s.slice(3)] = block(t.kids[s][0]);
      if (s.startsWith("do:") && t.kids[s].length) b.stacks[s.slice(3)] = t.kids[s].map(block);
    }
    return b;
  };
  return {
    props: file.props,
    vars: kids(file, "vars").map((id) => { const v = at(things, id); return { id: tail(id).slice(2), name: String(v.props.name), type: String(v.props.type ?? "") }; }),
    tops: kids(file, "scripts").map((s) => at(things, s)).filter((s) => kids(s, "do").length).map((s) => ({ x: Number(s.props["~x"] ?? 0), y: Number(s.props["~y"] ?? 0), stack: kids(s, "do").map(block) })),
  };
}

function tidyBlockly(file: Thing, shown: Shown): void {
  const { things, state } = shown;
  const alias = new Map<string, string>();
  const first = new Map<string, string>();
  if (file.kids.vars) file.kids.vars = file.kids.vars.filter((id) => {
    const key = `${at(things, id).props.name}|${at(things, id).props.type ?? ""}`;
    const twin = first.get(key);
    if (twin && madeApart(shown, twin, id)) { alias.set(id, twin); return false; }
    if (!twin) first.set(key, id);
    return true;
  });
  const all = kids(file, "scripts").flatMap((s) => everyId(things, s));
  for (const id of all) {
    const t = at(things, id);
    for (const k in t.props) {
      const ref = (t.props[k] as Record<string, Json> | null)?.ref;
      if (typeof ref !== "string") continue;
      if (alias.has(ref)) t.props[k] = { ref: alias.get(ref)! };
      else if (!things.has(ref) && state.nodes.has(ref)) {
        const n = state.nodes.get(ref)!;
        things.set(ref, { id: ref, kind: "var", props: Object.fromEntries([...n.now].map(([p, e]) => [p, e[e.length - 1].val])), kids: {} });
        file.kids.vars = [...kids(file, "vars"), ref];
      }
    }
  }
  if (!file.kids.scripts) return;
  file.kids.scripts = hideTwinScripts(shown, file.kids.scripts.filter((s) => kids(things.get(s), "do").length));
  for (const s of file.kids.scripts) for (const id of everyId(things, s)) {
    const b = at(things, id);
    for (const k of Object.keys(b.kids)) {
      if (k.startsWith("in:")) settleSlot(shown, b, k);
      else if (k.startsWith("do")) b.kids[k] = hideTwinRuns(shown, b.kids[k]);
    }
  }
  spreadOut(shown, file.kids.scripts);
}

function makeFormat(kind: string, parse: (bytes: Uint8Array, was?: Set<string>) => Doc | null, print: (doc: Doc) => string): Format {
  const read: Format["read"] = (name, bytes, to) => {
    const stacksBefore = new Set<string>();
    if (to.was) for (const id of everyId(to.before, to.was.id)) for (const s in at(to.before, id).kids) if (s.startsWith("do:")) stacksBefore.add(`${tail(id)}|${s.slice(3)}`);
    let doc: Doc | null = null;
    try { doc = parse(bytes, stacksBefore); } catch { doc = null; }
    return doc && toThings(name, kind, doc, to);
  };
  const alone = (bytes: Uint8Array, was?: { t: Thing; out: Things }) => {
    const out: Things = new Map();
    let n = 0;
    const t = read("x", bytes, { was: was?.t, before: was?.out ?? new Map(), out, mint: () => `n${n++}${was ? "b" : "a"}`, keepBlob: hashOf });
    if (t) out.set(ROOT, { id: ROOT, kind: "project", props: {}, kids: { files: [t.id] } });
    return t && { t, out };
  };
  return {
    kind, read,
    write: (file, things) => utf8(print(fromThings(file, things))),
    tidy: tidyBlockly,
    equal(a, b) {
      const x = alone(a), y = x && alone(b, x);
      return !!x && !!y && !diffThings(x.out, y.out).length;
    },
    marks(bytes) {
      const m = new Map<string, number>();
      const x = alone(bytes);
      if (!x) return new Map([[hashOf(bytes), 1]]);
      const walk = (id: string, prev: string) => {
        const t = at(x.out, id);
        if (t.kind !== "script") addMark(m, hashOf(`${tail(id)}|${prev}|${JSON.stringify(t.props)}`).slice(0, 16));
        for (const s in t.kids) { let p = `${tail(id)}/${s}`; for (const k of t.kids[s]) { walk(k, s === "vars" || s === "scripts" ? "" : p); p = tail(k); } }
      };
      for (const s of ["vars", "scripts"]) for (const k of kids(x.t, s)) walk(k, "");
      return m;
    },
  };
}

// ------------------------------------------------------------------------ JSON

type J = Record<string, any>;

export const blocklyJson = makeFormat("blockly-json", (bytes, stacksBefore) => {
  const s = textOrNull(bytes);
  if (!s || !s.includes('"blocks"')) return null;
  const o = JSON.parse(s) as J;
  if (!o || typeof o !== "object" || !Array.isArray(o.blocks?.blocks)) return null;
  const { blocks, variables, ...more } = o;
  const { blocks: tops, ...blocksMore } = blocks;
  const read = (b: J): B => {
    if (typeof b?.type !== "string" || typeof b.id !== "string") throw new Error("not blocks");
    const out: B = { id: b.id, props: { op: b.type }, values: {}, stacks: {} };
    for (const k in b) if (!["type", "id", "x", "y", "fields", "inputs", "next"].includes(k)) out.props[`x:${k}`] = b[k];
    for (const f in b.fields ?? {}) { const v = b.fields[f]; out.props[`f:${f}`] = v && typeof v === "object" && typeof v.id === "string" ? { var: v.id } : v; }
    for (const n in b.inputs ?? {}) {
      const { block, shadow } = b.inputs[n];
      if (shadow) out.props[`n:${n}`] = shadow;
      if (!block) continue;
      if (block.next || STACK_NAMES.test(n) || stacksBefore?.has(`${b.id}|${n}`)) out.stacks[n] = chain(block);
      else out.values[n] = read(block);
    }
    return out;
  };
  const chain = (b: J): B[] => { const out: B[] = []; for (let x: J | undefined = b; x; x = x.next?.block) out.push(read(x)); return out; };
  return {
    props: { "~more": more, "~blocks": blocksMore, "~indent": /\n( +|\t)"/.exec(s)?.[1] ?? "", "~vars": variables !== undefined },
    vars: (variables ?? []).map((v: J) => ({ id: String(v.id), name: String(v.name), type: String(v.type ?? "") })),
    tops: tops.map((t: J) => ({ x: t.x ?? 0, y: t.y ?? 0, stack: chain(t) })),
  };
}, (doc) => {
  const block = (b: B): J => {
    const out: J = { type: b.props.op, id: b.id };
    const fields: J = {}, inputs: J = {};
    for (const k in b.props) {
      const v = b.props[k], name = k.slice(2);
      if (k.startsWith("x:")) out[name] = v;
      else if (k.startsWith("f:")) fields[name] = v && typeof v === "object" && "var" in v ? { id: v.var } : v;
      else if (k.startsWith("n:")) inputs[name] = { shadow: v };
    }
    for (const n in b.values) inputs[n] = { ...inputs[n], block: block(b.values[n]) };
    for (const n in b.stacks) inputs[n] = { ...inputs[n], block: chain(b.stacks[n]) };
    if (Object.keys(fields).length) out.fields = fields;
    if (Object.keys(inputs).length) out.inputs = inputs;
    return out;
  };
  const chain = (list: B[]): J => list.map(block).reduceRight((next, b) => (next ? { ...b, next: { block: next } } : b), null as any);
  const out: J = {
    blocks: { ...(doc.props["~blocks"] as J), blocks: doc.tops.map((t) => { const { type, id, ...rest } = chain(t.stack); return { type, id, x: t.x, y: t.y, ...rest }; }) },
    ...((doc.props["~more"] as J) ?? {}),
  };
  if (doc.vars.length || doc.props["~vars"]) out.variables = doc.vars.map((v) => ({ name: v.name, id: v.id, ...(v.type ? { type: v.type } : {}) }));
  return JSON.stringify(out, null, String(doc.props["~indent"] ?? ""));
});

// ------------------------------------------------------------------------- XML

export const blocklyXml = makeFormat("blockly-xml", (bytes) => {
  const s = textOrNull(bytes);
  if (!s || !/<xml[\s>]/i.test(s)) return null;
  const root = parseXml(s.trim());
  if (!root || root.tag.toLowerCase() !== "xml") return null;
  const vars: Doc["vars"] = [];
  const read = (b: El): B => {
    const id = b.attrs.id;
    if (!id || !b.attrs.type) throw new Error("not blocks");
    const out: B = { id, props: { op: b.attrs.type }, values: {}, stacks: {} };
    for (const a in b.attrs) if (!["id", "type", "x", "y"].includes(a)) out.props[`a:${a}`] = b.attrs[a];
    for (const k of b.kids) {
      const name = k.attrs.name ?? "";
      if (k.tag === "field") {
        const { name: _n, id: vid, ...rest } = k.attrs;
        out.props[`f:${name}`] = vid ? { var: vid } : Object.keys(rest).length ? { a: rest, t: k.text } : k.text;
      } else if (k.tag === "value" || k.tag === "statement") {
        const shadow = k.kids.find((x) => x.tag === "shadow"), block = k.kids.find((x) => x.tag === "block");
        if (shadow) out.props[`n:${name}`] = writeXml(shadow);
        if (block) { if (k.tag === "value") out.values[name] = read(block); else out.stacks[name] = chain(block); }
      } else if (k.tag !== "next") out.props[`x:${k.tag}`] = writeXml(k);
    }
    return out;
  };
  const chain = (b: El): B[] => {
    const out: B[] = [];
    for (let x: El | undefined = b; x; x = x.kids.find((k) => k.tag === "next")?.kids.find((k) => k.tag === "block")) out.push(read(x));
    return out;
  };
  const other: string[] = [];
  const tops: Doc["tops"] = [];
  for (const k of root.kids) {
    if (k.tag === "variables") for (const v of k.kids) vars.push({ id: v.attrs.id ?? v.text, name: v.text, type: v.attrs.type ?? "" });
    else if (k.tag === "block") tops.push({ x: Number(k.attrs.x ?? 0), y: Number(k.attrs.y ?? 0), stack: chain(k) });
    else other.push(writeXml(k));
  }
  return { props: { "~attrs": root.attrs, "~other": other, "~vars": root.kids.some((k) => k.tag === "variables"), "~tag": root.tag }, vars, tops };
}, (doc) => {
  const names = new Map(doc.vars.map((v) => [v.id, v]));
  const raw = (x: string): El => parseXml(x)!;
  const block = (b: B, next: El | null): El => {
    const e = el("block", { type: String(b.props.op), id: b.id });
    const inputs = new Map<string, El>();
    for (const k in b.props) if (k.startsWith("a:")) e.attrs[k.slice(2)] = String(b.props[k]);
    for (const k in b.props) if (k === "x:mutation") e.kids.push(raw(String(b.props[k])));
    for (const k in b.props) {
      const v = b.props[k] as any, name = k.slice(2);
      if (k.startsWith("f:")) {
        if (v && typeof v === "object" && "var" in v) { const d = names.get(v.var); e.kids.push(el("field", { name, id: v.var, ...(d?.type ? { variabletype: d.type } : {}) }, [], d?.name ?? v.var)); }
        else if (v && typeof v === "object") e.kids.push(el("field", { name, ...v.a }, [], v.t));
        else e.kids.push(el("field", { name }, [], String(v)));
      } else if (k.startsWith("n:")) inputs.set(name, el(name in b.stacks ? "statement" : "value", { name }, [raw(String(v))]));
      else if (k.startsWith("x:") && k !== "x:mutation") e.kids.push(raw(String(v)));
    }
    for (const n in b.values) { const i = inputs.get(n) ?? el("value", { name: n }); i.kids.push(block(b.values[n], null)); inputs.set(n, i); }
    for (const n in b.stacks) { const i = inputs.get(n) ?? el("statement", { name: n }); i.kids.push(chain(b.stacks[n])); inputs.set(n, i); }
    e.kids.push(...inputs.values());
    if (next) e.kids.push(el("next", {}, [next]));
    return e;
  };
  const chain = (list: B[]): El => list.reduceRight<El | null>((next, b) => block(b, next), null)!;
  const root = el(String(doc.props["~tag"] ?? "xml"), (doc.props["~attrs"] as Record<string, string>) ?? {});
  if (doc.vars.length || doc.props["~vars"]) root.kids.push(el("variables", {}, doc.vars.map((v) => el("variable", { ...(v.type ? { type: v.type } : {}), id: v.id }, [], v.name))));
  for (const t of doc.tops) { const e = chain(t.stack); const { type, id, ...rest } = e.attrs; e.attrs = { type, id, x: String(t.x), y: String(t.y), ...rest }; root.kids.push(e); }
  for (const o of (doc.props["~other"] as string[]) ?? []) root.kids.push(raw(o));
  return writeXml(root);
});
