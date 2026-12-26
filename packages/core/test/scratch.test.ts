import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, hashOf } from "../src/index.ts";
import type { Files } from "../src/index.ts";
import { openSb3 } from "../src/formats/scratch.ts";
import { addCostume, addScript, b, dice, emptyProject, emptyTarget, packSb3, pictureName, svg } from "../src/kit.ts";
import type { Assets, Spec } from "../src/kit.ts";
import { copyTo, tick, together } from "./helpers.ts";

type J = Record<string, any>;
const md5 = pictureName(hashOf);
const FLAG = b("event_whenflagclicked");
const move = (n: number) => b("motion_movesteps", { STEPS: n });
const say = (s: string) => b("looks_say", { MESSAGE: s });
const turn = (n: number) => b("motion_turnright", { DEGREES: n });

function game(): { json: J; assets: Assets } {
  const rnd = dice(1), json = emptyProject(), assets: Assets = {};
  addCostume(json.targets[0], assets, { name: "sky", svg: svg('<rect width="480" height="360" fill="#8cf"/>', 480, 360), cx: 240, cy: 180 }, md5);
  const cat = emptyTarget("Cat", 1);
  addCostume(cat, assets, { name: "walk", svg: svg('<circle cx="48" cy="50" r="40" fill="orange"/>'), cx: 48, cy: 50 }, md5);
  addCostume(cat, assets, { name: "jump", svg: svg('<circle cx="48" cy="40" r="40" fill="gold"/>'), cx: 48, cy: 50 }, md5);
  addScript(cat, [FLAG, move(10), turn(15), b("looks_switchcostumeto", { COSTUME: { menu: "looks_costume", field: "COSTUME", value: "jump" } })], rnd);
  addScript(cat, [b("event_whenkeypressed", {}, { fields: { KEY_OPTION: ["space", null] } }), say("Hello!")], rnd, 40, 400);
  json.targets.push(cat);
  return { json, assets };
}
const NAME = "Game.sb3";
const pack = (g: { json: J; assets: Assets }): Files => new Map([[NAME, packSb3(g.json, g.assets)]]);
const open = (p: Project, lane = MAIN) => openSb3(p.filesAt(lane).get(NAME)!)!;
const clone = (g: { json: J; assets: Assets }) => ({ json: structuredClone(g.json) as J, assets: { ...g.assets } });
const sprite = (j: J, name: string): J => j.targets.find((t: J) => t.name === name);
const find = (t: J, op: string): J => Object.values<J>(t.blocks).find((x) => x.opcode === op)!;
const findId = (t: J, op: string): string => Object.keys(t.blocks).find((k) => t.blocks[k].opcode === op)!;

/** Every link points somewhere real, and every block hangs together: what Scratch needs to open it. */
export function checkSb3(json: J, assets: Record<string, Uint8Array>): void {
  const names = new Set<string>();
  for (const t of json.targets) {
    assert.ok(!names.has(t.name), `two sprites called ${t.name}`);
    names.add(t.name);
    assert.ok(t.costumes.length, `${t.name} has a costume`);
    assert.ok(t.currentCostume >= 0 && t.currentCostume < t.costumes.length);
    for (const c of [...t.costumes, ...t.sounds]) assert.ok(assets[c.md5ext], `picture ${c.name} is there`);
    const used = new Map<string, string>();
    const use = (id: string, by: string) => { assert.ok(t.blocks[id], `${by} points to a real block`); assert.ok(!used.has(id), `${id} is used once`); used.set(id, by); };
    for (const [id, x] of Object.entries<any>(t.blocks)) {
      if (Array.isArray(x)) continue;
      if (x.next) { use(x.next, id); assert.equal(t.blocks[x.next].parent, id); assert.ok(!/^control_(forever|delete_this_clone)$/.test(x.opcode), "nothing after a forever"); }
      assert.equal(x.topLevel, x.parent === null, "loose blocks have no parent");
      if (/^event_when/.test(x.opcode)) assert.equal(x.parent, null, "nothing above a hat");
      for (const inp of Object.values<any>(x.inputs)) for (const e of inp.slice(1)) {
        if (typeof e === "string") { use(e, id); assert.equal(t.blocks[e].parent, id); }
        else if (e && (e[0] === 12 || e[0] === 13)) { const key = e[0] === 12 ? "variables" : "lists"; assert.ok(t[key][e[2]] || json.targets[0][key][e[2]], `variable ${e[1]} exists`); }
      }
      for (const [f, key] of [["VARIABLE", "variables"], ["LIST", "lists"]]) if (x.fields[f]) assert.ok(t[key][x.fields[f][1]] || json.targets[0][key][x.fields[f][1]], `variable ${x.fields[f][0]} exists`);
      if (x.opcode === "procedures_call") assert.ok(Object.values<any>(t.blocks).some((d) => d.opcode === "procedures_prototype" && d.mutation.proccode === x.mutation.proccode), `block ${x.mutation.proccode} is defined`);
    }
  }
}

function both(ada: (g: { json: J; assets: Assets }, rnd: () => number) => void, bo: (g: { json: J; assets: Assets }, rnd: () => number) => void, base = game()) {
  const p = Project.create(new MemoryStore(), "dev0", "Ada", { id: "p", name: "Game", kind: "scratch", color: "red" }, pack(base), tick());
  const q = copyTo(p, "dev1");
  const seen = p.view(MAIN).seen;
  const ga = clone(base), gb = clone(base);
  ada(ga, dice(100));
  bo(gb, dice(200));
  p.save(MAIN, pack(ga), { who: "Ada", base: seen, when: tick() });
  q.save(MAIN, pack(gb), { who: "Bo", base: seen, when: tick() });
  assert.equal(p.problems.length + q.problems.length, 0, "nothing had to be kept whole");
  together(p, q);
  const x = open(p), y = open(q);
  assert.deepEqual(x.json, y.json, "both computers show the same game");
  checkSb3(x.json, x.files);
  // Opening and saving it again is not a change.
  assert.equal(p.save(MAIN, p.filesAt(MAIN), { who: "Ada", base: p.view(MAIN).seen, when: tick() }).is, "same");
  return { p, json: x.json, choices: p.choices(MAIN) };
}

test("a project comes back out the way it went in", () => {
  const g = game();
  const p = Project.create(new MemoryStore(), "d", "Ada", { id: "p", name: "Game", kind: "scratch", color: "red" }, pack(g), tick());
  const out = open(p);
  checkSb3(out.json, out.files);
  assert.equal(p.save(MAIN, pack(g), { who: "Ada", base: p.view(MAIN).seen }).is, "same");
  assert.equal(p.problems.length, 0);
});

test("both change different blocks in the same script", () => {
  const r = both((g) => { find(sprite(g.json, "Cat"), "motion_movesteps").inputs.STEPS = [1, [4, "50"]]; }, (g) => { find(sprite(g.json, "Cat"), "motion_turnright").inputs.DEGREES = [1, [4, "90"]]; });
  assert.equal(find(sprite(r.json, "Cat"), "motion_movesteps").inputs.STEPS[1][1], "50");
  assert.equal(find(sprite(r.json, "Cat"), "motion_turnright").inputs.DEGREES[1][1], "90");
  assert.equal(r.choices.length, 0);
});

test("both make a score, a Sprite2 and a new script", () => {
  const add = (word: string) => (g: { json: J; assets: Assets }, rnd: () => number) => {
    const id = `id-${word}`;
    g.json.targets[0].variables[id] = ["score", 0];
    addScript(sprite(g.json, "Cat"), [FLAG, b("data_changevariableby", { VALUE: 1 }, { fields: { VARIABLE: ["score", id] } }), say(word)], rnd, 40, 700);
    const s = emptyTarget("Sprite2", 2);
    addCostume(s, g.assets, { name: "costume1", svg: svg(`<text y="20">${word}</text>`), cx: 0, cy: 0 }, md5);
    addScript(s, [FLAG, b("sensing_touchingobject", { TOUCHINGOBJECTMENU: { menu: "sensing_touchingobjectmenu", field: "TOUCHINGOBJECTMENU", value: "Cat" } })], rnd);
    g.json.targets.push(s);
    addScript(sprite(g.json, "Cat"), [b("control_create_clone_of", { CLONE_OPTION: { menu: "control_create_clone_of_menu", field: "CLONE_OPTION", value: "Sprite2" } }), say(`${word} clone`)], rnd, 400, 700);
  };
  const r = both(add("ada"), add("bo"));
  assert.equal(r.choices.length, 0);
  assert.equal(Object.keys(r.json.targets[0].variables).length, 1, "one score, shared");
  assert.deepEqual(r.json.targets.map((t: J) => t.name), ["Stage", "Cat", "Sprite2", "Sprite3"]);
  const clones = Object.values<J>(sprite(r.json, "Cat").blocks).filter((x) => x.opcode === "control_create_clone_of_menu").map((x) => x.fields.CLONE_OPTION[0]);
  assert.deepEqual(clones.sort(), ["Sprite2", "Sprite3"], "each clone block still means the right sprite");
});

test("both add a forever at the end of the same script", () => {
  const add = (n: number) => (g: { json: J }, rnd: () => number) => {
    const cat = sprite(g.json, "Cat"), last = findId(cat, "looks_switchcostumeto");
    const id = addScript(cat, [b("control_forever", {}, { do: [move(n)] })], rnd);
    cat.blocks[id].parent = last; cat.blocks[id].topLevel = false; cat.blocks[last].next = id;
  };
  const r = both(add(1), add(2));
  const cat = sprite(r.json, "Cat");
  assert.equal(Object.values<J>(cat.blocks).filter((x) => x.opcode === "control_forever").length, 2);
  assert.equal(Object.values<J>(cat.blocks).filter((x) => x.opcode === "event_whenflagclicked").length, 2, "the second gets its own green flag");
});

test("one wraps blocks in a repeat while the other adds one in the middle and edits one", () => {
  const r = both((g, rnd) => {
    const cat = sprite(g.json, "Cat"), f = findId(cat, "event_whenflagclicked"), m = findId(cat, "motion_movesteps"), t = findId(cat, "motion_turnright"), l = findId(cat, "looks_switchcostumeto");
    const id = addScript(cat, [b("control_repeat", { TIMES: 10 })], rnd);
    Object.assign(cat.blocks[id], { parent: f, topLevel: false, next: l });
    cat.blocks[id].inputs.SUBSTACK = [2, m];
    cat.blocks[f].next = id; cat.blocks[m].parent = id; cat.blocks[t].next = null; cat.blocks[l].parent = id;
  }, (g, rnd) => {
    const cat = sprite(g.json, "Cat"), m = findId(cat, "motion_movesteps"), t = findId(cat, "motion_turnright");
    const id = addScript(cat, [say("mid")], rnd);
    Object.assign(cat.blocks[id], { parent: m, topLevel: false, next: t });
    cat.blocks[m].next = id; cat.blocks[t].parent = id;
    cat.blocks[t].inputs.DEGREES = [1, [4, "33"]];
  });
  const cat = sprite(r.json, "Cat"), rep = find(cat, "control_repeat");
  const names: string[] = [];
  for (let x = rep.inputs.SUBSTACK[1]; x; x = cat.blocks[x].next) names.push(cat.blocks[x].opcode);
  assert.deepEqual(names, ["motion_movesteps", "looks_say", "motion_turnright"]);
  assert.equal(find(cat, "motion_turnright").inputs.DEGREES[1][1], "33");
  assert.equal(r.choices.length, 0);
});

test("one deletes a script the other is working on: the work stays", () => {
  const r = both((g) => {
    const cat = sprite(g.json, "Cat");
    for (const op of ["event_whenkeypressed", "looks_say"]) delete cat.blocks[findId(cat, op)];
  }, (g) => { find(sprite(g.json, "Cat"), "looks_say").inputs.MESSAGE = [1, [10, "Better hello!"]]; });
  assert.equal(find(sprite(r.json, "Cat"), "looks_say").inputs.MESSAGE[1][1], "Better hello!");
  assert.ok(find(sprite(r.json, "Cat"), "event_whenkeypressed"));
});

test("one deletes a sprite the other did not touch: it goes", () => {
  const r = both((g) => { g.json.targets = g.json.targets.filter((t: J) => t.name !== "Cat"); }, (g) => { g.json.targets[0].tempo = 90; });
  assert.equal(r.json.targets.length, 1);
});

test("one renames a sprite and a costume, the other uses the old names", () => {
  const r = both((g) => {
    const cat = sprite(g.json, "Cat"); cat.name = "Tiger"; cat.costumes[1].name = "leap";
    find(cat, "looks_costume").fields.COSTUME = ["leap", null];
  }, (g, rnd) => {
    addScript(sprite(g.json, "Cat"), [b("looks_switchcostumeto", { COSTUME: { menu: "looks_costume", field: "COSTUME", value: "jump" } }), say("x")], rnd, 0, 900);
    addScript(g.json.targets[0], [b("control_create_clone_of", { CLONE_OPTION: { menu: "control_create_clone_of_menu", field: "CLONE_OPTION", value: "Cat" } })], rnd);
  });
  assert.deepEqual(Object.values<J>(sprite(r.json, "Tiger").blocks).filter((x) => x.opcode === "looks_costume").map((x) => x.fields.COSTUME[0]), ["leap", "leap"]);
  assert.equal(find(r.json.targets[0], "control_create_clone_of_menu").fields.CLONE_OPTION[0], "Tiger");
});

const proc = (code: string, ids: string[], names: string[], full: boolean): J => ({ tagName: "mutation", children: [], proccode: code, argumentids: JSON.stringify(ids), warp: "false", ...(full ? { argumentnames: JSON.stringify(names), argumentdefaults: JSON.stringify(ids.map(() => "")) } : {}) });
function define(t: J, code: string, ids: string[], names: string[], body: Spec[], rnd: () => number): void {
  const d = addScript(t, [b("procedures_definition"), ...body], rnd, 700, 100);
  const p = `proto${Math.floor(rnd() * 1e9)}`;
  t.blocks[p] = { opcode: "procedures_prototype", next: null, parent: d, inputs: {}, fields: {}, shadow: true, topLevel: false, mutation: proc(code, ids, names, true) };
  ids.forEach((a, i) => { const k = `${p}-${i}`; t.blocks[k] = { opcode: "argument_reporter_string_number", next: null, parent: p, inputs: {}, fields: { VALUE: [names[i], null] }, shadow: true, topLevel: false }; t.blocks[p].inputs[a] = [1, k]; });
  t.blocks[d].inputs.custom_block = [1, p];
}

test("both make a custom block called jump", () => {
  const make = (id: string, n: number) => (g: { json: J }, rnd: () => number) => {
    const cat = sprite(g.json, "Cat");
    define(cat, "jump %s", [id], ["height"], [move(n)], rnd);
    addScript(cat, [FLAG, b("procedures_call", { [id]: n }, { mutation: proc("jump %s", [id], ["height"], false) })], rnd, 40, 900);
  };
  const r = both(make("argA", 1), make("argB", 2));
  const codes = Object.values<J>(sprite(r.json, "Cat").blocks).filter((x) => x.opcode === "procedures_call").map((x) => x.mutation.proccode);
  assert.deepEqual(codes.sort(), ["jump %s", "jump 2 %s"]);
  const same = both(make("argA", 5), make("argB", 5));
  assert.equal(Object.values<J>(sprite(same.json, "Cat").blocks).filter((x) => x.opcode === "procedures_definition").length, 1, "exactly the same block twice becomes one");
});

test("the same number changed to two different numbers: one choice, and the game still runs", () => {
  const set = (n: string) => (g: { json: J }) => { find(sprite(g.json, "Cat"), "motion_movesteps").inputs.STEPS = [1, [4, n]]; };
  const r = both(set("20"), set("99"));
  assert.equal(r.choices.length, 1);
  assert.equal(find(sprite(r.json, "Cat"), "motion_movesteps").inputs.STEPS[1][1], "99");
  r.p.choose(MAIN, "Ada", r.choices[0].id, 0, tick());
  assert.equal(find(sprite(open(r.p).json, "Cat"), "motion_movesteps").inputs.STEPS[1][1], "20");
  assert.equal(r.p.choices(MAIN).length, 0);
});

test("an open choice survives other saves", () => {
  const set = (n: string) => (g: { json: J }) => { find(sprite(g.json, "Cat"), "motion_movesteps").inputs.STEPS = [1, [4, n]]; };
  const r = both(set("20"), set("99"));
  const g = open(r.p);
  find(sprite(g.json, "Cat"), "motion_turnright").inputs.DEGREES = [1, [4, "7"]];
  r.p.save(MAIN, new Map([[NAME, packSb3(g.json, g.files)]]), { who: "Ada", base: r.p.view(MAIN).seen, when: tick() });
  assert.equal(r.p.choices(MAIN).length, 1);
});

test("two reporters dropped in the same hole", () => {
  const set = (op: string) => (g: { json: J }, rnd: () => number) => {
    const cat = sprite(g.json, "Cat"), m = findId(cat, "motion_movesteps"), id = `${op}-${Math.floor(rnd() * 1e6)}`;
    cat.blocks[id] = { opcode: op, next: null, parent: m, inputs: {}, fields: {}, shadow: false, topLevel: false };
    cat.blocks[m].inputs.STEPS = [3, id, [4, "10"]];
  };
  const r = both(set("motion_xposition"), set("sensing_timer"));
  assert.equal(r.choices.length, 1);
  r.p.choose(MAIN, "Bo", r.choices[0].id, 0, tick());
  const cat = sprite(open(r.p).json, "Cat");
  assert.equal(cat.blocks[find(cat, "motion_movesteps").inputs.STEPS[1]].opcode, "motion_xposition");
  assert.equal(r.p.choices(MAIN).length, 0);
});

test("both redraw the same costume", () => {
  const draw = (c: string) => (g: { json: J; assets: Assets }) => {
    const cat = sprite(g.json, "Cat"), t = emptyTarget("x", 0);
    addCostume(t, g.assets, { name: "walk", svg: svg(`<rect width="9" height="9" fill="${c}"/>`), cx: 1, cy: 1 }, md5);
    cat.costumes[0] = t.costumes[0];
  };
  const r = both(draw("red"), draw("blue"));
  assert.deepEqual(r.choices.map((c) => c.kind), ["picture"]);
});

test("a second hat, a moved script, and loose positions never bother anyone", () => {
  const r = both((g) => { const c = sprite(g.json, "Cat"); c.x = 10; c.direction = 45; find(c, "event_whenflagclicked").x = 300; }, (g) => { const c = sprite(g.json, "Cat"); c.x = -50; c.size = 50; find(c, "event_whenflagclicked").x = 500; });
  assert.equal(r.choices.length, 0);
});
