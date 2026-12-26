import assert from "node:assert/strict";
import { weaveLine } from "../src/weave.ts";
import { test } from "node:test";
import { MAIN } from "../src/index.ts";
import { both, copyTo, files, read, start, tick, together } from "./helpers.ts";

const game = `import random

score = 0
speed = 5

def jump(player):
    player.y -= 10
    player.y += 10

def draw():
    print("hello")
    print(score)
`;

test("changes in different places both arrive", () => {
  const r = both("game.py", game, game.replace("speed = 5", "speed = 9"), game.replace('"hello"', '"hi there"'));
  assert.match(r.text, /speed = 9/);
  assert.match(r.text, /hi there/);
  assert.equal(r.choices, 0);
});

test("different words on the same line both arrive", () => {
  const base = 'button("Start", color="red", size=10)\n';
  const r = both("a.py", base, base.replace("red", "blue"), base.replace("10", "20"));
  assert.equal(r.text, 'button("Start", color="blue", size=20)\n');
  assert.equal(r.choices, 0);
});

test("two new functions at the end of the file both arrive, whole", () => {
  const r = both("game.py", game, `${game}\ndef fly():\n    print("up")\n    print("up more")\n`, `${game}\ndef dig():\n    print("down")\n    print("down more")\n`);
  assert.equal(r.choices, 0);
  assert.match(r.text, /def fly\(\):\n    print\("up"\)\n    print\("up more"\)\n/);
  assert.match(r.text, /def dig\(\):\n    print\("down"\)\n    print\("down more"\)\n/);
});

test("both write the same lines in one place, and one of them writes more", () => {
  const w = (...l: string[]) => `begin();\n${l.map((x) => `${x}();\n`).join("")}end();\n`;
  for (const more of [["fly", "music"], ["show", "fly"], ["show", "fly", "music"]]) {
    assert.equal(both("a.js", w(), w(...more), w("fly")).text, w(...more));
    assert.equal(both("a.js", w(), w("fly"), w(...more)).text, w(...more));
  }
  assert.equal(both("a.js", w(), w("fly"), w("swim")).choices, 0);
  // Somebody who does it with the other one on the screen means it.
  const p = start({ "a.js": w("fly") });
  p.save(MAIN, files({ "a.js": w("fly", "fly") }), { who: "Bo", base: p.view(MAIN).seen, when: tick() });
  assert.equal(read(p, "a.js"), w("fly", "fly"));
});

test("both adding to one list", () => {
  const r = both("a.js", 'const pets = ["cat"];\n', 'const pets = ["cat", "dog"];\n', 'const pets = ["cat", "fish"];\n');
  assert.equal(r.text, 'const pets = ["cat", "dog", "fish"];\n');
});

test("one wraps lines in an if, the other adds and edits lines inside", () => {
  const base = "a()\nb()\nc()\n";
  const r = both("a.py", base, "if ready:\n    a()\n    b()\n    c()\n", "a()\nb(2)\nnew_line()\nc()\n");
  assert.equal(r.text, "if ready:\n    a()\n    b(2)\n    new_line()\n    c()\n");
  assert.equal(r.choices, 0);
});

test("one renames a variable everywhere, the other uses the old name in new code", () => {
  const base = "score = 0\nprint(score)\n";
  const r = both("a.py", base, "points = 0\nprint(points)\n", "score = 0\nprint(score)\nif score > 10:\n    print('win')\n");
  assert.equal(r.text, "points = 0\nprint(points)\nif points > 10:\n    print('win')\n");
  assert.equal(r.choices, 0);
});

test("one moves a function, the other edits it", () => {
  const f = "def big():\n    one = 1\n    two = 2\n    return one + two\n";
  const g = "def small():\n    return 'tiny little thing'\n";
  const r = both("a.py", `${f}\n${g}`, `${g}\n${f}`, `${f.replace("two = 2", "two = 22")}\n${g}`);
  assert.equal(r.choices, 0);
  assert.equal(r.text, `${g}\n${f.replace("two = 2", "two = 22")}`);
});

test("both import the same thing", () => {
  const r = both("a.py", "x = 1\n", "import random\nx = 1\n", "import random\nx = 1\ny = 2\n");
  assert.equal(r.text, "import random\nx = 1\ny = 2\n");
});

test("same word, two ideas: the project still runs, and there is one choice to make", () => {
  const r = both("game.py", game, game.replace("speed = 5", "speed = 9"), game.replace("speed = 5", "speed = 2"));
  assert.equal(r.choices, 1);
  const [c] = r.project.choices(MAIN);
  assert.deepEqual(c.options.map((o) => [o.who, o.value]), [["Ada", "speed = 9"], ["Bo", "speed = 2"]]);
  assert.match(r.text, /speed = 2/, "the newest is used until someone picks");
  r.project.choose(MAIN, "Ada", c.id, 0, tick());
  assert.match(read(r.project, "game.py"), /speed = 9/);
  assert.equal(r.project.choices(MAIN).length, 0);
});

test("a choice can be answered on both computers at once and still settle", () => {
  const r = both("a.py", "x = 1\n", "x = 2\n", "x = 3\n");
  const b = copyTo(r.project, "dev7");
  const id = r.project.choices(MAIN)[0].id;
  r.project.choose(MAIN, "Ada", id, 0, tick());
  b.choose(MAIN, "Bo", id, 0, tick());
  together(r.project, b);
  assert.equal(read(b, "a.py"), "x = 2\n");
  assert.equal(b.choices(MAIN).length, 0);
});

test("both make a function with the same name", () => {
  const r = both("a.js", "let a = 1;\n", "let a = 1;\nfunction win() {\n  alert('yay');\n}\n", "let a = 1;\nfunction win() {\n  alert('you won');\n}\n");
  assert.equal(r.choices, 1);
  assert.equal(r.text.match(/function win/g)!.length, 1);
  r.project.choose(MAIN, "Ada", r.project.choices(MAIN)[0].id, 0, tick());
  assert.equal(read(r.project, "a.js"), "let a = 1;\nfunction win() {\n  alert('yay');\n}\n");
});

test("one rewrites a part, the other fixes a line in the old version", () => {
  const base = "start()\nold_one()\nold_two()\nold_three()\nend()\n";
  const r = both("a.py", base, "start()\ncompletely = different\nway(of, doing)\nend()\n", base.replace("old_two()", "old_two(5)"));
  assert.equal(r.choices, 1);
  assert.equal(r.text, "start()\ncompletely = different\nway(of, doing)\nend()\n");
  r.project.choose(MAIN, "Bo", r.project.choices(MAIN)[0].id, 0, tick());
  assert.match(read(r.project, "a.py"), /old_two\(5\)/);
});

test("odd files survive to the byte", () => {
  for (const s of ["", "\n", "a", "a\n\n\n", "a\r\nb\r\n", "a\r\nb\nc", "\ufeffhi\n", "\t x \n  \n", "🎮 = 'æøå'\n"]) {
    const p = start({ "a.txt": "first\n" });
    p.save(MAIN, files({ "a.txt": s }), { who: "Ada", when: tick() });
    assert.equal(read(p, "a.txt"), s, JSON.stringify(s));
  }
});

test("undo a change in the middle and keep everything after it", () => {
  const p = start({ "a.py": "one\ntwo\nthree\n" });
  const c = p.save(MAIN, files({ "a.py": "one\nTWO\nthree\n" }), { who: "Ada", when: tick() });
  p.save(MAIN, files({ "a.py": "one\nTWO\nthree\nfour\n" }), { who: "Ada", when: tick() });
  assert.equal(c.is, "saved");
  if (c.is !== "saved") return;
  p.switchOff(MAIN, "Ada", [c.change.id], tick());
  assert.equal(read(p, "a.py"), "one\ntwo\nthree\nfour\n");
  p.switchOn(MAIN, "Ada", [c.change.id], tick());
  assert.equal(read(p, "a.py"), "one\nTWO\nthree\nfour\n");
});

test("a try-out keeps up with main, and undoing it does not spoil trying again", () => {
  const p = start({ "a.py": "one\ntwo\nthree\n" });
  const t = p.tryOut("Bo", "wild idea", MAIN, tick());
  p.save(t.id, files({ "a.py": "one\nWILD\nthree\n" }), { who: "Bo", when: tick() });
  assert.equal(read(p, "a.py"), "one\ntwo\nthree\n", "main is not touched");
  p.save(MAIN, files({ "a.py": "zero\none\ntwo\nthree\n" }), { who: "Ada", when: tick() });
  assert.equal(read(p, "a.py", t.id), "zero\none\nWILD\nthree\n", "the try-out follows main by itself");
  const join = p.keepTryOut("Bo", t.id, tick());
  assert.equal(read(p, "a.py"), "zero\none\nWILD\nthree\n");
  p.switchOff(MAIN, "Ada", [join.id], tick());
  assert.equal(read(p, "a.py"), "zero\none\ntwo\nthree\n");
  assert.equal(read(p, "a.py", t.id), "zero\none\nWILD\nthree\n", "the try-out itself is untouched");
  p.save(t.id, files({ "a.py": "zero\none\nWILD\nthree\nmore\n" }), { who: "Bo", when: tick() });
  p.keepTryOut("Bo", t.id, tick());
  assert.equal(read(p, "a.py"), "zero\none\nWILD\nthree\nmore\n", "keeping it again brings everything back");
});

test("go back in time, and forward again", () => {
  const p = start({ "a.py": "one\n" });
  const then = p.view(MAIN).seen;
  p.save(MAIN, files({ "a.py": "one\ntwo\n" }), { who: "Ada", when: tick() });
  p.save(MAIN, files({ "a.py": "one\ntwo\nthree\n", "b.py": "x\n" }), { who: "Bo", when: tick() });
  const now = p.view(MAIN).seen;
  p.goBack(MAIN, "Ada", then, tick());
  assert.equal(read(p, "a.py"), "one\n");
  assert.equal(p.filesAt(MAIN).has("b.py"), false);
  p.goBack(MAIN, "Ada", now, tick());
  assert.equal(read(p, "a.py"), "one\ntwo\nthree\n");
  assert.equal(read(p, "b.py"), "x\n");
});

test("an old copy from a USB stick is recognised, and its new work fits in", () => {
  const p = start({ "a.py": game });
  let now = game;
  const old = now.replace("speed = 5", "speed = 6");
  for (const [x, y] of [["speed = 5", "speed = 6"], ['"hello"', '"hej"'], ["-= 10", "-= 12"], ["import random", "import random\nimport math"]]) {
    now = now.replace(x, y);
    p.save(MAIN, files({ "a.py": now }), { who: "Ada", when: tick() });
  }
  assert.equal(p.save(MAIN, files({ "a.py": old }), { who: "Bo", when: tick() }).is, "old", "nothing new in it");
  assert.equal(read(p, "a.py"), now);
  p.save(MAIN, files({ "a.py": `${old}\nprint("from the usb stick")\n` }), { who: "Bo", when: tick() });
  assert.equal(read(p, "a.py"), `${now}\nprint("from the usb stick")\n`, "Bo's line is in, and nothing of Ada's is lost");
});

test("bring just one change over from a try-out", () => {
  const p = start({ "a.py": "one\ntwo\nthree\n" });
  const t = p.tryOut("Bo", "ideas", MAIN, tick());
  p.save(t.id, files({ "a.py": "ONE\ntwo\nthree\n" }), { who: "Bo", when: tick() });
  const good = p.save(t.id, files({ "a.py": "ONE\ntwo\nthree\nfour\n" }), { who: "Bo", when: tick() });
  assert.ok(good.is === "saved");
  p.bring("Bo", MAIN, t.id, [good.change.id], tick());
  assert.equal(read(p, "a.py"), "one\ntwo\nthree\nfour\n");
  p.keepTryOut("Bo", t.id, tick());
  assert.equal(read(p, "a.py"), "ONE\ntwo\nthree\nfour\n", "keeping the rest later does not double it");
});

test("renaming and removing files", () => {
  const p = start({ "a.py": game, "b.py": "x\n" });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "game.py": game, "b.py": "x\n" }), { who: "Ada", whole: true, when: tick() });
  c.save(MAIN, files({ "a.py": game.replace("speed = 5", "speed = 8") }), { who: "Bo", when: tick() });
  together(p, c);
  assert.deepEqual([...p.filesAt(MAIN).keys()].sort(), ["b.py", "game.py"]);
  assert.match(read(p, "game.py"), /speed = 8/, "the edit followed the file to its new name");
});

test("two equal lines that somebody has seen and kept are never tidied away later", () => {
  const p = start({ "a.py": "score = 0\nprint(score)\n" });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": "score = 0\nscore = score + 1\nprint(score)\n" }), { who: "Ada", when: tick() });
  c.save(MAIN, files({ "a.py": "score = 0\nscore = score + 1\nlives = 3\nprint(score)\n" }), { who: "Bo", when: tick() });
  together(p, c);
  const now = read(p, "a.py");
  // Whoever saves next writes the line twice on purpose, and something in between.
  const twice = now.replace("lives = 3\n", "lives = 3\nscore = score + 1\nspeed = 2\n");
  p.save(MAIN, files({ "a.py": twice }), { who: "Ada", when: tick() });
  assert.equal(read(p, "a.py"), twice);
  p.save(MAIN, files({ "a.py": twice.replace("speed = 2\n", "") }), { who: "Ada", when: tick() });
  assert.equal(read(p, "a.py"), twice.replace("speed = 2\n", ""));
  assert.deepEqual(p.problems, []);
});

test("one line is only woven together when the meaning is safe", () => {
  assert.equal(weaveLine("move(x, 10)", "move(x, 20)", "move(x + 1, 10)"), "move(x + 1, 20)");
  assert.equal(weaveLine("move(x, 10)", "move(abs(x), 10)", "move(x, 20)"), "move(abs(x), 20)", "one of them may wrap things");
  assert.equal(weaveLine("f(a)", "f(g(a))", "f(a(b))"), null, "both changing the brackets is for people");
  const long = JSON.stringify(Array.from({ length: 200 }, (_, i) => i));
  assert.equal(weaveLine(long, long.replace("5,", "55,"), long.replace("90,", "99,")), null, "data on one line is not guessed at");
});
