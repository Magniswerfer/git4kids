// The logbook writes itself: does it say what really happened?
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, findIn, hashOf, makersOf, sharesOf, stepsOf, storyOf } from "../src/index.ts";
import { compare } from "../src/compare.ts";
import { addCostume, addScript, b, dice, emptyProject, emptyTarget, packSb3, pictureName, svg } from "../src/kit.ts";
import { copyTo, files, read, start, tick, together } from "./helpers.ts";

const MINUTE = 60_000;
const code = "score = 0\nspeed = 5\nprint(score)\n";

test("a sitting is one step, a break starts a new one", () => {
  const p = start({ "a.py": code });
  let now = code;
  for (const w of ["a", "b", "c"]) { now += `print("${w}")\n`; p.save(MAIN, files({ "a.py": now }), { who: "Ada", when: tick(20_000) }); }
  p.save(MAIN, files({ "a.py": now.replace("speed = 5", "speed = 9") }), { who: "Ada", when: tick(30 * MINUTE) });
  const steps = stepsOf(p, MAIN);
  assert.equal(steps.length, 3);
  assert.deepEqual(steps[0].facts[0], { k: "new", what: "file", name: "a.py" }, "what it started out as stands alone");
  assert.deepEqual(steps[1].facts[0], { k: "lines", in: "a.py", added: 3, removed: 0, changed: 0 });
  assert.deepEqual(steps[2].facts, [{ k: "value", in: "a.py", from: "speed = 5", to: "speed = 9" }]);
});

test("two people at once are two steps, and each line knows who wrote it", () => {
  const p = start({ "a.py": code });
  const c = copyTo(p, "dev2");
  tick(20 * MINUTE);
  p.save(MAIN, files({ "a.py": `import random\n${code}` }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": `${code}def jump():\n    pass\n` }), { who: "Bo", when: tick() });
  together(p, c);
  const steps = stepsOf(p, MAIN).slice(1);
  assert.deepEqual(steps.map((s) => s.who), ["Ada", "Bo"]);
  assert.ok(steps[1].facts.some((f) => f.k === "new" && f.what === "function" && f.name === "jump"));
  assert.deepEqual(makersOf(p, MAIN, "a.py").map((m) => m.who), ["Ada", "Ada", "Ada", "Ada", "Bo", "Bo"]);
  assert.deepEqual(sharesOf(p), { Ada: 4, Bo: 2 });
});

test("undo and redo go back and forth through your own work only", () => {
  const p = start({ "a.py": "one\n" });
  p.save(MAIN, files({ "a.py": "one\ntwo\n" }), { who: "Ada", when: tick() });
  p.save(MAIN, files({ "a.py": "one\ntwo\nBO\n" }), { who: "Bo", when: tick() });
  p.save(MAIN, files({ "a.py": "one\ntwo\nBO\nthree\n" }), { who: "Ada", when: tick() });
  const undo = () => (p.undo(MAIN, "Ada", tick()), read(p, "a.py")), redo = () => (p.redo(MAIN, "Ada", tick()), read(p, "a.py"));
  assert.equal(undo(), "one\ntwo\nBO\n");
  assert.equal(undo(), "one\nBO\n");
  assert.equal(redo(), "one\ntwo\nBO\n");
  assert.equal(redo(), "one\ntwo\nBO\nthree\n");
  assert.equal(redo(), "one\ntwo\nBO\nthree\n", "nothing more to redo");
  assert.equal(undo(), "one\ntwo\nBO\n");
  p.save(MAIN, files({ "a.py": "one\ntwo\nBO\nfour\n" }), { who: "Ada", when: tick() });
  assert.equal(redo(), "one\ntwo\nBO\nfour\n", "after making something new there is nothing to redo");
  assert.equal(undo(), "one\ntwo\nBO\n");
});

test("things that were taken away long ago can still be found", () => {
  const p = start({ "a.py": code });
  p.save(MAIN, files({ "a.py": `${code}gravity = 3\n` }), { who: "Ada", when: tick() });
  p.save(MAIN, files({ "a.py": code }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
  const [hit] = findIn(p, MAIN, "gravity");
  assert.equal(hit.text, "gravity = 3");
  assert.equal(hit.still, false);
  assert.equal(findIn(p, MAIN, "score").filter((h) => h.still).length, 2);
});

test("Scratch: new blocks, new numbers, new sprites and drawings, in words and as blocks", () => {
  const md5 = pictureName(hashOf);
  const make = (steps: number, extra: boolean, r: number) => {
    const d = dice(2), json = emptyProject(), assets = {}, cat = emptyTarget("Cat", 1);
    addCostume(cat, assets, { name: "cat", svg: svg(`<circle r="${r}"/>`), cx: 0, cy: 0 }, md5);
    addScript(cat, [b("event_whenflagclicked"), b("motion_movesteps", { STEPS: steps }), ...(extra ? [b("looks_say", { MESSAGE: "Hi" })] : [])], d);
    json.targets.push(cat);
    if (extra) json.targets.push(emptyTarget("Dog", 2));
    return new Map([["Game.sb3", packSb3(json, assets)]]);
  };
  const p = Project.create(new MemoryStore(), "d", "Ada", { id: "x", name: "G", kind: "scratch", color: "" }, make(10, false, 5), tick());
  const first = p.view(MAIN).seen;
  p.save(MAIN, make(15, true, 8), { who: "Bo", when: tick(MINUTE) });
  const facts = stepsOf(p, MAIN)[1].facts;
  const has = (f: object) => assert.ok(facts.some((x) => JSON.stringify(x) === JSON.stringify(f)), `${JSON.stringify(f)} in ${JSON.stringify(facts)}`);
  has({ k: "new", what: "sprite", name: "Dog" });
  has({ k: "redrawn", what: "costume", name: "cat", in: "Cat" });
  has({ k: "value", in: "Cat", from: "10", to: "15", of: "motion_movesteps" });
  has({ k: "blocks", in: "Cat", added: 1, removed: 0, moved: 0 });
  const parts = compare(p.shownAt(MAIN, first), p.shown(MAIN), "da");
  const script = parts.find((x) => x.k === "script");
  assert.ok(script?.k === "script");
  assert.equal(script.is, "changed");
  assert.match(script.both, /^- gå \(10\) trin$/m);
  assert.match(script.both, /^\+ gå \(15\) trin$/m);
  assert.match(script.both, /^\+ sig \[Hi\]/m);
  assert.ok(parts.some((x) => x.k === "picture" && x.is === "changed" && x.before && x.after));
});

test("pages, stars and steps stand together in the order they happened", () => {
  const p = start({ "a.py": code });
  p.addPage({ kind: "note", who: "Ada", lane: MAIN, text: "Vi vil lave et spil om havet", when: tick(MINUTE) });
  p.save(MAIN, files({ "a.py": `${code}x = 1\n` }), { who: "Ada", when: tick(MINUTE) });
  p.addStar({ name: "Works!", lane: MAIN, moment: p.view(MAIN).seen, who: "Ada", when: tick(MINUTE) });
  p.save(MAIN, files({ "a.py": `${code}x = 2\n` }), { who: "Ada", when: tick(MINUTE) });
  assert.deepEqual(storyOf(p, MAIN).map((e) => e.t), ["step", "page", "step", "star", "step"]);
});
