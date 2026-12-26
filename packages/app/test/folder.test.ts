// An ordinary folder and a pile, kept in step. Whatever a program does in the folder, nothing may get lost.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { MAIN, Project } from "@git4kids/core";
import { FileStore } from "@git4kids/core/node";
import { act } from "@git4kids/desk";
import { starter } from "@git4kids/desk/starters";
import { openSb3 } from "@git4kids/core/scratch";
import { packSb3 } from "@git4kids/core/kit";
import { Home } from "../src/home.ts";
import { Shelf } from "../src/shelf.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-app-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;

function computer(): { shelf: Shelf; home: Home; dir: string } {
  const dir = path.join(root, `c${n++}`);
  const home = new Home(path.join(dir, "data"), path.join(dir, "projects"));
  home.set({ who: "Ada", lang: "en" });
  return { shelf: new Shelf(home), home, dir };
}
const enc = new TextEncoder();
const make = (s: Shelf, files: Record<string, string>): { p: Project; dir: string; id: string } => {
  const p = s.create("Ada", "Game", "code", "red", new Map(Object.entries(files).map(([k, v]) => [k, enc.encode(v)])));
  s.after(p.info.id);
  return { p, id: p.info.id, dir: s.folders.get(p.info.id)!.get(MAIN)!.dir };
};
const say = (p: Project, name: string, lane = MAIN) => new TextDecoder().decode(p.filesAt(lane).get(name));

test("saving in the folder is kept; changes in the project show up in the folder", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n" });
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "one\n");
  fs.writeFileSync(path.join(dir, "a.py"), "one\ntwo\n");
  fs.mkdirSync(path.join(dir, "pics"));
  fs.writeFileSync(path.join(dir, "pics", "b.txt"), "hi");
  shelf.takeIn(id, true);
  assert.equal(say(p, "a.py"), "one\ntwo\n");
  assert.equal(say(p, "pics/b.txt"), "hi");
  act(p, "Ada", { do: "undo", lane: MAIN });
  shelf.after(id);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "one\n");
  assert.equal(fs.existsSync(path.join(dir, "pics", "b.txt")), false);
});

test("a program that still has the old version open does not undo a friend's work", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\ntwo\nthree\n" });
  fs.writeFileSync(path.join(dir, "a.py"), "one\ntwo\nthree\nfour\n");
  shelf.takeIn(id, true);
  p.save(MAIN, new Map([["a.py", enc.encode("BO\none\ntwo\nthree\nfour\n")]]), { who: "Bo", base: p.view(MAIN).seen });
  shelf.after(id);
  assert.match(fs.readFileSync(path.join(dir, "a.py"), "utf8"), /^BO/);
  // The editor never noticed, and saves what it has.
  fs.writeFileSync(path.join(dir, "a.py"), "one\ntwo\nthree\nfour\nfive\n");
  shelf.takeIn(id, true);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "BO\none\ntwo\nthree\nfour\nfive\n");
  // And taking back what you just wrote yourself is a real change, not an old copy.
  fs.writeFileSync(path.join(dir, "a.py"), "BO\none\ntwo\nthree\nfour\n");
  shelf.takeIn(id, true);
  assert.equal(say(p, "a.py"), "BO\none\ntwo\nthree\nfour\n");
});

test("a save in the very moment the file is being replaced is not lost", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n" });
  p.save(MAIN, new Map([["a.py", enc.encode("one\nBO\n")]]), { who: "Bo", base: p.view(MAIN).seen });
  // Not noticed yet by anyone when the folder is about to be updated:
  fs.writeFileSync(path.join(dir, "a.py"), "ADA\none\n");
  const f = shelf.folders.get(id)!.get(MAIN)!;
  assert.deepEqual(f.push(), [], "refuses to write over something it has not read");
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "ADA\none\n");
  shelf.takeIn(id, true);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "ADA\none\nBO\n");
  assert.deepEqual(fs.readdirSync(dir), ["a.py"], "nothing left lying about");
});

test("power cut in the middle of a swap: the file comes back", () => {
  const { shelf, home } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n" });
  shelf.close();
  fs.renameSync(path.join(dir, "a.py"), path.join(dir, ".g4k-old-01234567-a.py"));
  fs.writeFileSync(path.join(dir, ".g4k-new-01234567"), "half");
  const again = new Shelf(home);
  again.after(id);
  assert.deepEqual(fs.readdirSync(dir), ["a.py"]);
  assert.equal(say(again.get(id)!, "a.py"), "one\n");
  void p;
});

test("the whole folder disappears: the project does not, and the folder comes back", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n", "b.py": "two\n" });
  fs.rmSync(dir, { recursive: true });
  shelf.takeIn(id, true);
  assert.equal(p.filesAt(MAIN).size, 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["a.py", "b.py"]);
  // One file taken away on purpose is taken away. It can still be brought back.
  fs.rmSync(path.join(dir, "b.py"));
  const later = Date.now() + 60_000;
  const f = shelf.folders.get(id)!.get(MAIN)!;
  assert.equal(f.pull("Ada", later), null, "waits a little: many programs save by removing and writing again");
  f.pull("Ada", later + 3000);
  assert.deepEqual([...p.filesAt(MAIN).keys()], ["a.py"]);
  act(p, "Ada", { do: "undo", lane: MAIN });
  assert.deepEqual([...p.filesAt(MAIN).keys()].sort(), ["a.py", "b.py"]);
});

test("a try-out has a folder of its own and follows the project", () => {
  const { shelf, home } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\ntwo\nthree\n" });
  const { lane } = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly: high/low?" });
  shelf.after(id);
  const there = shelf.folders.get(id)!.get(lane!)!.dir;
  assert.equal(path.dirname(there), home.projects);
  fs.writeFileSync(path.join(there, "a.py"), "one\ntwo\nthree\nfly\n");
  fs.writeFileSync(path.join(dir, "a.py"), "ONE\ntwo\nthree\n");
  shelf.takeIn(id, true);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "ONE\ntwo\nthree\n");
  assert.equal(fs.readFileSync(path.join(there, "a.py"), "utf8"), "ONE\ntwo\nthree\nfly\n");
  act(p, "Ada", { do: "keep", lane: lane! });
  shelf.after(id);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "ONE\ntwo\nthree\nfly\n");
  assert.equal(fs.existsSync(there), false, "tidied away once it is all in the project");
});

test("half a Scratch file is not taken for a new version", () => {
  const { shelf } = computer();
  const files = starter("scratch", "da"), [name, bytes] = [...files][0];
  const p = shelf.create("Ada", "Krabbe", "scratch", "red", files), id = p.info.id;
  shelf.after(id);
  const f = shelf.folders.get(id)!.get(MAIN)!, at = path.join(f.dir, name), moments = p.moments(MAIN).length;
  fs.writeFileSync(at, bytes.subarray(0, 900));
  shelf.takeIn(id, true);
  assert.equal(p.moments(MAIN).length, moments);
  assert.equal(f.trouble, `unreadable:${name}`);
  const { json, files: assets } = openSb3(bytes)!;
  json.targets[1].name = "Krebs";
  delete assets["project.json"];
  fs.writeFileSync(at, packSb3(json, assets));
  shelf.takeIn(id, true);
  assert.equal(f.trouble, null);
  assert.equal(openSb3(p.filesAt(MAIN).get(name)!)!.json.targets[1].name, "Krebs");
});

test("Scratch in the browser: saves in Downloads find their own way home", () => {
  const { shelf, home, dir } = computer();
  process.env.GIT4KIDS_DOWNLOADS = path.join(dir, "Downloads");
  fs.mkdirSync(process.env.GIT4KIDS_DOWNLOADS);
  home.set({ downloads: true });
  const files = starter("scratch", "en"), [name, bytes] = [...files][0];
  const p = shelf.create("Ada", "Crab", "scratch", "red", files);
  const { json, files: assets } = openSb3(bytes)!;
  delete assets["project.json"];
  json.targets[1].x = 77;
  json.targets[1].name = "Crabby";
  const at = path.join(process.env.GIT4KIDS_DOWNLOADS, "Crab (3).sb3");
  fs.writeFileSync(at, packSb3(json, assets));
  const old = new Date(Date.now() - 5000);
  fs.utimesSync(at, old, old);
  shelf.tick();
  assert.equal(openSb3(p.filesAt(MAIN).get(name)!)!.json.targets[1].name, "Crabby");
  assert.ok(fs.existsSync(at), "the download itself is left alone");
  delete process.env.GIT4KIDS_DOWNLOADS;
});

test("two games that began the same way: the friend's one is not taken for mine", () => {
  const { shelf, home, dir } = computer();
  const downloads = process.env.GIT4KIDS_DOWNLOADS = path.join(dir, "Downloads");
  fs.mkdirSync(downloads);
  home.set({ downloads: true });
  const files = starter("scratch", "en", "Pirate"), [name, bytes] = [...files][0];
  const p = shelf.create("Ada", "Pirate", "scratch", "red", files);
  const say = (json: any, id: string, words: string) => { json.targets[1].blocks[id] = { opcode: "looks_say", next: null, parent: null, inputs: { MESSAGE: [1, [10, words]] }, fields: {}, shadow: false, topLevel: true, x: 300, y: 300 }; };
  const save = (at: string, from: Uint8Array, id: string, words: string): Uint8Array => {
    const { json, files: assets } = openSb3(from)!;
    delete assets["project.json"];
    say(json, id, words);
    const b = packSb3(json, assets);
    fs.writeFileSync(at, b);
    fs.utimesSync(at, new Date(Date.now() - 5000), new Date(Date.now() - 5000));
    return b;
  };
  const words = () => JSON.stringify(openSb3(p.filesAt(MAIN).get(name)!)!.json.targets[1].blocks);
  const heard: string[] = [];
  shelf.tell = (n) => heard.push(n.what);

  const mine = save(path.join(downloads, "Pirate.sb3"), bytes, "myOwnBlockNumberOne1", "mine");
  shelf.tick();
  assert.match(words(), /mine/, "the first save is known by its name");
  save(path.join(downloads, "Bos pirate game.sb3"), bytes, "blockThatBoMadeHere1", "by Bo");
  const before = p.view(MAIN).seen;
  shelf.tick();
  assert.deepEqual(p.view(MAIN).seen, before, "nothing is done to my game");
  assert.deepEqual(shelf.found().map((f) => [f.file, f.name]), [["Bos pirate game.sb3", "Pirate"]]);
  assert.ok(heard.includes("found"));
  shelf.tick();
  assert.equal(shelf.found().length, 1, "asked once");
  // The same name does not help, once there is something of my own in the project.
  save(path.join(downloads, "Pirate (1).sb3"), bytes, "blockThatCleoMadeToo", "by Cleo");
  shelf.tick();
  assert.deepEqual(p.view(MAIN).seen, before);
  // But whatever holds something I made is mine, whatever it is called.
  save(path.join(downloads, "FINAL final.sb3"), mine, "myOwnBlockNumberTwo2", "more of mine");
  shelf.tick();
  assert.match(words(), /more of mine/);

  const [bo, cleo] = shelf.found();
  const own = shelf.settle(bo.id, "own", (n, b) => shelf.create("Ada", n.replace(".sb3", ""), "scratch", "blue", new Map([[n, b]])));
  assert.equal(shelf.get(own!)!.info.name, "Bos pirate game");
  assert.doesNotMatch(words(), /by Bo/);
  shelf.settle(cleo.id, "here", () => { throw new Error("no"); });
  assert.match(words(), /by Cleo/);
  assert.match(words(), /more of mine/, "and nothing of mine makes way for it");
  assert.equal(shelf.found().length, 0);
  delete process.env.GIT4KIDS_DOWNLOADS;
});

test("saved from Scratch in the browser while git4kids was closed", () => {
  const { shelf, home, dir } = computer();
  const downloads = process.env.GIT4KIDS_DOWNLOADS = path.join(dir, "Downloads");
  fs.mkdirSync(downloads);
  const files = starter("scratch", "en", "Pirate"), [name, bytes] = [...files][0];
  const id = shelf.create("Ada", "Pirate", "scratch", "red", files).info.id;
  shelf.tick();
  shelf.close();
  const put = (file: string, x: number, ago: number) => {
    const { json, files: assets } = openSb3(bytes)!;
    delete assets["project.json"];
    json.targets[1].blocks.somethingOfMyOwn1234 = { opcode: "motion_movesteps", next: null, parent: null, inputs: { STEPS: [1, [4, String(x)]] }, fields: {}, shadow: false, topLevel: true, x: 300, y: 300 };
    const at = path.join(downloads, file);
    fs.writeFileSync(at, packSb3(json, assets));
    fs.utimesSync(at, new Date(Date.now() - ago), new Date(Date.now() - ago));
  };
  const hour = 3_600_000;
  home.keepLooked({ since: Date.now() - 50 * hour, done: [] });
  put("Pirate (1).sb3", 22, 20 * hour);
  put("Pirate.sb3", 11, 40 * hour);
  put("Pirate (long ago).sb3", 5, 60 * hour);
  const steps = (s: Shelf) => JSON.stringify(openSb3(s.get(id)!.filesAt(MAIN).get(name)!)!.json.targets[1].blocks.somethingOfMyOwn1234?.inputs.STEPS[1][1]);
  const again = new Shelf(home);
  again.tick();
  assert.equal(steps(again), '"22"', "both are in, and the newest is the one on show");
  const n = again.get(id)!.view(MAIN).changes.length;
  assert.equal(n, 3);
  again.close();
  const third = new Shelf(home);
  third.tick();
  assert.equal(third.get(id)!.view(MAIN).changes.length, n, "and never twice");
  third.close();
  delete process.env.GIT4KIDS_DOWNLOADS;
});

test("undone in the project, but still open in Thonny: saving it there keeps it, all of it", () => {
  for (const more of ["", "print('more')\n"]) {
    const { shelf } = computer();
    const { p, dir, id } = make(shelf, { "guess.py": "import random\n" });
    const at = path.join(dir, "guess.py");
    for (const t of ["import random\na = 1\n", "import random\na = 1\nb = 2\n"]) { fs.writeFileSync(at, t); shelf.takeIn(id, true); }
    for (let i = 0; i < 3; i++) act(p, "Ada", { do: "undo", lane: MAIN });
    shelf.after(id);
    assert.equal(fs.existsSync(at), false);
    const text = `import random\na = 1\nb = 2\n${more}`;
    fs.writeFileSync(at, text);
    shelf.takeIn(id, true);
    assert.equal(fs.existsSync(at) && fs.readFileSync(at, "utf8"), text);
    assert.equal(say(p, "guess.py"), text);
    shelf.takeIn(id, true);
    assert.equal(fs.readFileSync(at, "utf8"), text, "and it stays");
    // Taking it away on the page is still possible.
    act(p, "Ada", { do: "file-gone", lane: MAIN, name: "guess.py" });
    shelf.after(id);
    shelf.takeIn(id, true);
    assert.equal(fs.existsSync(at), false);
  }
});

test("Thonny has had it open since long ago, while a lot was written on the page", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "start = 1\n" });
  const at = path.join(dir, "a.py");
  const write = (t: string) => { p.save(MAIN, new Map([["a.py", enc.encode(t)]]), { who: "Ada", base: p.view(MAIN).seen }); shelf.after(id); };
  write(`${say(p, "a.py")}early = 2\n`);
  const early = p.view(MAIN).changes.at(-1)!.id;
  const opened = fs.readFileSync(at, "utf8");
  for (let i = 0; i < 12; i++) write(`${say(p, "a.py")}late${i} = ${i}\n`);
  act(p, "Ada", { do: "off", lane: MAIN, changes: [early] });
  shelf.after(id);
  const now = say(p, "a.py");
  assert.doesNotMatch(now, /early/);
  fs.writeFileSync(at, `${opened}thonny = 3\n`);
  shelf.takeIn(id, true);
  const got = say(p, "a.py");
  for (let i = 0; i < 12; i++) assert.match(got, new RegExp(`late${i} =`), "what was written on the page stays");
  assert.match(got, /thonny = 3/);
  assert.doesNotMatch(got, /early/, "and what was switched off stays off");
});

test("a project gets a new name, and its folder follows when nobody is using it", () => {
  const { shelf, home } = computer(), { id, p } = make(shelf, { "a.py": "one\n" });
  const where = (s = shelf, lane = MAIN) => path.basename(s.folderOf(id, lane)!.dir), rename = (name: string) => { act(p, "Ada", { do: "info", info: { name } }); shelf.after(id); };
  const lane = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" }).lane!;
  shelf.after(id);
  make(shelf, { "b.py": "b\n" }); // called Game too
  rename("Crab");
  assert.equal(where(), "Crab");
  assert.equal(where(shelf, lane), "Crab - Fly");
  assert.deepEqual(fs.readdirSync(home.projects).sort(), ["Crab", "Crab - Fly", "Game 2"]);
  rename("Game 2");
  assert.equal(where(), "Game 2 2", "a name that is taken gets a number");
  rename("Crab");

  // Somebody saves in it, so the file is open in a program. The folder has to stay where it is.
  fs.writeFileSync(path.join(shelf.folderOf(id, MAIN)!.dir, "a.py"), "one\ntwo\n");
  shelf.takeIn(id, true);
  rename("Lobster");
  assert.equal(where(), "Crab");
  assert.equal(where(shelf, lane), "Lobster - Fly");
  shelf.close();
  // Some days later.
  const notes = home.folders();
  notes[id][MAIN].used = Date.now() - 48 * 3600_000;
  home.keepFolders(notes);
  const again = new Shelf(home);
  assert.equal(where(again), "Lobster");
  assert.equal(fs.readFileSync(path.join(home.projects, "Lobster", "a.py"), "utf8"), "one\ntwo\n");
  again.takeIn(id, true);
  fs.writeFileSync(path.join(home.projects, "Lobster", "a.py"), "one\ntwo\nthree\n");
  again.takeIn(id, true);
  assert.equal(say(again.get(id)!, "a.py"), "one\ntwo\nthree\n");
});

test("the project got a new name while an editor was open: what is saved in the old folder is still found", () => {
  const { shelf, home } = computer(), { id, p } = make(shelf, { "a.py": "one\ntwo\nthree\n" }), was = shelf.folderOf(id, MAIN)!.dir;
  act(p, "Ada", { do: "info", info: { name: "Crab" } });
  shelf.after(id);
  const dir = shelf.folderOf(id, MAIN)!.dir;
  assert.equal(path.basename(dir), "Crab");
  assert.ok(!fs.existsSync(was));
  fs.writeFileSync(path.join(dir, "a.py"), "one\ntwo\nthree\nfour\n");
  shelf.takeIn(id, true);
  // The editor still has the old text, and makes the old folder again.
  const save = (name: string, text: string) => { fs.mkdirSync(was, { recursive: true }); fs.writeFileSync(path.join(was, name), text); shelf.takeIn(id, true); };
  save("a.py", "one!\ntwo\nthree\n");
  assert.equal(say(p, "a.py"), "one!\ntwo\nthree\nfour\n");
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "one!\ntwo\nthree\nfour\n");
  assert.ok(!fs.existsSync(was), "there is one folder again");
  save("a.py", "one!\ntwo!\nthree\n");
  assert.equal(say(p, "a.py"), "one!\ntwo!\nthree\nfour\n");
  // Another project gets a folder of its own, not that one.
  const other = make(shelf, { "a.py": "other\n" });
  assert.equal(path.basename(shelf.folderOf(other.id, MAIN)!.dir), "Game 2");
  // A folder of their own with that name, and none of the project's files in it, is left alone.
  fs.mkdirSync(was); fs.writeFileSync(path.join(was, "letter.txt"), "Dear Bo");
  shelf.takeIn(id, true);
  assert.deepEqual(fs.readdirSync(was), ["letter.txt"]);
  assert.deepEqual([...p.filesAt(MAIN).keys()], ["a.py"]);
  // Also after git4kids has been closed.
  shelf.close();
  save.call(null, "a.py", "one!\ntwo!\nthree!\n");
  const again = new Shelf(home);
  again.takeIn(id, true);
  assert.equal(say(again.get(id)!, "a.py"), "one!\ntwo!\nthree!\nfour\n");
});

test("the disk dies: everything comes back from the second copy", () => {
  const { shelf, home, dir } = computer();
  const usb = path.join(dir, "usb");
  fs.mkdirSync(usb);
  const { id, p } = make(shelf, { "a.py": "one\n" });
  home.set({ second: usb });
  shelf.tend();
  shelf.get(id)!.save(MAIN, new Map([["a.py", enc.encode("one\ntwo\n")]]), { who: "Ada", base: shelf.get(id)!.view(MAIN).seen });
  shelf.close();
  fs.rmSync(home.piles, { recursive: true });
  const fresh = new Home(path.join(dir, "new data"), path.join(dir, "new projects"));
  fresh.set({ who: "Ada", second: usb });
  const back = new Shelf(fresh);
  assert.equal(say(back.get(id)!, "a.py"), "one\ntwo\n");
  void p;
});

test("the stick with the second copy is taken out and put back in while git4kids is running", () => {
  const { shelf, home, dir } = computer(), usb = path.join(dir, "usb"), out = path.join(dir, "in a pocket");
  const was = Shelf.every;
  Shelf.every = 0;
  try {
    fs.mkdirSync(usb);
    const { id, p } = make(shelf, { "a.py": "one\n" });
    home.set({ second: usb });
    const news: string[] = [];
    shelf.tell = (n) => news.push(n.what);
    const second = () => { const s = new FileStore(path.join(usb, "git4kids backup", `${id}.g4k`)), q = Project.open(s, "x"), got = say(q, "a.py"); s.close(); return got; };
    const save = (t: string) => { p.save(MAIN, new Map([["a.py", enc.encode(t)]]), { who: "Ada", base: p.view(MAIN).seen }); shelf.tick(); };
    save("one\ntwo\n");
    assert.equal(second(), "one\ntwo\n", "chosen while it runs, so everything is there at once");
    save("one\ntwo\nthree\n");
    assert.equal(second(), "one\ntwo\nthree\n");

    fs.renameSync(usb, out);
    save("one\ntwo\nthree\nfour\n");
    assert.ok(shelf.warnings.has("second"));
    assert.ok(news.includes("hello"), "the screens hear of it");
    assert.ok(!fs.existsSync(usb), "no folder is made where the stick should be");
    const made = shelf.create("Ada", "While it was out", "code", "", new Map([["b.py", enc.encode("b\n")]])).info.id;

    // It has been in another computer meanwhile, and somebody worked there.
    const s = new FileStore(path.join(out, "git4kids backup", `${id}.g4k`)), q = Project.open(s, "other");
    q.save(MAIN, new Map([["a.py", enc.encode("zero\none\ntwo\nthree\n")]]), { who: "Bo", base: q.view(MAIN).seen });
    s.close();
    fs.renameSync(out, usb);
    shelf.tick();
    assert.ok(!shelf.warnings.has("second"));
    assert.equal(say(p, "a.py"), "zero\none\ntwo\nthree\nfour\n");
    assert.equal(second(), "zero\none\ntwo\nthree\nfour\n", "it has caught up");
    assert.ok(fs.existsSync(path.join(usb, "git4kids backup", `${made}.g4k`)));

    // Somebody empties the stick.
    fs.rmSync(path.join(usb, "git4kids backup"), { recursive: true });
    save("zero\n");
    assert.equal(second(), "zero\n");
    // A cloud folder makes an extra file when two computers wrote in it at once.
    const r = new FileStore(path.join(dir, "r.g4k"));
    r.add(p.store.records(), p.store.blobs().map((h) => p.store.blob(h)!));
    const z = Project.open(r, "third");
    z.save(MAIN, new Map([["a.py", enc.encode("zero\nfrom the other one\n")]]), { who: "Ida", base: z.view(MAIN).seen });
    r.close();
    fs.copyFileSync(path.join(dir, "r.g4k"), path.join(usb, "git4kids backup", `${id}-DESKTOP.g4k`));
    shelf.tick();
    assert.equal(say(p, "a.py"), "zero\nfrom the other one\n");
    assert.equal(shelf.projects.size, 2);
    home.set({ second: null });
    shelf.tend();
    save("only here\n");
    assert.equal(second(), "zero\nfrom the other one\n");
  } finally { Shelf.every = was; }
});

test("a project carried to a friend on a USB stick and back again", () => {
  const a = computer(), b = computer();
  b.home.set({ who: "Bo" });
  const { p, id } = make(a.shelf, { "a.py": "one\ntwo\nthree\n" });
  const pack = (s: Shelf) => fs.readFileSync(path.join(s.home.piles, `${id}.g4k`));
  b.shelf.take(new Uint8Array(pack(a.shelf)));
  const theirs = b.shelf.folders.get(id)!.get(MAIN)!.dir;
  b.shelf.after(id);
  fs.writeFileSync(path.join(theirs, "a.py"), "one\ntwo\nthree\nBO\n");
  b.shelf.takeIn(id, true);
  p.save(MAIN, new Map([["a.py", enc.encode("ADA\none\ntwo\nthree\n")]]), { who: "Ada", base: p.view(MAIN).seen });
  a.shelf.take(new Uint8Array(pack(b.shelf)));
  assert.equal(say(p, "a.py"), "ADA\none\ntwo\nthree\nBO\n");
});

test("a folder that was there already becomes a project, and still is one next time", () => {
  const { shelf, home, dir } = computer();
  const mine = path.join(dir, "homework");
  fs.mkdirSync(path.join(mine, "node_modules"), { recursive: true });
  fs.writeFileSync(path.join(mine, "node_modules", "junk.js"), "x");
  fs.writeFileSync(path.join(mine, "index.html"), "<h1>hi</h1>\n");
  const id = shelf.adopt("Ada", mine).info.id;
  shelf.close();
  const again = new Shelf(home);
  fs.writeFileSync(path.join(mine, "index.html"), "<h1>hello</h1>\n");
  again.takeIn(id, true);
  assert.equal(again.projects.size, 1);
  assert.deepEqual([...again.get(id)!.filesAt(MAIN).keys()], ["index.html"]);
  assert.equal(say(again.get(id)!, "index.html"), "<h1>hello</h1>\n");
  assert.deepEqual(fs.readdirSync(home.projects), []);
  assert.equal(again.adopt("Ada", mine).info.id, id, "adopting it twice is the same project");
});

test("a project that is put away takes its folders along, and comes back whole", () => {
  const { shelf, home } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n" });
  const { lane } = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" });
  shelf.after(id);
  const there = shelf.folders.get(id)!.get(lane!)!.dir;
  // Saved a moment before, and something git4kids does not keep.
  fs.writeFileSync(path.join(there, "a.py"), "one\nfly\n");
  shelf.putAway(id, true);
  assert.equal(shelf.cards()[0].away, true);
  assert.equal(fs.existsSync(dir) || fs.existsSync(there), false);
  assert.equal(say(p, "a.py", lane), "one\nfly\n");
  shelf.tick();
  assert.equal(fs.existsSync(dir), false, "it does not come back by itself");
  // The program is started again, and it is still put away.
  shelf.close();
  const again = new Shelf(new Home(home.data, home.projects));
  assert.equal(again.cards()[0].away, true);
  assert.equal(fs.existsSync(dir), false);
  again.putAway(id, false);
  assert.equal(again.cards()[0].away, undefined);
  assert.equal(fs.readFileSync(path.join(again.folders.get(id)!.get(MAIN)!.dir, "a.py"), "utf8"), "one\n");
  assert.equal(fs.readFileSync(path.join(again.folders.get(id)!.get(lane!)!.dir, "a.py"), "utf8"), "one\nfly\n");
});

test("a folder that was theirs before is left alone when the project is put away, and working in it takes it out again", () => {
  const { shelf, dir: base } = computer();
  const theirs = path.join(base, "robot");
  fs.mkdirSync(theirs);
  fs.writeFileSync(path.join(theirs, "robot.py"), "go()\n");
  const id = shelf.adopt("Ada", theirs).info.id;
  shelf.putAway(id, true);
  assert.equal(fs.readFileSync(path.join(theirs, "robot.py"), "utf8"), "go()\n");
  assert.equal(shelf.cards()[0].away, true);
  fs.writeFileSync(path.join(theirs, "robot.py"), "go()\nstop()\n");
  shelf.takeIn(id, true);
  assert.equal(shelf.cards()[0].away, undefined);
  assert.equal(say(shelf.get(id)!, "robot.py"), "go()\nstop()\n");
});

test("an idea is kept while a program still has its file open: what is saved there goes into the project", () => {
  const { shelf, home } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\ntwo\nthree\n" });
  const { lane } = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" });
  shelf.after(id);
  const there = shelf.folderOf(id, lane!)!.dir, told: string[] = [];
  shelf.tell = (n) => { if (n.what === "in" || n.what === "awake") told.push(n.what); };
  fs.writeFileSync(path.join(there, "a.py"), "one\ntwo\nthree\nfly\n");
  shelf.takeIn(id, true);
  act(p, "Ada", { do: "keep", lane: lane! });
  shelf.after(id);
  assert.equal(fs.existsSync(there), false);
  for (const [i, text] of ["one\ntwo\nthree\nfly\nhigh\n", "ONE\ntwo\nthree\nfly\nhigh\n"].entries()) {
    fs.mkdirSync(there);
    fs.writeFileSync(path.join(there, "a.py"), text);
    fs.writeFileSync(path.join(there, "mine.txt"), "not a part of it");
    shelf.takeIn(id, true);
    assert.equal(say(p, "a.py"), text);
    assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), text);
    assert.equal(p.lane(lane!).is, "kept");
    assert.deepEqual(told, Array(i + 1).fill("in"));
    assert.deepEqual(fs.readdirSync(there), ["mine.txt"], "tidied away again, and what is somebody's own is left alone");
    fs.rmSync(there, { recursive: true });
  }
  assert.deepEqual([...p.filesAt(MAIN).keys()], ["a.py"]);
  // Undo takes the whole idea out, the late work too. Then it is open, and has its folder again.
  act(p, "Ada", { do: "undo", lane: MAIN });
  shelf.after(id);
  assert.equal(say(p, "a.py"), "one\ntwo\nthree\n");
  assert.equal(fs.readFileSync(path.join(shelf.folderOf(id, lane!)!.dir, "a.py"), "utf8"), "ONE\ntwo\nthree\nfly\nhigh\n");
  // The same after git4kids was closed in between.
  act(p, "Ada", { do: "redo", lane: MAIN });
  shelf.after(id);
  assert.equal(fs.existsSync(there), false);
  shelf.close();
  fs.mkdirSync(there);
  fs.writeFileSync(path.join(there, "a.py"), "ONE\ntwo\nthree\nfly\nhigher\n");
  const again = new Shelf(home);
  again.takeIn(id, true);
  assert.equal(say(again.get(id)!, "a.py"), "ONE\ntwo\nthree\nfly\nhigher\n");
  assert.equal(fs.existsSync(there), false);
  assert.equal(again.get(id)!.lane(lane!).is, "kept");
});

test("saving in the folder of something that was put away takes it out again", () => {
  const { shelf } = computer();
  const { p, dir, id } = make(shelf, { "a.py": "one\n" });
  const { lane } = act(p, "Ada", { do: "try", lane: MAIN, name: "Fly" });
  shelf.after(id);
  const there = shelf.folderOf(id, lane!)!.dir;
  act(p, "Ada", { do: "aside", lane: lane! });
  shelf.after(id);
  assert.equal(fs.existsSync(there), false);
  fs.mkdirSync(there);
  fs.writeFileSync(path.join(there, "a.py"), "one\nfly\n");
  shelf.takeIn(id, true);
  assert.equal(p.lane(lane!).is, "open");
  assert.equal(say(p, "a.py", lane), "one\nfly\n");
  assert.equal(say(p, "a.py"), "one\n");
  assert.equal(fs.readFileSync(path.join(there, "a.py"), "utf8"), "one\nfly\n");
  // The whole project was put away, and an editor saves the file once more.
  shelf.putAway(id, true);
  assert.equal(fs.existsSync(dir), false);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "a.py"), "ONE\n");
  shelf.takeIn(id, true);
  assert.equal(say(p, "a.py"), "ONE\n");
  assert.equal(shelf.cards()[0].away, undefined);
  assert.equal(fs.readFileSync(path.join(dir, "a.py"), "utf8"), "ONE\n");
});
