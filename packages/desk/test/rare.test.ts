// Things that thousands of random games between two kids found, each made as small as it gets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, ROOT, findIn, laneOf, stepsOf, text, utf8 } from "@git4kids/core";
import type { Project } from "@git4kids/core";
import { act, save } from "../src/desk.ts";
import { sayFacts } from "../src/words.ts";
import { copyOf, later, make, together } from "./helpers.ts";

const files = (p: Project, lane = MAIN) => Object.fromEntries([...p.filesAt(lane)].map(([n, b]) => [n, text(b)]));
const write = (p: Project, lane: string, who: string, all: Record<string, string>) => save(p, lane, new Map(Object.entries(all).map(([n, s]) => [n, utf8(s)])), who, p.view(lane).seen, later());
const idea = (p: Project) => act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" }, later()).lane!;

test("a file that was switched off inside an idea stays off when a friend keeps the idea", () => {
  const { p } = make("one\n");
  // Something else that is switched off in the project.
  write(p, MAIN, "Ada", { "a.py": "one\ntwo\n" });
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  const lane = idea(p);
  write(p, lane, "Ada", { "a.py": "one\n", "b.py": "b\n" });
  const made = p.view(lane).changes.at(-1)!.id;
  write(p, lane, "Ada", { "a.py": "one\n", "b.py": "b\nmore\n" });
  act(p, "Ada", { do: "off", lane, changes: [made] }, later());
  const seen = files(p, lane);
  const b = copyOf(p, "dev1");
  act(b, "Bo", { do: "keep", lane }, later());
  assert.deepEqual(files(b), seen);
  together(p, b);
  assert.deepEqual(files(p), seen);
});

test("a line that was made and switched off inside an idea can be brought back in the project", () => {
  const { p } = make("one\ntwo\n"), lane = idea(p);
  write(p, lane, "Ada", { "a.py": "one\nlost\ntwo\n" });
  act(p, "Ada", { do: "off", lane, changes: [p.view(lane).changes.at(-1)!.id] }, later());
  write(p, lane, "Ada", { "a.py": "one\ntwo\nthree\n" });
  act(p, "Ada", { do: "keep", lane }, later());
  assert.deepEqual(files(p), { "a.py": "one\ntwo\nthree\n" });
  const [hit] = findIn(p, MAIN, "lost");
  assert.equal(hit.still, false);
  act(p, "Ada", { do: "again", lane: MAIN, change: hit.change!, thing: hit.thing! }, later());
  assert.deepEqual(files(p), { "a.py": "one\nlost\ntwo\nthree\n" });
});

test("a line that was edited in the project after its idea came in can be found when the idea is out again", () => {
  const { p } = make("one\ntwo\n"), lane = idea(p);
  write(p, lane, "Ada", { "a.py": "one\nfly\ntwo\n" });
  act(p, "Ada", { do: "keep", lane }, later());
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  write(p, lane, "Ada", { "a.py": "one\nfly\nland\ntwo\n" });
  act(p, "Ada", { do: "redo", lane: MAIN }, later());
  assert.deepEqual(files(p), { "a.py": "one\nfly\nland\ntwo\n" });
  write(p, MAIN, "Ada", { "a.py": "one\nfly\nland softly\ntwo\n" });
  act(p, "Ada", { do: "off", lane: MAIN, changes: [p.view(MAIN).joins[0].by.id] }, later());
  assert.ok(!files(p)["a.py"].includes("fly"));
  const [hit] = findIn(p, MAIN, "land softly");
  assert.ok(hit);
  if (!hit.still) act(p, "Ada", { do: "again", lane: MAIN, change: hit.change!, thing: hit.thing! }, later());
  assert.match(files(p)["a.py"], /land softly/);
});

test("going back to when an idea was in brings the idea as it was then, without what came into it since", () => {
  const { p } = make("one\n"), lane = idea(p);
  write(p, lane, "Ada", { "a.py": "one\nfly\n" });
  act(p, "Ada", { do: "keep", lane }, later());
  const then = p.view(MAIN).seen, was = files(p);
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  write(p, lane, "Ada", { "a.py": "one\nfly\nland\n" });
  act(p, "Ada", { do: "back", lane: MAIN, moment: then }, later());
  assert.deepEqual(files(p), was);
  assert.deepEqual(files(copyOf(p, "dev9")), was);
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  assert.deepEqual(files(p), { "a.py": "one\n" });
  assert.deepEqual(files(p, lane), { "a.py": "one\nfly\nland\n" }, "and the idea still has all of it");
});

test("work that is in the project is always in some step of the logbook, also when a friend had taken it out in the same go", () => {
  const { p } = make("one\ntwo\n"), b = copyOf(p, "dev1");
  save(b, MAIN, new Map([["a.py", utf8("one\nnew\ntwo\n")]]), "Bo", b.view(MAIN).seen, later());
  save(b, MAIN, new Map([["a.py", utf8("one\ntwo\n")]]), "Bo", b.view(MAIN).seen, later());
  const gone = b.view(MAIN).changes.at(-1)!.id;
  together(p, b);
  act(p, "Ada", { do: "off", lane: MAIN, changes: [gone] }, later());
  assert.deepEqual(files(p), { "a.py": "one\nnew\ntwo\n" });
  const [hit] = findIn(p, MAIN, "new"), told = stepsOf(p, MAIN).filter((s) => !s.off).flatMap((s) => s.changes);
  assert.equal(hit.still, true);
  assert.ok(laneOf(hit.change!.split("#")[0]) === MAIN && told.includes(hit.change!));
});

test("what a friend was working on stays, and the logbook says so", () => {
  const { p } = make("def fly():\n    up(1)\n    up(2)\n    up(3)\n\nend()\n"), b = copyOf(p, "dev1");
  write(b, MAIN, "Bo", { "a.py": "def fly():\n    up(1)\n    up(25)\n    up(3)\n\nend()\n" });
  act(p, "Ada", { do: "file-gone", lane: MAIN, name: "a.py" }, later());
  together(p, b);
  for (const q of [p, b]) {
    assert.match(files(q)["a.py"], /up\(25\)/);
    const step = stepsOf(q, MAIN).findLast((s) => s.who === "Ada")!;
    assert.equal(sayFacts(step.facts, "en"), "took away the file a.py, but Bo was working there, so it is still there");
    assert.equal(sayFacts(step.facts, "da"), "fjernede filen a.py, men Bo var i gang der, så det er der stadig");
  }
  // Now she has seen it. Then it is gone, and both steps are true.
  act(p, "Ada", { do: "file-gone", lane: MAIN, name: "a.py" }, later());
  const [first, second] = stepsOf(p, MAIN).filter((s) => s.who === "Ada").slice(-2).map((s) => sayFacts(s.facts, "en"));
  assert.match(first, /still there$/);
  assert.equal(second, "took away the file a.py");
});

test("the third file with one name is called 3, not 2 2", () => {
  const { p } = make(null), b = copyOf(p, "dev2"), c = copyOf(p, "dev1");
  write(p, MAIN, "Ada", { "a.py": "Ada\nis here\n" });
  write(b, MAIN, "Bo", { "a.py": "Bo\nis here\n" });
  write(c, MAIN, "Ida", { "a.py": "Ida\nis here\n" });
  together(p, b);
  // Saved from another program, so that the number is now in its name for good.
  const two = files(p);
  assert.deepEqual(Object.keys(two).sort(), ["a 2.py", "a.py"]);
  write(p, MAIN, "Ada", { ...two, "a 2.py": `${two["a 2.py"]}more\n` });
  for (const f of p.shown(MAIN).things.get(ROOT)!.kids.files) if (p.shown(MAIN).things.get(f)!.props.name === "a 2.py") p.act(MAIN, "Ada", [{ o: "set", id: f, key: "name", to: "a 2.py" }], later());
  together(p, b, c);
  for (const q of [p, b, c]) assert.deepEqual(Object.keys(files(q)).sort(), ["a 2.py", "a 3.py", "a.py"]);
});
