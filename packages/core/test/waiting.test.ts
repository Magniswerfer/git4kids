// Two ideas for the same place: the one that waits must never quietly go away.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, hashOf, stepsOf } from "../src/index.ts";
import { openSb3 } from "../src/formats/scratch.ts";
import { addCostume, addScript, b, dice, emptyProject, emptyTarget, packSb3, pictureName, svg } from "../src/kit.ts";
import type { Spec } from "../src/kit.ts";
import { checkSb3 } from "./check.ts";
import { copyTo, files, read, start, tick, together } from "./helpers.ts";

const code = "score = 0\n\nprint(score)\n";
const ada = "def jump():\n    print(\"high\")\n", bo = "def jump():\n    fly()\n    land()\n";

/** Ada and Bo both made a `jump`. Bo's is used, Ada's waits. */
function clash() {
  const p = start({ "a.py": code });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": `${code}\n${ada}` }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": `${code}\n${bo}` }), { who: "Bo", when: tick() });
  together(p, c);
  assert.equal(c.choices(MAIN).length, 1);
  assert.ok(!read(c, "a.py").includes("high"));
  return { p, c };
}

test("giving one of them another name makes room for both", () => {
  const { p, c } = clash();
  const mine = read(c, "a.py").replace("def jump", "def fly_away");
  const r = c.save(MAIN, files({ "a.py": mine }), { who: "Bo", when: tick() });
  assert.ok(r.is === "saved" && r.woven, "there is more now than what Bo saved");
  assert.equal(new TextDecoder().decode(c.filesAt(MAIN, r.moment).get("a.py")), mine, "that moment is exactly what Bo saved");
  assert.ok(read(c, "a.py").includes(ada) && read(c, "a.py").includes("def fly_away"));
  assert.equal(c.choices(MAIN).length, 0);
  together(p, c);
  assert.equal(read(p, "a.py"), read(c, "a.py"));
  // Bo's editor still shows what Bo saved. Going on from there must not take Ada's away either.
  const r2 = c.save(MAIN, files({ "a.py": `${mine}print("more")\n` }), { who: "Bo", base: r.moment, when: tick() });
  assert.ok(r2.is === "saved");
  assert.ok(read(c, "a.py").includes(ada) && read(c, "a.py").includes("more"));
});

test("undo takes the new name back, and both are where they were", () => {
  const { c } = clash();
  const was = read(c, "a.py");
  tick(20 * 60_000);
  c.save(MAIN, files({ "a.py": was.replace("def jump", "def fly_away") }), { who: "Bo", when: tick() });
  const both = read(c, "a.py");
  c.undo(MAIN, "Bo", tick());
  assert.equal(read(c, "a.py"), was);
  assert.equal(c.choices(MAIN).length, 1, "and it can still be chosen");
  c.redo(MAIN, "Bo", tick());
  assert.equal(read(c, "a.py"), both);
  const step = stepsOf(c, MAIN).at(-1)!;
  c.switchOff(MAIN, "Bo", step.changes, tick());
  assert.equal(read(c, "a.py"), was, "the switch in the logbook does the same");
});

test("taking away the one in use brings the other one out", () => {
  const { c } = clash();
  c.save(MAIN, files({ "a.py": code }), { who: "Bo", base: c.view(MAIN).seen, when: tick() });
  assert.ok(read(c, "a.py").includes(ada));
  c.save(MAIN, files({ "a.py": code }), { who: "Bo", base: c.view(MAIN).seen, when: tick() });
  assert.equal(read(c, "a.py"), code, "seen and taken away is taken away");
});

test("the same, in a try-out that is brought over a step at a time", () => {
  const { c } = clash();
  const lane = c.tryOut("Bo", "New name", MAIN, tick()).id;
  const r = c.save(lane, files({ "a.py": read(c, "a.py").replace("def jump", "def fly_away") }), { who: "Bo", when: tick() });
  assert.ok(r.is === "saved");
  c.bring("Bo", MAIN, lane, [r.change.id], tick());
  assert.ok(read(c, "a.py").includes(ada) && read(c, "a.py").includes("fly_away"));
});

test("one person at two computers is asked too, since the first one would be out of sight", () => {
  const p = start({ "a.py": code });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": `${code}\n${ada}` }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": `${code}\n${bo}` }), { who: "Ada", when: tick() });
  together(p, c);
  assert.equal(p.choices(MAIN).length, 1);
});

test("two that end up side by side in somebody's own file both stay", () => {
  const base = "def go():\n    a = 1\n    print(a)\n    go_on()\n";
  const p = start({ "a.py": base });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": base.replace("    a = 1\n", "    a = 1\n    speed = 4\n") }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": `${base}    speed = 29\n` }), { who: "Bo", when: tick() });
  together(p, c);
  assert.equal(p.choices(MAIN).length, 0, "with other lines in between it is ordinary code");
  const now = read(p, "a.py").replace("    print(a)\n    go_on()\n", "");
  p.save(MAIN, files({ "a.py": now }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
  assert.equal(read(p, "a.py"), now);
  assert.ok(now.includes("speed = 4") && now.includes("speed = 29"));
  assert.deepEqual(p.problems, []);
  assert.equal(p.choices(MAIN).length, 0);
  assert.equal(p.filesAt(MAIN).size, 1);
  together(p, c);
  assert.equal(read(c, "a.py"), now);
});

test("giving a function the name of a friend's function is allowed, if that is what is in the file", () => {
  const p = start({ "a.py": code });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": `${code}\n${ada}` }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": `${code}\ndef swim():\n    splash()\n` }), { who: "Bo", when: tick() });
  together(p, c);
  const now = read(p, "a.py").replace("def swim", "def jump");
  p.save(MAIN, files({ "a.py": now }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
  assert.equal(read(p, "a.py"), now);
  assert.deepEqual(p.problems, []);
});

test("Scratch: two blocks for one hole, and the one in use is dragged out again", () => {
  const make = (inside: Spec | number, loose = false) => {
    const json = emptyProject(), assets = {}, cat = emptyTarget("Cat", 1), d = dice(3);
    addCostume(json.targets[0], assets, { name: "sky", svg: svg("<g/>", 480, 360), cx: 240, cy: 180 }, pictureName(hashOf));
    addCostume(cat, assets, { name: "cat", svg: svg("<g/>"), cx: 0, cy: 0 }, pictureName(hashOf));
    addScript(cat, [b("event_whenflagclicked"), b("motion_movesteps", { STEPS: inside })], d);
    if (loose) addScript(cat, [b("motion_xposition")], d, 300, 300);
    // Scratch gives every block a name of its own.
    const [own, op] = Object.entries<any>(cat.blocks).map(([k, x]) => [k, x.opcode]).find(([, o]) => /position$/.test(o)) ?? [];
    if (own) cat.blocks = JSON.parse(JSON.stringify(cat.blocks).replaceAll(JSON.stringify(own), JSON.stringify(op)));
    json.targets.push(cat);
    return new Map([["Game.sb3", packSb3(json, assets)]]);
  };
  const p = Project.create(new MemoryStore(), "dev0", "Ada", { id: "x", name: "G", kind: "scratch", color: "" }, make(10), tick());
  const c = copyTo(p, "dev2");
  p.save(MAIN, make(b("motion_yposition")), { who: "Ada", when: tick() });
  c.save(MAIN, make(b("motion_xposition")), { who: "Bo", when: tick() });
  together(p, c);
  assert.equal(c.choices(MAIN).length, 1);
  const says = () => { const x = openSb3(c.filesAt(MAIN).get("Game.sb3")!)!; checkSb3(x.json, x.files); return JSON.stringify(x.json.targets[1].blocks); };
  assert.ok(says().includes("motion_xposition") && !says().includes("motion_yposition"), "Bo's is used, Ada's waits");
  c.save(MAIN, make(10, true), { who: "Bo", base: c.view(MAIN).seen, when: tick() });
  assert.ok(says().includes("motion_xposition") && says().includes("motion_yposition"), "Ada's has the hole now, and Bo's lies on the desk");
  assert.equal(c.choices(MAIN).length, 0);
  assert.deepEqual(c.problems, []);
});
