// Somebody makes their own version of a project and offers their changes back.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, offering, utf8 } from "../src/index.ts";
import type { Lane } from "../src/index.ts";

const text = (p: Project, lane = MAIN) => new TextDecoder().decode(p.filesAt(lane).get("a.py"));
const files = (t: string) => new Map([["a.py", utf8(t)]]);

test("an offer arrives as a try-out, can come again, and is kept like any other", () => {
  const home = Project.create(new MemoryStore(), "h1", "Ada", { id: "one", name: "Game", kind: "code", color: "red" }, files("one\ntwo\nthree\n"));
  home.save(MAIN, files("one\ntwo\nthree\nfour\n"), { who: "Ada" });
  const copy = Project.create(new MemoryStore(), "h2", "Bo", { id: "two", name: "Bo's", kind: "code", color: "blue" });
  copy.absorb(home.store.records().filter((r) => !r.startsWith('{"t":"info"')));
  assert.equal(text(copy), text(home));
  // Both go on. Ada's own laptop has been used in both projects under one name.
  copy.save(MAIN, files("BO\none\ntwo\nthree\nfour\n"), { who: "Bo", base: copy.view(MAIN).seen });
  const t = copy.tryOut("Bo", "five");
  copy.save(t.id, files("BO\none\ntwo\nthree\nfour\nfive\n"), { who: "Bo", base: copy.view(t.id).seen });
  copy.keepTryOut("Bo", t.id);
  home.save(MAIN, files("one\nTWO\nthree\nfour\n"), { who: "Ada", base: home.view(MAIN).seen });
  const lane: Lane = { id: "r2", name: "Bo's version", on: MAIN, who: "Bo", when: 1, is: "open" };
  const give = () => { const o = offering(copy, home, lane); return home.absorb(o.records, o.blobs); };
  assert.ok(give() > 0);
  assert.equal(text(home), "one\nTWO\nthree\nfour\n", "nothing changes until it is kept");
  assert.equal(text(home, "r2"), "BO\none\nTWO\nthree\nfour\nfive\n");
  copy.save(MAIN, files("BO\none\ntwo\nthree\nfour\nfive\nsix\n"), { who: "Bo", base: copy.view(MAIN).seen });
  give();
  assert.equal(text(home, "r2"), "BO\none\nTWO\nthree\nfour\nfive\nsix\n");
  home.keepTryOut("Ada", "r2");
  assert.equal(text(home), "BO\none\nTWO\nthree\nfour\nfive\nsix\n");
  // More after it was kept: it waits in the try-out again.
  copy.save(MAIN, files("BO\none\ntwo\nthree\nfour\nfive\nsix\nseven\n"), { who: "Bo", base: copy.view(MAIN).seen });
  give();
  assert.equal(text(home), "BO\none\nTWO\nthree\nfour\nfive\nsix\n");
  assert.equal(text(home, "r2"), "BO\none\nTWO\nthree\nfour\nfive\nsix\nseven\n");
  assert.deepEqual(home.problems, []);
});

test("an offer from a copy made on the very same computer", () => {
  const home = Project.create(new MemoryStore(), "same", "Ada", { id: "one", name: "Game", kind: "code", color: "red" }, files("one\n"));
  const copy = Project.create(new MemoryStore(), "same", "Bo", { id: "two", name: "Bo's", kind: "code", color: "blue" });
  copy.absorb(home.store.records().filter((r) => !r.startsWith('{"t":"info"')));
  copy.save(MAIN, files("one\nBO\n"), { who: "Bo", base: copy.view(MAIN).seen });
  home.save(MAIN, files("ADA\none\n"), { who: "Ada", base: home.view(MAIN).seen });
  const o = offering(copy, home, { id: "r2", name: "x", on: MAIN, who: "Bo", when: 1, is: "open" });
  home.absorb(o.records, o.blobs);
  assert.equal(text(home), "ADA\none\n");
  assert.equal(text(home, "r2"), "ADA\none\nBO\n");
});
