// Two people type the same line again, each in their own way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN } from "../src/index.ts";
import { copyTo, files, read, start, tick, together } from "./helpers.ts";

const code = "import random\nname = input(\"Name\")\nprint(\"Hello\", name)\n\nscore = 0\n";
const line = "print(\"Hello\", name)";

function team() {
  const p = start({ "a.py": code });
  return { p, c: copyTo(p, "dev2") };
}

for (const slowly of [false, true]) test(`the same line typed again by both is one choice${slowly ? ", also when it was cleared first" : ""}`, () => {
  const { p, c } = team();
  const type = (x: typeof p, who: string, words: string) => {
    if (slowly) x.save(MAIN, files({ "a.py": code.replace(line, "") }), { who, base: x.view(MAIN).seen, when: tick() });
    if (slowly) x.save(MAIN, files({ "a.py": code.replace(line, words.slice(0, 3)) }), { who, base: x.view(MAIN).seen, when: tick() });
    x.save(MAIN, files({ "a.py": code.replace(line, words) }), { who, base: x.view(MAIN).seen, when: tick() });
  };
  type(p, "Ada", "say_hi_to(everybody)");
  type(c, "Bo", "turtle.write(99)");
  together(p, c);
  const list = p.choices(MAIN);
  assert.equal(list.length, 1);
  assert.equal(read(p, "a.py"), code.replace(line, "turtle.write(99)"), "the newest is used");
  assert.equal(list[0].options[list[0].now].who, "Bo");
  p.choose(MAIN, "Ada", list[0].id, list[0].options.findIndex((o) => o.who === "Ada"), tick());
  assert.equal(read(p, "a.py"), code.replace(line, "say_hi_to(everybody)"), "and Ada's is used instead of it, not next to it");
  assert.equal(p.choices(MAIN).length, 0);
});

test("the newest is the newest by the clock, not by who did the most", () => {
  const { p, c } = team();
  for (let i = 1; i < 9; i++) p.save(MAIN, files({ "a.py": code.replace("score = 0", `score = ${i}0`) }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": code.replace("score = 0", "score = 99") }), { who: "Bo", when: tick(60_000) });
  together(p, c);
  assert.ok(read(p, "a.py").includes("score = 99"));
  assert.equal(read(p, "a.py"), read(c, "a.py"));
});

test("two people typing in the same empty spot both get their line", () => {
  const { p, c } = team();
  p.save(MAIN, files({ "a.py": code.replace("\n\n", "\nada()\n") }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": code.replace("\n\n", "\nbo()\n") }), { who: "Bo", when: tick() });
  together(p, c);
  assert.ok(read(p, "a.py").includes("ada()\n") && read(p, "a.py").includes("bo()\n"));
  assert.equal(p.choices(MAIN).length, 0);
});

test("one keeps working on a line, the other writes two others instead: taking the first back takes the two away", () => {
  const { p, c } = team();
  p.save(MAIN, files({ "a.py": code.replace(line, "print(\"Hello\", name, 5)") }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": code.replace(line, "x = 4 + 4\nwhile_not(x)") }), { who: "Bo", when: tick() });
  together(p, c);
  const [q] = p.choices(MAIN);
  assert.ok(read(p, "a.py").includes("x = 4 + 4") && !read(p, "a.py").includes("Hello"));
  p.choose(MAIN, "Ada", q.id, q.options.findIndex((o) => o.who === "Ada"), tick());
  assert.equal(read(p, "a.py"), code.replace(line, "print(\"Hello\", name, 5)"));
});

test("two lines that only differ by a number are just mentioned, whatever the line was before", () => {
  const { p, c } = team();
  p.save(MAIN, files({ "a.py": code.replace("score = 0", "points = 10") }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": code.replace("score = 0", "points = 25") }), { who: "Bo", when: tick() });
  together(p, c);
  assert.ok(read(p, "a.py").includes("points = 25"));
  assert.deepEqual(p.choices(MAIN).map((x) => x.small), [true]);
  const { p: q, c: d } = team();
  q.save(MAIN, files({ "a.py": code.replace("score = 0", "points = 10") }), { who: "Ada", when: tick() });
  d.save(MAIN, files({ "a.py": code.replace("score = 0", "lives = 10") }), { who: "Bo", when: tick() });
  together(q, d);
  assert.deepEqual(q.choices(MAIN).map((x) => x.small), [undefined], "different words are worth a look");
});
