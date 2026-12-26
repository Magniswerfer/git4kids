// What two kids ran into when they simply played with it. Each of these once lost something, or told something untrue.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, findIn, momentAfter, stepsOf, text, utf8 } from "@git4kids/core";
import { compare } from "@git4kids/core/compare";
import { laneInfo, save } from "../src/desk.ts";
import { sayFacts } from "../src/words.ts";
import { code, copyOf, later, make, together } from "./helpers.ts";

test("whoever works on something that was switched off elsewhere, brings it back", () => {
  const { p, press, steps } = make();
  const before = p.view(MAIN).seen;
  press({ do: "undo", lane: MAIN });
  assert.equal(p.filesAt(MAIN).size, 0);
  // An editor that still has the file open saves it, with one line more.
  p.save(MAIN, new Map([["a.py", utf8(`${code}more\n`)]]), { who: "Ada", base: before, when: later() });
  assert.equal(text(p.filesAt(MAIN).get("a.py")!), `${code}more\n`);
  assert.deepEqual(steps().map((s) => s.off), [null, null], "and its switch says so");
  // Now that both have been seen, the switch does what it always does.
  press({ do: "off", lane: MAIN, changes: steps()[0].changes });
  assert.equal(p.filesAt(MAIN).size, 0);
});

test("one undoes a file while the other works on it: it stays, on both computers", () => {
  const { p, press } = make();
  p.save(MAIN, new Map([["b.py", utf8("b1\nb2\n")]]), { who: "Ada", base: p.view(MAIN).seen, when: later() });
  const bo = copyOf(p, "dev1");
  press({ do: "undo", lane: MAIN });
  assert.equal(p.filesAt(MAIN).has("b.py"), false);
  bo.save(MAIN, new Map([["b.py", utf8("b1\nBO\nb2\n")]]), { who: "Bo", base: bo.view(MAIN).seen, when: later() });
  together(p, bo);
  for (const x of [p, bo]) assert.equal(text(x.filesAt(MAIN).get("b.py")!), "b1\nBO\nb2\n");
  // Undoing it again, with Bo's work in sight, does take it away.
  press({ do: "undo", lane: MAIN });
  assert.equal(p.filesAt(MAIN).has("b.py"), false);
});

test("a kept idea that is taken out while the other works on it stays in", () => {
  const { p, press, read, write } = make();
  const { lane } = press({ do: "try", lane: MAIN, name: "Idea" });
  write(`${code}IDEA\n`, lane);
  press({ do: "keep", lane: lane! });
  const bo = copyOf(p, "dev1");
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), code);
  bo.save(MAIN, new Map([["a.py", utf8(`${code}IDEA by Bo\n`)]]), { who: "Bo", base: bo.view(MAIN).seen, when: later() });
  together(p, bo);
  assert.equal(read(), `${code}IDEA by Bo\n`);
  assert.equal(text(bo.filesAt(MAIN).get("a.py")!), read());
});

test("getting a file back brings back everything that was in it", () => {
  const { p, press, write, read, steps, say } = make();
  write(`${code}mine 1\nmine 2\n`);
  const all = read();
  press({ do: "file-gone", lane: MAIN, name: "a.py" });
  assert.equal(p.filesAt(MAIN).size, 0);
  assert.deepEqual(say(), ["made the file a.py", "wrote 2 lines in a.py", "took away the file a.py"]);
  press({ do: "off", lane: MAIN, changes: steps()[2].changes });
  assert.equal(read(), all);
});

test("a line that was undone, and the next one, are both in the logbook", () => {
  for (const how of ["undo", "off"] as const) {
    const { p, press, write, read, steps, say } = make();
    write(`${code}s1\n`);
    say();
    if (how === "undo") press({ do: "undo", lane: MAIN });
    else press({ do: "off", lane: MAIN, changes: steps()[1].changes });
    say();
    write(`${read()}s2\n`);
    assert.deepEqual(say(), ["made the file a.py", "(all) wrote s1 in a.py", "wrote s2 in a.py"], how);
    write(`${read()}s3\n`);
    assert.deepEqual(say(), ["made the file a.py", "(all) wrote s1 in a.py", "wrote 2 lines in a.py"], how);
    assert.equal(findIn(p, MAIN, "s3").length, 1);
    press({ do: "on", lane: MAIN, changes: steps()[1].changes });
    assert.equal(read().includes("s1"), true);
  }
});

test("lines that were written and taken away again minutes later are still in the logbook", () => {
  const { press, write, read, steps, say } = make();
  write(`${code}first try\n`);
  write(`${code}first try\nsecond try\n`);
  write(code, MAIN, 90_000);
  assert.deepEqual(say(), ["made the file a.py", "wrote 2 lines in a.py", "deleted 2 lines in a.py"]);
  press({ do: "off", lane: MAIN, changes: steps()[2].changes });
  assert.equal(read(), `${code}first try\nsecond try\n`);
});

test("typing something and rubbing it out at once is not worth a line in the logbook", () => {
  const { write, say } = make();
  write(`${code}oop\n`);
  write(code);
  write(`${code}good\n`);
  assert.deepEqual(say(), ["made the file a.py", "wrote good in a.py"]);
});

test("whatever was ever there can be found, and brought back from where it was found", () => {
  const { p, press, write, read } = make();
  write(`${code}oops\n`);
  write(code);
  const [hit] = findIn(p, MAIN, "oops");
  assert.equal(hit.still, false);
  press({ do: "again", lane: MAIN, change: hit.change!, thing: hit.thing! });
  assert.equal(read(), `${code}oops\n`);
  write(`${code}score = 12345\n`);
  write(`${code}score = 7\n`);
  const old = findIn(p, MAIN, "12345")[0];
  assert.equal(old.still, false);
  press({ do: "again", lane: MAIN, change: old.change!, thing: old.thing! });
  assert.equal(read(), `${code}score = 12345\n`);
  // Also when the whole file is gone, or was undone.
  press({ do: "file-gone", lane: MAIN, name: "a.py" });
  const three = findIn(p, MAIN, "three")[0];
  press({ do: "again", lane: MAIN, change: three.change!, thing: three.thing! });
  assert.match(read(), /three/);
  assert.equal(findIn(p, MAIN, "three")[0].still, true);
});

test("an idea keeps what was tried in it, also when the project changes the same line later", () => {
  const { read, write, press } = make("guess = 5\nprint(guess)\n");
  const { lane } = press({ do: "try", lane: MAIN, name: "Hundred" });
  write("guess = 100\nprint(guess)\n", lane);
  write("guess = 200\nprint(guess)\n");
  assert.equal(read(lane), "guess = 100\nprint(guess)\n");
  assert.equal(read(), "guess = 200\nprint(guess)\n");
  press({ do: "keep", lane: lane! });
  assert.equal(read(), "guess = 100\nprint(guess)\n", "what you see in the idea is what you get");
  write("guess = 300\nprint(guess)\n");
  assert.equal(read(), "guess = 300\nprint(guess)\n");
  press({ do: "undo", lane: MAIN });
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), "guess = 200\nprint(guess)\n");
});

test("the same function made both in an idea and in the project: the idea shows its own", () => {
  const { read, write, press } = make("x = 1\n");
  const { lane } = press({ do: "try", lane: MAIN, name: "Jump" });
  write("x = 1\ndef jump():\n    up(10)\n", lane);
  write("x = 1\ndef jump():\n    up(99)\n");
  assert.match(read(lane), /up\(10\)/);
  assert.doesNotMatch(read(lane), /up\(99\)/);
  press({ do: "keep", lane: lane! });
  assert.match(read(), /up\(10\)/);
  assert.doesNotMatch(read(), /up\(99\)/);
});

test("Undo after Keep it: the project is exactly what it was, also when the idea began somewhere earlier", () => {
  const { p, read, write, press } = make();
  const at = p.view(MAIN).seen;
  for (const w of ["AAA", "BBB", "CCC"]) { write(`${read()}${w}\n`); press({ do: "star", lane: MAIN, name: w }); }
  const all = read(), { lane } = press({ do: "try", lane: MAIN, name: "From the start" });
  press({ do: "back", lane: lane!, moment: at });
  write(`${read(lane)}IDEA\n`, lane);
  for (const like of [false, true]) {
    press({ do: "keep", lane: lane!, like });
    const kept = read();
    assert.equal(kept, like ? `${code}IDEA\n` : `${code}IDEA\nAAA\nBBB\nCCC\n`, "what has been made since stays, unless somebody says otherwise");
    press({ do: "undo", lane: MAIN });
    assert.equal(read(), all);
    assert.equal(read(lane), `${code}IDEA\n`);
    assert.equal(laneInfo(p, lane!).is, "open");
    press({ do: "redo", lane: MAIN });
    assert.equal(read(), kept);
    press({ do: "undo", lane: MAIN });
  }
});

test("Keeping an idea that began earlier: what the idea took out of itself stays out", () => {
  const { p, read, write, press } = make(), at = p.view(MAIN).seen;
  write(`${code}LATER\n`);
  const { lane } = press({ do: "try", lane: MAIN, name: "Earlier" });
  press({ do: "back", lane: lane!, moment: at });
  write(`${code}GOOD\n`, lane);
  const good = p.view(lane!).seen;
  write(`${code}GOOD\nBAD\n`, lane);
  press({ do: "back", lane: lane!, moment: good });
  assert.equal(read(lane), `${code}GOOD\n`);
  assert.equal(laneInfo(p, lane!).without, 1);
  press({ do: "keep", lane: lane! });
  assert.equal(read(), `${code}GOOD\nLATER\n`);
});

test("Redo goes the whole way back through everything that Undo took", () => {
  for (const how of ["off", "back"] as const) {
    const { p, read, write, press, steps } = make();
    const at = p.view(MAIN).seen;
    write(`${code}AAA\n`);
    if (how === "off") press({ do: "off", lane: MAIN, changes: steps()[1].changes });
    else press({ do: "back", lane: MAIN, moment: at });
    assert.equal(read(), code);
    press({ do: "undo", lane: MAIN });
    press({ do: "undo", lane: MAIN });
    assert.equal(read(), code);
    press({ do: "redo", lane: MAIN });
    assert.equal(read(), `${code}AAA\n`);
    press({ do: "redo", lane: MAIN });
    assert.equal(read(), code, how);
    assert.equal(steps()[1].off, "all");
    assert.equal(p.undone(MAIN, "Ada"), null);
    press({ do: "undo", lane: MAIN });
    assert.equal(read(), `${code}AAA\n`, "and Undo still works after that");
  }
});

test("any walk through Undo and Redo ends where it should", () => {
  let n = 11;
  const dice = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let round = 0; round < 30; round++) {
    const { p, read, write, press, steps } = make();
    const all = [read()];
    for (let i = 0; i < 10; i++) {
      const s = steps(), pick = s[1 + Math.floor(dice() * (s.length - 1))], was = p.latestBy(MAIN, "Ada")?.id;
      if (pick && dice() < 0.35) press({ do: pick.off ? "on" : "off", lane: MAIN, changes: pick.changes });
      else if (pick && dice() < 0.3) press({ do: "back", lane: MAIN, moment: pick.after });
      else write(`${read()}y${round}-${i}\n`);
      if (p.latestBy(MAIN, "Ada")?.id !== was) all.push(read());
    }
    let at = all.length - 1;
    for (let i = 0; i < 30; i++) {
      const down = dice() < 0.5;
      if (down && at > 0) { press({ do: "undo", lane: MAIN }); at--; }
      else if (!down && at < all.length - 1) { press({ do: "redo", lane: MAIN }); at++; }
      assert.equal(read(), all[at], `round ${round}, press ${i}`);
    }
  }
});

test("a note that was taken out can be found, and Undo puts it back", () => {
  const { p, read, write, press } = make();
  write(`${code}AAA\n`);
  const { page } = press({ do: "page", page: { kind: "note", lane: MAIN, text: "I chose a loop because it is shorter" } });
  press({ do: "page", page: { kind: "note", lane: MAIN, id: page!, text: "I chose a loop" } });
  assert.equal(findIn(p, MAIN, "shorter")[0]?.page, page, "the old words are still there");
  press({ do: "page-gone", page: page! });
  assert.equal(findIn(p, MAIN, "loop").length > 0, true);
  press({ do: "undo", lane: MAIN });
  assert.equal(p.pages.get(page!)!.removed ?? false, false);
  assert.equal(p.pages.get(page!)!.text, "I chose a loop");
  assert.equal(read(), `${code}AAA\n`, "the code is left alone");
  press({ do: "undo", lane: MAIN });
  assert.equal(p.pages.get(page!)!.text, "I chose a loop because it is shorter");
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), code, "and only then the code");
  assert.equal(p.pages.get(page!)!.removed ?? false, false, "writing a note is not undone by the button for the project");
});

test("somebody else's note is not mine to undo", () => {
  const { p, read, write, press } = make();
  write(`${code}AAA\n`);
  const bo = copyOf(p, "dev1");
  const note = bo.addPage({ kind: "note", who: "Bo", lane: MAIN, text: "by Bo", when: later() });
  bo.removePage("Bo", note.id);
  together(p, bo);
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), code);
  assert.equal(p.pages.get(note.id)!.removed, true);
});

test("a kept idea shows what it brought", () => {
  const { p, steps, write, press } = make();
  const { lane } = press({ do: "try", lane: MAIN, name: "Idea" });
  write(`${code}IDEA\n`, lane);
  press({ do: "keep", lane: lane! });
  const s = steps().at(-1)!;
  assert.match(sayFacts(s.facts, "en"), /kept the idea Idea/);
  const parts = compare(p.shownAt(MAIN, s.before), p.shownAt(MAIN, s.after), "en");
  assert.match(JSON.stringify(parts), /IDEA/);
  assert.equal(text(p.filesAt(MAIN, momentAfter(p.change(s.id)!)).get("a.py")!), `${code}IDEA\n`);
});

test("two files with one name: taking one away is told as just that", () => {
  const { p } = make();
  const bo = copyOf(p, "dev1");
  p.save(MAIN, new Map([["helper.py", utf8("by_ada = 1\nprint(by_ada)\n")]]), { who: "Ada", base: p.view(MAIN).seen, when: later() });
  bo.save(MAIN, new Map([["helper.py", utf8("other = 'bo'\nrun(other)\n")]]), { who: "Bo", base: bo.view(MAIN).seen, when: later() });
  together(p, bo);
  assert.deepEqual([...bo.filesAt(MAIN).keys()], ["a.py", "helper.py", "helper 2.py"]);
  const files = bo.filesAt(MAIN);
  files.delete("helper.py");
  bo.save(MAIN, files, { who: "Bo", base: bo.view(MAIN).seen, whole: true, when: later() });
  assert.deepEqual([...bo.filesAt(MAIN).keys()], ["a.py", "helper 2.py"]);
  assert.equal(sayFacts(stepsOf(bo, MAIN).at(-1)!.facts, "en"), "took away the file helper.py");
});

test("before something is switched off, it is known what goes with it", () => {
  const { read, write, press, steps } = make();
  write(`${code}def jump():\n    up(10)\n`);
  press({ do: "star", lane: MAIN, name: "A" });
  write(read().replace("up(10)", "up(20)"));
  press({ do: "star", lane: MAIN, name: "B" });
  write(`zero\n${read()}`);
  const [made, jump, higher, zero] = steps();
  assert.deepEqual(made.holds, [jump.id, higher.id, zero.id], "the file holds everything in it");
  assert.deepEqual(jump.holds, [higher.id]);
  assert.equal(zero.holds, undefined);
  press({ do: "off", lane: MAIN, changes: jump.changes });
  assert.equal(steps()[2].under, jump.id, "it is on, but not on show");
  assert.equal(steps()[3].under, undefined);
  press({ do: "on", lane: MAIN, changes: jump.changes });
  assert.equal(steps()[2].under, undefined);
});

test("a file that gets a new name keeps its ending", () => {
  const { p, press } = make();
  press({ do: "file-name", lane: MAIN, name: "a.py", to: "my game" });
  assert.deepEqual([...p.filesAt(MAIN).keys()], ["my game.py"]);
  press({ do: "file-name", lane: MAIN, name: "my game.py", to: "notes.txt" });
  assert.deepEqual([...p.filesAt(MAIN).keys()], ["notes.txt"]);
});

test("what comes back is not told as if it was made just now", () => {
  const { p, read, write, press, say } = make("def hop():\n    jump = 1\n");
  press({ do: "file-gone", lane: MAIN, name: "a.py" });
  const hit = findIn(p, MAIN, "jump")[0];
  press({ do: "again", lane: MAIN, change: hit.change!, thing: hit.thing! });
  assert.equal(read(), "def hop():\n    jump = 1\n");
  assert.equal(say().at(-1), "got the file a.py back");
  assert.equal(sayFacts(stepsOf(p, MAIN).at(-1)!.facts, "da"), "fik filen a.py tilbage");
  write(`${read()}hop()\n`, MAIN, 11 * 60_000);
  write(read().replace("    jump = 1\n", ""), MAIN, 11 * 60_000);
  assert.equal(say().at(-1), "deleted “jump = 1” in a.py");
  const line = findIn(p, MAIN, "jump").find((h) => !h.still)!;
  press({ do: "again", lane: MAIN, change: line.change!, thing: line.thing! });
  assert.match(say().at(-1)!, /got “jump = 1” back in a\.py/);
});

test("a new file begins with nothing in it", () => {
  const { p } = make();
  const put = (t: string, base = p.view(MAIN).seen, who = "Ada") => save(p, MAIN, new Map([["b.py", utf8(t)]]), who, base, later());
  put("");
  const empty = p.view(MAIN).seen, now = () => text(p.filesAt(MAIN).get("b.py")!);
  assert.equal(now(), "");
  put("mine = 1", empty);
  put("yours = 2\n", empty, "Bo");
  assert.match(now(), /mine = 1/);
  assert.match(now(), /yours = 2/);
});
