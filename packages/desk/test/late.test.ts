// Somebody is working in an idea at the very moment a friend keeps it, or puts it away.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, text, utf8 } from "@git4kids/core";
import type { Project } from "@git4kids/core";
import { act, laneInfo, save } from "../src/desk.ts";
import { copyOf, later, make, together } from "./helpers.ts";

const read = (p: Project, lane = MAIN) => text(p.filesAt(lane).get("a.py")!);
const write = (p: Project, lane: string, who: string, s: string, base = p.view(lane).seen) => save(p, lane, new Map([["a.py", utf8(s)]]), who, base, later());
const start = () => { const { p } = make("one\ntwo\nthree\n"), lane = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" }, later()).lane!; write(p, lane, "Ada", "one\ntwo\nthree\nfly\n"); return { p, lane }; };

test("on one page: the friend's window did not know yet that the idea was kept", () => {
  const { p, lane } = start(), before = p.view(lane).seen;
  act(p, "Ada", { do: "keep", lane }, later());
  let r = write(p, lane, "Bo", "BO\none\ntwo\nthree\nfly\n", before);
  assert.equal(read(p), "BO\none\ntwo\nthree\nfly\n");
  r = write(p, lane, "Bo", "BO\none\ntwo\nthree\nfly\nBO\n", r.moment);
  assert.equal(read(p), "BO\none\ntwo\nthree\nfly\nBO\n");
  assert.equal(laneInfo(p, lane).is, "kept");
  assert.deepEqual(read(copyOf(p, "dev9")), read(p));
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  assert.equal(read(p), "one\ntwo\nthree\n", "Undo takes the whole idea out");
  assert.equal(read(p, lane), "BO\none\ntwo\nthree\nfly\nBO\n", "and all of it is in the idea");
  act(p, "Ada", { do: "redo", lane: MAIN }, later());
  assert.equal(read(p), "BO\none\ntwo\nthree\nfly\nBO\n");
});

test("somebody who knows that it was kept and goes on in it, goes on with the idea", () => {
  const { p, lane } = start();
  act(p, "Ada", { do: "keep", lane }, later());
  write(p, lane, "Bo", "one\ntwo\nthree\nfly\nmore\n");
  assert.equal(laneInfo(p, lane).is, "open");
  assert.equal(read(p), "one\ntwo\nthree\nfly\n");
  act(p, "Bo", { do: "keep", lane }, later());
  assert.equal(read(p), "one\ntwo\nthree\nfly\nmore\n");
});

test("on two computers: days of work in an idea that a friend had kept meanwhile", () => {
  const { p, lane } = start(), b = copyOf(p, "dev1");
  act(p, "Ada", { do: "keep", lane }, later());
  write(p, MAIN, "Ada", "ONE\ntwo\nthree\nfly\n");
  for (const s of ["one\ntwo\nthree\nfly\nbo\n", "one\ntwo\nthree\nfly\nbo 1\n", "one\nTWO\nthree\nfly\nbo 1\n"]) write(b, lane, "Bo", s);
  const moment = p.view(MAIN).seen;
  together(p, b);
  for (const q of [p, b, copyOf(p, "dev9")]) { assert.equal(read(q), "ONE\nTWO\nthree\nfly\nbo 1\n"); assert.equal(laneInfo(q, lane).is, "kept"); assert.deepEqual(q.choices(MAIN), []); }
  // Going back to before it came: then it is not there. And forth again.
  act(p, "Ada", { do: "back", lane: MAIN, moment }, later());
  assert.equal(read(p), "ONE\ntwo\nthree\nfly\n");
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  assert.equal(read(p), "ONE\nTWO\nthree\nfly\nbo 1\n");
});

test("on two computers: an idea that was put away while somebody worked in it is still going", () => {
  const { p, lane } = start(), b = copyOf(p, "dev1");
  act(p, "Ada", { do: "aside", lane }, later());
  assert.equal(laneInfo(p, lane).is, "aside");
  write(b, lane, "Bo", "one\ntwo\nthree\nfly\nbo\n");
  together(p, b);
  for (const q of [p, b, copyOf(p, "dev9")]) assert.equal(laneInfo(q, lane).is, "open");
  act(p, "Ada", { do: "aside", lane }, later());
  together(p, b);
  for (const q of [p, b, copyOf(p, "dev9")]) assert.equal(laneInfo(q, lane).is, "aside", "but she can still put it away");
});

test("an idea that was taken out again, worked on, and put back with its switch comes back as it is now", () => {
  const { p, lane } = start();
  act(p, "Ada", { do: "keep", lane }, later());
  const kept = p.view(MAIN).changes.at(-1)!.id;
  act(p, "Ada", { do: "undo", lane: MAIN }, later());
  write(p, lane, "Bo", "one\ntwo\nthree\nfly\nhigh\n");
  assert.equal(read(p), "one\ntwo\nthree\n");
  act(p, "Ada", { do: "on", lane: MAIN, changes: [kept] }, later());
  assert.equal(read(p), "one\ntwo\nthree\nfly\nhigh\n");
  assert.equal(laneInfo(p, lane).is, "kept");
  assert.equal(read(copyOf(p, "dev9")), read(p));
  // What nobody has said yes to yet stays in the idea, and then the idea is not finished.
  act(p, "Bo", { do: "reopen", lane }, later());
  write(p, lane, "Bo", "one\ntwo\nthree\nfly\nhigh\nnot yet\n");
  act(p, "Ada", { do: "off", lane: MAIN, changes: [kept] }, later());
  act(p, "Ada", { do: "on", lane: MAIN, changes: [kept] }, later());
  assert.equal(read(p), "one\ntwo\nthree\nfly\nhigh\n");
  assert.equal(laneInfo(p, lane).is, "open");
});

test("what a save took away can be brought back, and the rest of that save stays", () => {
  const { p } = start(), r = p.save(MAIN, new Map([["a.py", utf8("one\nthree\nmine\n")]]), { who: "Ada", base: p.view(MAIN).seen, when: later() });
  assert.ok(r.is === "saved");
  act(p, "Ada", { do: "bring-back", lane: MAIN, change: r.change.id }, later());
  assert.equal(read(p), "one\ntwo\nthree\nmine\n");
});
