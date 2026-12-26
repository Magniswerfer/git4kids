// Which version did the program have open? A thing somebody deletes has to stay deleted, and a window that
// has been open since before a friend's work came in must not take that work away.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { MAIN, MemoryStore, Project } from "@git4kids/core";
import { act } from "@git4kids/desk";
import { starter } from "@git4kids/desk/starters";
import { openSb3 } from "@git4kids/core/scratch";
import { packSb3 } from "@git4kids/core/kit";
import { Folder } from "../src/folder.ts";
import { Home } from "../src/home.ts";
import { Shelf } from "../src/shelf.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-open-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
const enc = new TextEncoder();
type Files = Map<string, Uint8Array>;

function kid(files: Files, kind: string) {
  const dir = path.join(root, `c${n++}`), home = new Home(path.join(dir, "data"), path.join(dir, "projects"));
  home.set({ who: "Ada", lang: "en" });
  const shelf = new Shelf(home), p = shelf.create("Ada", "Game", kind, "red", files), id = p.info.id;
  shelf.after(id);
  const at = (name: string, lane = MAIN) => path.join(shelf.folders.get(id)!.get(lane)!.dir, name);
  // A friend at another computer.
  const his = new MemoryStore();
  his.add(p.store.records(), p.store.blobs().map((h) => p.store.blob(h)!));
  const theirs = Project.open(his, "bo");
  const swap = (a: Project, b: Project) => a.absorb(b.store.records(), b.store.blobs().map((h) => b.store.blob(h)!));
  const bo = (name: string, bytes: Uint8Array) => { swap(theirs, p); theirs.save(MAIN, new Map([[name, bytes]]), { who: "Bo", base: theirs.view(MAIN).seen }); swap(p, theirs); shelf.after(id); };
  return { shelf, p, id, at, bo, look: () => shelf.takeIn(id, true) };
}

/** A Scratch window: opens a file, keeps all of it in mind, and writes all of it when it saves. */
class Scratch {
  json: any; files!: Record<string, Uint8Array>; at: string;
  constructor(at: string) { this.at = at; this.open(); }
  open(at = this.at): this { this.at = at; const s = openSb3(new Uint8Array(fs.readFileSync(at)))!; this.json = structuredClone(s.json); this.files = s.files; delete this.files["project.json"]; return this; }
  bytes(): Uint8Array { return packSb3({ ...this.json, meta: { semver: "3.0.0", vm: "5.0.0", agent: "Scratch" } }, this.files); }
  save(at = this.at): this { fs.writeFileSync(at, this.bytes()); return this; }
  add(id: string, words = id): this { this.json.targets[1].blocks[id] = { opcode: "looks_say", next: null, parent: null, inputs: { MESSAGE: [1, [10, words]] }, fields: {}, shadow: false, topLevel: true, x: 300, y: 300 }; return this; }
  del(id: string): this { assert.ok(this.has(id), `${id} is there to be deleted`); delete this.json.targets[1].blocks[id]; return this; }
  has(id: string): boolean { return id in this.json.targets[1].blocks; }
}
const scratch = () => { const files = starter("scratch", "en", "Game"), name = [...files][0][0]; const k = kid(files, "scratch"); return { ...k, name, file: k.at(name), blocks: () => Object.keys(openSb3(k.p.filesAt(MAIN).get(name)!)!.json.targets[1].blocks) }; };

test("Scratch: what is deleted stays deleted, however it came into the project", () => {
  const ways: [string, (k: ReturnType<typeof scratch>) => void][] = [
    ["an idea that was kept", (k) => {
      const { lane } = act(k.p, "Ada", { do: "try", lane: MAIN, name: "Boing" });
      k.shelf.after(k.id);
      new Scratch(k.at(k.name, lane)).add("boing").save();
      k.look();
      act(k.p, "Ada", { do: "keep", lane: lane! });
      k.shelf.after(k.id);
    }],
    ["switched off and on", (k) => {
      new Scratch(k.file).add("boing").save();
      k.look();
      const changes = [k.p.view(MAIN).changes.at(-1)!.id];
      for (const what of ["off", "on"] as const) { act(k.p, "Ada", { do: what, lane: MAIN, changes }); k.shelf.after(k.id); }
    }],
    ["undone and redone", (k) => {
      new Scratch(k.file).add("boing").save();
      k.look();
      for (const what of ["undo", "redo"] as const) { act(k.p, "Ada", { do: what, lane: MAIN }); k.shelf.after(k.id); }
    }],
    ["made by a friend", (k) => k.bo(k.name, new Scratch(k.file).add("boing").bytes())],
  ];
  for (const [how, bring] of ways) for (const more of [false, true]) {
    const k = scratch();
    bring(k);
    assert.ok(k.blocks().includes("boing"), how);
    const s = new Scratch(k.file).del("boing");
    if (more) s.add("mine");
    s.save();
    k.look();
    assert.deepEqual([k.blocks().includes("boing"), k.blocks().includes("mine")], [false, more], `${how}: deleted in the project`);
    assert.equal(new Scratch(k.file).has("boing"), false, `${how}: and in the folder`);
    // The same window goes on, and it is not told anything else.
    s.add("later").save();
    k.look();
    assert.equal(k.blocks().includes("boing"), false, how);
  }
});

test("Scratch: a window from before a friend's work takes nothing away, whatever is saved from it", () => {
  const k = scratch(), old = new Scratch(k.file);
  k.bo(k.name, new Scratch(k.file).add("byBo").bytes());
  old.save();
  k.look();
  assert.ok(k.blocks().includes("byBo"), "saved without having done anything");
  old.add("mine").save();
  k.look();
  k.bo(k.name, new Scratch(k.file).add("byBo2").bytes());
  old.del("mine").add("mine2").save();
  k.look();
  assert.deepEqual(["byBo", "byBo2", "mine", "mine2"].map((b) => k.blocks().includes(b)), [true, true, false, true]);
  assert.ok(new Scratch(k.file).has("byBo2"), "and the folder has all of it");
  // Opened again, all of it can be deleted.
  old.open().del("byBo").del("byBo2").del("mine2").save();
  k.look();
  assert.deepEqual(["byBo", "byBo2", "mine2"].map((b) => k.blocks().includes(b)), [false, false, false]);
});

test("Scratch: the number in the file is no change, and the file is not written again for nothing", () => {
  const k = scratch(), steps = () => k.p.view(MAIN).changes.length, before = steps();
  new Scratch(k.file).save();
  k.look();
  assert.equal(steps(), before, "opened and saved");
  const mark = () => fs.statSync(k.file).mtimeMs, was = mark();
  act(k.p, "Ada", { do: "star", lane: MAIN, name: "Works" });
  k.shelf.after(k.id);
  fs.writeFileSync(k.at("notes.txt"), "hi\n");
  k.look();
  assert.equal(mark(), was);
  assert.equal(openSb3(k.p.filesAt(MAIN).get(k.name)!)!.json.targets[0].videoTransparency, 50, "and it is nowhere in the project");
  assert.notEqual(new Scratch(k.file).json.targets[0].videoTransparency, 50);
});

test("Scratch in the browser: saving again and again, and deleting in between", () => {
  const k = scratch(), downloads = process.env.GIT4KIDS_DOWNLOADS = path.join(path.dirname(k.shelf.home.projects), "Downloads");
  fs.mkdirSync(downloads);
  let t = Date.now() - 100_000, i = 0;
  k.shelf.home.keepLooked({ since: t - 1000, done: [] });
  const shelf = new Shelf(k.shelf.home), p = shelf.get(k.id)!;
  shelf.home.set({ downloads: true });
  const blocks = () => Object.keys(openSb3(p.filesAt(MAIN).get(k.name)!)!.json.targets[1].blocks);
  const save = (s: Scratch) => { const at = path.join(downloads, i ? `Game (${i}).sb3` : "Game.sb3"); i++; s.save(at); t += 5000; fs.utimesSync(at, new Date(t), new Date(t)); shelf.tick(); return at; };
  const s = new Scratch(k.file);
  const first = save(s.add("a1").add("a2").add("a3"));
  save(s.add("b1").add("b2").add("b3"));
  save(s.del("b1").del("b2").del("b3").add("c"));
  assert.deepEqual(["a1", "b1", "b2", "b3", "c"].map((b) => blocks().includes(b)), [true, false, false, false, true]);
  save(s.del("c"));
  assert.equal(blocks().includes("c"), false, "back to exactly what it was once before");
  for (const b of ["d1", "d2", "d3", "e1", "e2", "e3"]) save(s.add(b));
  // The oldest one is opened again by mistake, and worked on.
  save(new Scratch(first).add("f"));
  assert.deepEqual(["a1", "d1", "e3", "f"].map((b) => blocks().includes(b)), [true, true, true, true], "nothing newer goes away");
  shelf.close();
  delete process.env.GIT4KIDS_DOWNLOADS;
});

const code = (t: string) => kid(new Map([["g.js", enc.encode(t)]]), "code");
const say = (p: Project, name = "g.js") => new TextDecoder().decode(p.filesAt(MAIN).get(name));
const start = "let score = 0;\nend();\n", four = 'let score = 0;\nshow("a");\nmusic();\njump(4);\nflyToTheMoon();\nend();\n';

test("code: a friend's new lines are changed or deleted in a program that has seen them", () => {
  const cases: [string, string, string][] = [
    ["another number", "let score = 0;\nlet speed = 5;\nend();\n", "let score = 0;\nlet speed = 8;\nend();\n"],
    ["more words", 'let score = 0;\nshow("omar");\nend();\n', 'let score = 0;\nshow("omar and ida are the best");\nend();\n'],
    ["all of it deleted", four, start],
    ["some of it deleted", four, "let score = 0;\nflyToTheMoon();\nend();\n"],
  ];
  const slow = Folder.soon;
  for (const when of ["at once", "later"]) for (const [what, theirs, mine] of cases) {
    Folder.soon = when === "later" ? -1 : 3000;
    const k = code(start);
    k.bo("g.js", enc.encode(theirs));
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), theirs);
    k.shelf.tick();
    fs.writeFileSync(k.at("g.js"), mine);
    k.look();
    assert.equal(say(k.p), mine, `${what}, read ${when}`);
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), mine);
  }
  Folder.soon = slow;
});

test("code: a program that has not looked since keeps what a friend made", () => {
  for (const [mine, want] of [[start, four], [`${start}mine();\n`, `${four}mine();\n`]]) {
    const k = code(start);
    k.bo("g.js", enc.encode(four));
    fs.writeFileSync(k.at("g.js"), mine);
    k.look();
    assert.equal(say(k.p), want);
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), want);
    // Now it is opened again, and taken away for real.
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), want);
    fs.writeFileSync(k.at("g.js"), mine);
    k.look();
    assert.equal(say(k.p), mine);
  }
});

test("code: switched off and on, or undone and redone, and then deleted", () => {
  for (const [one, two] of [["off", "on"], ["undo", "redo"]] as const) {
    const k = code(start);
    fs.writeFileSync(k.at("g.js"), four);
    k.look();
    const changes = [k.p.view(MAIN).changes.at(-1)!.id];
    for (const what of [one, two]) { act(k.p, "Ada", what === "undo" || what === "redo" ? { do: what, lane: MAIN } : { do: what, lane: MAIN, changes }); k.shelf.after(k.id); }
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), four);
    fs.writeFileSync(k.at("g.js"), start);
    k.look();
    assert.equal(say(k.p), start, `${one} and ${two}`);
    assert.equal(fs.readFileSync(k.at("g.js"), "utf8"), start);
  }
});

test("code: an old window on one file, while another file is saved", () => {
  const k = code(start);
  fs.writeFileSync(k.at("b.js"), "b();\n");
  k.look();
  k.bo("g.js", enc.encode(four));
  for (let i = 0; i < 3; i++) { fs.appendFileSync(k.at("b.js"), `b${i}();\n`); k.look(); }
  fs.writeFileSync(k.at("g.js"), `${start}mine();\n`);
  fs.appendFileSync(k.at("b.js"), "last();\n");
  k.look();
  assert.equal(say(k.p), `${four}mine();\n`);
  assert.equal(say(k.p, "b.js"), "b();\nb0();\nb1();\nb2();\nlast();\n");
  assert.ok(new Set(k.p.view(MAIN).changes.map((c) => c.stream)).size < 4, "and it does not leave a new strand each time");
});

test("Scratch: any order of opening, deleting, saving and a friend's work", () => {
  for (let seed = 1; seed <= Number(process.env.ROUNDS ?? 12); seed++) {
    let r = seed * 7919 + 17, words = 0;
    const dice = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), pick = <T>(l: T[]): T => l[Math.floor(dice() * l.length)];
    const k = scratch(), log: string[] = [], real = new Set<string>();
    const mine = (l: string[]) => l.filter((b) => b.startsWith("w")).sort(), fail = () => `seed ${seed}\n${log.join("\n")}`;
    let s = new Scratch(k.file), has = new Set<string>(), gone = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const d = dice(), here = [...has].filter((b) => s.has(b));
      if (d < 0.3) { const w = `w${words++}`; s.add(w); has.add(w); log.push(`adds ${w}`); }
      else if (d < 0.5) { if (here.length) for (const w of dice() < 0.4 ? here : [pick(here)]) { s.del(w); has.delete(w); gone.add(w); log.push(`deletes ${w}`); } }
      else if (d < 0.65) { const w = `w${words++}`; k.bo(k.name, new Scratch(k.file).add(w).bytes()); real.add(w); log.push(`Bo adds ${w}`); }
      else if (d < 0.75) { s = new Scratch(k.file); has = new Set(mine(Object.keys(s.json.targets[1].blocks))); gone = new Set(); log.push("opens it again"); }
      else if (d < 0.82) {
        const last = k.p.view(MAIN).changes.at(-1)!, n = k.p.view(MAIN).changes.length;
        if (n < 2 || last.ops.some((o) => o.o === "on" || o.o === "off")) continue;
        for (const what of ["off", "on"] as const) { act(k.p, "Ada", { do: what, lane: MAIN, changes: [last.id] }); k.shelf.after(k.id); }
        log.push("switches the last step off and on");
      } else {
        s.save();
        k.look();
        log.push(`saves ${[...has].join()}`);
        for (const w of has) real.add(w);
        for (const w of gone) real.delete(w);
        gone.clear();
      }
      assert.deepEqual(mine(k.blocks()), [...real].sort(), fail());
      assert.deepEqual(mine(Object.keys(new Scratch(k.file).json.targets[1].blocks)), [...real].sort(), `the folder: ${fail()}`);
    }
  }
});
