// Taking things back, the way a kid does it: Undo, the switches, Go back, and all of them mixed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, findIn, stepsOf, text, utf8 } from "@git4kids/core";
import type { Seen } from "@git4kids/core";
import { act, laneInfo } from "../src/desk.ts";
import { sayFacts } from "../src/words.ts";

const code = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n";
let now = Date.parse("2026-01-05T09:00:00Z");
const later = (ms = 1000) => (now += ms);

function make(start = code) {
  const p = Project.create(new MemoryStore(), "dev0", "Ada", { id: "x", name: "T", kind: "code", color: "" }, new Map([["a.py", utf8(start)]]), later());
  const read = (lane = MAIN) => text(p.filesAt(lane).get("a.py")!);
  const write = (t: string, lane = MAIN) => p.save(lane, new Map([["a.py", utf8(t)]]), { who: "Ada", base: p.view(lane).seen, when: later() });
  const press = (a: Parameters<typeof act>[2]) => act(p, "Ada", a, later());
  const steps = (lane = MAIN) => stepsOf(p, lane);
  const say = (lane = MAIN) => steps(lane).map((s) => `${s.off ? `(${s.off}) ` : ""}${sayFacts(s.facts, "en")}`);
  return { p, read, write, press, steps, say };
}

test("Undo after Go back brings back exactly what Go back took", () => {
  const { p, read, write, press } = make();
  const at: Seen[] = [];
  for (const w of ["AAA", "BBB", "CCC"]) { write(`${read()}${w}\n`); at.push(p.view(MAIN).seen); press({ do: "star", lane: MAIN, name: w }); }
  const all = read();
  press({ do: "back", lane: MAIN, moment: at[0] });
  assert.equal(read(), `${code}AAA\n`);
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), all);
  press({ do: "redo", lane: MAIN });
  assert.equal(read(), `${code}AAA\n`);
  press({ do: "undo", lane: MAIN });
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), `${code}AAA\nBBB\n`, "and one more takes the last thing that was made");
});

test("Undo after a switch turns that switch back, and nothing else", () => {
  const { read, write, press, steps } = make();
  for (const w of ["AAA", "BBB", "CCC"]) { write(`${read()}${w}\n`); press({ do: "star", lane: MAIN, name: w }); }
  const all = read(), step = steps()[2];
  press({ do: "off", lane: MAIN, changes: step.changes });
  assert.equal(read(), all.replace("BBB\n", ""));
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), all);
  press({ do: "redo", lane: MAIN });
  assert.equal(read(), all.replace("BBB\n", ""));
  press({ do: "on", lane: MAIN, changes: step.changes });
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), all.replace("BBB\n", ""), "switching on can be undone too");
});

test("something undone on the way never comes back with the step's switch", () => {
  const { read, write, press, steps, say } = make();
  write(code.replace("ten\n", "ten\neleven\n"));
  const good = read();
  write("one\neleven\n");
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), good);
  assert.deepEqual(say(), ["made the file a.py", "wrote eleven in a.py"]);
  press({ do: "off", lane: MAIN, changes: steps()[1].changes });
  assert.equal(read(), code);
  press({ do: "on", lane: MAIN, changes: steps()[1].changes });
  assert.equal(read(), good);
});

test("what was undone is still in the logbook, switched off, and can come back", () => {
  const { read, write, press, steps, say } = make();
  write(`${code}lovely\n`);
  press({ do: "undo", lane: MAIN });
  write(`zero\n${code}`);
  assert.deepEqual(say(), ["made the file a.py", "(all) wrote lovely in a.py", "wrote zero in a.py"]);
  press({ do: "on", lane: MAIN, changes: steps()[1].changes });
  assert.equal(read(), `zero\n${code}lovely\n`);
});

test("a step that is switched off still says what it was, and so do the steps after it", () => {
  const { p, write, press, steps, say } = make();
  write(code.replace("five", "FIVE"));
  press({ do: "star", lane: MAIN, name: "one" });
  write(code.replace("five", "FIVE HUNDRED"));
  const told = say();
  assert.deepEqual(told.slice(1), ["changed five to FIVE in a.py", "changed FIVE to FIVE HUNDRED in a.py"]);
  press({ do: "off", lane: MAIN, changes: steps()[1].changes });
  assert.deepEqual(say(), [told[0], `(all) ${told[1]}`, told[2]]);
  press({ do: "off", lane: MAIN, changes: steps()[2].changes });
  assert.deepEqual(say(), [told[0], `(all) ${told[1]}`, `(all) ${told[2]}`]);
  const found = findIn(p, MAIN, "hundred");
  assert.deepEqual(found.map((h) => [h.text, h.still, h.step]), [["FIVE HUNDRED", false, steps()[2].id]]);
  // After something was undone, the next one is told from where it really began.
  press({ do: "on", lane: MAIN, changes: steps().flatMap((s) => s.changes) });
  press({ do: "undo", lane: MAIN });
  assert.equal(say()[2], `(all) ${told[2]}`);
  press({ do: "on", lane: MAIN, changes: steps()[1].changes });
  write(code.replace("five", "5"));
  assert.equal(say().at(-1), "changed FIVE to 5 in a.py");
});

test("two ideas kept, the first one switched off: only the first one goes", () => {
  const { p, read, write, press, steps } = make();
  const keep = (name: string, line: string) => {
    const { lane } = press({ do: "try", lane: MAIN, name });
    write(read(lane!).replace("five\n", `five\n${line}\n`), lane);
    press({ do: "keep", lane: lane! });
    return lane!;
  };
  const first = keep("First", "FIRST IDEA"), second = keep("Second", "SECOND IDEA");
  const both = read();
  assert.ok(both.includes("FIRST") && both.includes("SECOND"));
  const step = steps().find((s) => sayFacts(s.facts, "en").includes("First"))!;
  press({ do: "off", lane: MAIN, changes: step.changes });
  assert.equal(read(), code.replace("five\n", "five\nSECOND IDEA\n"));
  assert.equal(laneInfo(p, first).is, "open", "it is an idea again");
  assert.ok(read(first).includes("FIRST IDEA"));
  assert.equal(laneInfo(p, second).is, "kept");
  press({ do: "on", lane: MAIN, changes: step.changes });
  assert.equal(read(), both, "each in the place it had");
  assert.equal(laneInfo(p, first).is, "kept");
});

test("going back to before an idea was kept opens it again, and Undo puts it back in", () => {
  const { p, read, write, press } = make();
  const before = p.view(MAIN).seen, { lane } = press({ do: "try", lane: MAIN, name: "Idea" });
  write(`${code}IDEA\n`, lane);
  press({ do: "keep", lane: lane! });
  press({ do: "back", lane: MAIN, moment: before });
  assert.equal(read(), code);
  assert.equal(laneInfo(p, lane!).is, "open");
  assert.equal(read(lane), `${code}IDEA\n`, "nothing is missing in it");
  press({ do: "undo", lane: MAIN });
  assert.equal(read(), `${code}IDEA\n`);
  assert.equal(laneInfo(p, lane!).is, "kept");
});

test("switching off the step where somebody went back brings everything back", () => {
  const { p, read, write, press, steps } = make();
  const at = p.view(MAIN).seen;
  write(`${code}AAA\n`);
  press({ do: "back", lane: MAIN, moment: at });
  const step = steps().at(-1)!;
  assert.equal(sayFacts(step.facts, "en"), "went back to an earlier place");
  press({ do: "off", lane: MAIN, changes: step.changes });
  assert.equal(read(), `${code}AAA\n`);
});

test("each place gets a step of its own, and says what was done there", () => {
  const { read, write, press, say } = make();
  write(code.replace("one\n", "one\nprint(1)\n"));
  write(read().replace("print(1)", "print(1, 2)"));
  write(read().replace("nine\n", "nine\nprint(9)\n"));
  write(read().replace("five", "FIVE"));
  assert.deepEqual(say(), ["made the file a.py", "wrote print(1, 2) in a.py", "wrote print(9) in a.py", "changed five to FIVE in a.py"]);
  press({ do: "page", page: { kind: "note", lane: MAIN, text: "because" } });
  write(read().replace("FIVE", "FIVE!"));
  assert.equal(say().length, 5, "what comes after a note is something new");
});

test("one changed line and one new line are not counted twice", () => {
  const { write, say } = make();
  write(code.replace("four\nfive\n", "four and more\nfive\nfive and a half\n"));
  assert.equal(say()[1], "changed four to four and more in a.py and wrote five and a half in a.py");
});

test("an idea can begin at any earlier moment, and the project stays where it is", () => {
  const { p, read, write, press } = make();
  const moments: [Seen, string][] = [[p.view(MAIN).seen, read()]];
  for (const w of ["AAA", "BBB", "CCC"]) { write(`${w}\n${read().replace("five", w)}`); moments.push([p.view(MAIN).seen, read()]); }
  press({ do: "undo", lane: MAIN });
  moments.push([p.view(MAIN).seen, read()]);
  const now = read(), { lane } = press({ do: "try", lane: MAIN, name: "As it was" });
  // Back and forth, the way somebody does who is looking for the step that broke it.
  for (const i of [2, 0, 3, 1, 4, 0]) {
    press({ do: "back", lane: lane!, moment: moments[i][0] });
    assert.equal(read(lane), moments[i][1], `moment ${i}`);
    assert.equal(read(), now);
  }
  write(`${read(lane)}NEW\n`, lane);
  assert.equal(read(lane), `${code}NEW\n`);
  press({ do: "keep", lane: lane! });
  assert.equal(read(), `${code}NEW\n`, "keeping it takes the project there too");
});

test("any mix of undo, redo, switches and going back can be undone step by step to where it began", () => {
  let n = 7;
  const dice = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let round = 0; round < 30; round++) {
    const { p, read, write, press, steps } = make();
    for (let i = 0; i < 6; i++) write(read().replace(/^/, `x${i}\n`));
    const seen = [read()];
    for (let i = 0; i < 12; i++) {
      const all = steps(), s = all[1 + Math.floor(dice() * (all.length - 1))];
      const was = p.latestBy(MAIN, "Ada")?.id;
      if (dice() < 0.4) press({ do: s.off ? "on" : "off", lane: MAIN, changes: s.changes });
      else if (dice() < 0.5) press({ do: "back", lane: MAIN, moment: s.after });
      else write(`${read()}y${round}${i}\n`);
      if (p.latestBy(MAIN, "Ada")?.id !== was) seen.push(read());
    }
    while (seen.length > 1) { assert.equal(read(), seen.pop()); press({ do: "undo", lane: MAIN }); }
    assert.equal(read(), seen[0]);
  }
});
