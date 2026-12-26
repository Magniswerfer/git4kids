// A Scratch file from who knows where: which version did it grow from? The quick way of
// finding out has to say exactly what the slow way says.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, MemoryStore, Project, ROOT } from "../src/index.ts";
import { formatFor } from "../src/formats/index.ts";
import { openSb3 } from "../src/formats/scratch.ts";
import { dice, packSb3 } from "../src/kit.ts";
import { scratchEdit } from "./kid.ts";
import { firstGame } from "./month.ts";
import { copyTo, together } from "./helpers.ts";

const game = "Game.sb3";
const edited = (bytes: Uint8Array, d: () => number, i = 0): Uint8Array => {
  const { json, files } = openSb3(bytes)!, { "project.json": _, ...assets } = files;
  scratchEdit(json, assets, d, { ownCorner: 0.3, own: (_n, k) => k % 2 === i });
  return packSb3(json, assets);
};

test("the quick marks are the same as the marks of the written file, all the way through", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const a = Project.create(new MemoryStore(), "a", "Ada", { id: "p", name: "G", kind: "scratch", color: "" }, firstGame()), b = copyTo(a, "b"), d = dice(seed), f = formatFor("scratch");
    for (let n = 0; n < 14; n++) {
      for (const [i, p] of [a, b].entries()) p.save(MAIN, new Map([[game, edited(p.filesAt(MAIN).get(game)!, d, i)]]), { who: "x", base: p.view(MAIN).seen });
      if (n % 3 === 2) together(a, b);
    }
    together(a, b);
    for (const m of a.moments(MAIN)) {
      const shown = a.shownAt(MAIN, m.seen), file = shown.things.get(shown.things.get(ROOT)!.kids.files[0])!;
      assert.deepEqual([...f.marksOf!(file, shown.things)].sort(), [...f.marks(a.filesAt(MAIN, m.seen).get(game)!)].sort());
    }
  }
});

test("a file with no name tag finds its version, old or new, near or far back", () => {
  const p = Project.create(new MemoryStore(), "a", "Ada", { id: "p", name: "G", kind: "scratch", color: "" }, firstGame()), d = dice(3), was: Uint8Array[] = [];
  for (let n = 0; n < 130; n++) {
    const next = edited(p.filesAt(MAIN).get(game)!, d);
    if (p.save(MAIN, new Map([[game, next]]), { who: "Ada", base: p.view(MAIN).seen }).is === "saved") was.push(p.filesAt(MAIN).get(game)!);
  }
  let right = 0;
  for (const back of [1, 5, 30, 60]) if (p.save(MAIN, new Map([[game, was[was.length - 1 - back]]]), { who: "Ada" }).is === "old") right++;
  assert.equal(right, 4, "exact copies are recognised, and nothing is written");
});

test("what is known about the past is forgotten when more of the past turns up", () => {
  const a = Project.create(new MemoryStore(), "a", "Ada", { id: "p", name: "G", kind: "scratch", color: "" }, firstGame()), d = dice(9);
  const late = new MemoryStore();
  for (let n = 0; n < 6; n++) a.save(MAIN, new Map([[game, edited(a.filesAt(MAIN).get(game)!, d)]]), { who: "Ada", base: a.view(MAIN).seen });
  const all = a.store.records(), gap = all.findIndex((r) => r.includes('"n":3,'));
  late.add(all.filter((_, i) => i !== gap), a.store.blobs().map((h) => a.store.blob(h)!));
  const b = Project.open(late, "b"), copy = a.filesAt(MAIN).get(game)!;
  b.grewFrom(MAIN, new Map([[game, copy]]));
  b.absorb([all[gap]]);
  assert.deepEqual(b.filesAt(MAIN).get(game), copy, "everything that had come before the missing piece counts now");
  assert.equal(b.grewFrom(MAIN, new Map([[game, copy]])).exact, true);
});

test("pieces that arrive in any order show the same project at every stop as a fresh start would", () => {
  const a = Project.create(new MemoryStore(), "a", "Ada", { id: "p", name: "G", kind: "scratch", color: "" }, firstGame()), b = copyTo(a, "b"), d = dice(21);
  for (let n = 0; n < 12; n++) {
    for (const [i, p] of [a, b].entries()) p.save(MAIN, new Map([[game, edited(p.filesAt(MAIN).get(game)!, d, i)]]), { who: `kid${i}`, base: p.view(MAIN).seen });
    if (n === 5) { const t = a.tryOut("kid0", "idea"); a.save(t.id, new Map([[game, edited(a.filesAt(t.id).get(game)!, d)]]), { who: "kid0", base: a.view(t.id).seen }); a.keepTryOut("kid0", t.id); }
    if (n === 8) b.undo(MAIN, "kid1");
    if (n % 4 === 3) together(a, b);
  }
  together(a, b);
  const all = a.store.records(), blobs = a.store.blobs().map((h) => a.store.blob(h)!), head = all.filter((r) => !r.startsWith('{"t":"change"')), rest = all.filter((r) => r.startsWith('{"t":"change"'));
  for (let round = 0; round < 8; round++) {
    const mixed = rest.map((r) => [d(), r] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]), had = [...head];
    const c = Project.open((() => { const s = new MemoryStore(); s.add(head, blobs); return s; })(), "c");
    for (let i = 0; i < mixed.length; i += 3) {
      const some = mixed.slice(i, i + 3);
      had.push(...some);
      c.absorb(some);
      const s = new MemoryStore();
      s.add(had, blobs);
      assert.deepEqual(c.filesAt(MAIN).get(game), Project.open(s, "z").filesAt(MAIN).get(game));
    }
    assert.deepEqual(c.filesAt(MAIN).get(game), a.filesAt(MAIN).get(game));
  }
});
