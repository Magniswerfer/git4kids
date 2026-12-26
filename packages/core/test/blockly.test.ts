// Blockly programs: our own block editor (JSON), and MakeCode / App Inventor style XML.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, text } from "../src/index.ts";
import type { Seen } from "../src/index.ts";
import { copyTo, files, read, start, tick, together } from "./helpers.ts";

type J = Record<string, any>;

const say = (id: string, words: string): J => ({ type: "text_print", id, inputs: { TEXT: { shadow: { type: "text", id: `${id}s`, fields: { TEXT: words } } } } });
const chain = (...list: J[]): J => list.reduceRight((next, b) => (next ? { ...b, next: { block: next } } : b), null as any);
const page = (tops: J[], variables: J[] = []): string =>
  JSON.stringify({ blocks: { languageVersion: 0, blocks: tops.map((t, i) => ({ ...t, x: 20, y: 20 + i * 300 })) }, variables });
const repeat = (id: string, times: number, ...inner: J[]): J => ({
  type: "controls_repeat_ext", id,
  inputs: { TIMES: { shadow: { type: "math_number", id: `${id}n`, fields: { NUM: times } } }, ...(inner.length ? { DO: { block: chain(...inner) } } : {}) },
});

/** Every block, top to bottom, the way it would run. */
function run(json: string): string[] {
  const out: string[] = [];
  const walk = (b: J | undefined, depth: number): void => {
    for (; b; b = b.next?.block) {
      const word = b.inputs?.TEXT?.shadow?.fields.TEXT ?? b.inputs?.TIMES?.shadow?.fields.NUM ?? b.fields?.VAR?.id ?? "";
      out.push(`${" ".repeat(depth)}${b.type} ${word}`.trimEnd());
      for (const k in b.inputs ?? {}) walk(b.inputs[k].block, depth + 1);
    }
  };
  for (const t of JSON.parse(json).blocks.blocks) walk(t, 0);
  return out;
}

function both(name: string, base: string, ada: string, bo: string) {
  const a = start({ [name]: base }), b = copyTo(a, "dev1");
  const at: Seen = a.view(MAIN).seen;
  a.save(MAIN, files({ [name]: ada }), { who: "Ada", base: at, when: tick() });
  b.save(MAIN, files({ [name]: bo }), { who: "Bo", base: at, when: tick() });
  together(a, b);
  assert.equal(read(a, name), read(b, name), "both computers show the same");
  assert.deepEqual([...a.problems, ...b.problems], []);
  return { p: a, out: read(a, name) };
}

test("block JSON comes back exactly as it went in", () => {
  const src = page([chain(say("a", "hi"), repeat("r", 4, say("b", "in"), say("c", "side")), say("d", "bye"))], [{ name: "score", id: "v1" }]);
  const p = start({ "game.blocks": src });
  assert.deepEqual(JSON.parse(read(p, "game.blocks")), JSON.parse(src));
  assert.deepEqual(p.problems, []);
});

test("two people add blocks in different places of one stack", () => {
  const base = page([chain(say("a", "one"), say("b", "two"), say("c", "three"))]);
  const { p, out } = both("game.blocks", base,
    page([chain(say("a", "one"), say("x", "ada"), say("b", "two"), say("c", "three"))]),
    page([chain(say("a", "one"), say("b", "two"), say("c", "three"), say("y", "bo"))]));
  assert.deepEqual(run(out), ["text_print one", "text_print ada", "text_print two", "text_print three", "text_print bo"]);
  assert.equal(p.choices(MAIN).length, 0);
});

test("one wraps blocks in a loop while the other adds one among them", () => {
  const base = page([chain(say("a", "one"), say("b", "two"), say("c", "three"))]);
  const { p, out } = both("game.blocks", base,
    page([chain(say("a", "one"), repeat("r", 3, say("b", "two"), say("c", "three")))]),
    page([chain(say("a", "one"), say("b", "two"), say("x", "bo"), say("c", "three"))]));
  assert.deepEqual(run(out), ["text_print one", "controls_repeat_ext 3", " text_print two", " text_print bo", " text_print three"]);
  assert.equal(p.choices(MAIN).length, 0);
});

test("the same number set to two values runs, and offers the choice", () => {
  const base = page([repeat("r", 3, say("a", "one"))]);
  const { p, out } = both("game.blocks", base, page([repeat("r", 5, say("a", "one"))]), page([repeat("r", 9, say("a", "one"))]));
  assert.equal(run(out)[0], "controls_repeat_ext 9");
  const [c] = p.choices(MAIN);
  assert.equal(p.choices(MAIN).length, 1);
  p.choose(MAIN, "Ada", c.id, 0, tick());
  assert.equal(run(read(p, "game.blocks"))[0], "controls_repeat_ext 5");
  assert.equal(p.choices(MAIN).length, 0);
});

test("both make a variable with the same name: there is one", () => {
  const set = (id: string, v: string): J => ({ type: "variables_set", id, fields: { VAR: { id: v } } });
  const base = page([say("a", "one")]);
  const { p, out } = both("game.blocks", base,
    page([chain(say("a", "one"), set("s1", "va"))], [{ name: "score", id: "va" }]),
    page([say("a", "one"), set("s2", "vb")], [{ name: "score", id: "vb" }]));
  const j = JSON.parse(out);
  assert.equal(j.variables.length, 1);
  const refs = run(out).filter((l) => l.startsWith("variables_set")).map((l) => l.split(" ")[1]);
  assert.deepEqual(refs, [j.variables[0].id, j.variables[0].id]);
  assert.equal(p.choices(MAIN).length, 0);
});

const xml = (inner: string) => `<xml xmlns="http://www.w3.org/1999/xhtml"><variables><variable type="" id="v1">score</variable></variables>${inner}</xml>`;
const show = (id: string, n: string, next = "") => `<block type="basic_show_number" id="${id}"><value name="number"><shadow type="math_number" id="${id}s"><field name="NUM">${n}</field></shadow></value>${next ? `<next>${next}</next>` : ""}</block>`;
const forever = (id: string, inner: string) => `<block type="device_forever" id="${id}" x="0" y="0"><statement name="HANDLER">${inner}</statement></block>`;

test("MakeCode blocks: work in different scripts and inside one loop goes together", () => {
  const { p, out } = both("main.blocks", xml(forever("f", show("a", "1", show("b", "2")))),
    xml(forever("f", show("a", "1", show("x", "7", show("b", "2"))))),
    xml(forever("f", show("a", "1", show("b", "5"))) + `<block type="pxt-on-start" id="s" x="300" y="0"></block>`));
  assert.deepEqual([...out.matchAll(/<field name="NUM">(\d+)</g)].map((m) => m[1]), ["1", "7", "5"]);
  assert.match(out, /pxt-on-start/);
  assert.equal(p.choices(MAIN).length, 0);
});

test("a file that only looks like blocks is still kept exactly", () => {
  const p = start({ "x.blocks": '{"blocks": broken' });
  assert.equal(read(p, "x.blocks"), '{"blocks": broken');
  p.save(MAIN, files({ "x.blocks": page([say("a", "one")]) }), { who: "Ada", when: tick() });
  assert.deepEqual(run(read(p, "x.blocks")), ["text_print one"]);
  assert.ok(text(p.filesAt(MAIN).get("x.blocks")!).length);
});
