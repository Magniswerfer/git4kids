// Trying hard to lose something.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { MAIN, Project } from "../src/index.ts";
import { FileStore } from "../src/node.ts";
import type { Disk } from "../src/node.ts";
import { dice } from "../src/kit.ts";
import { copyTo, files, read, start, tick, together } from "./helpers.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const fresh = () => path.join(dir, `p${n++}.g4k`);
const INFO = { id: "p", name: "P", kind: "code", color: "" };

function filled(file: string, saves: number): string[] {
  const s = new FileStore(file);
  const p = Project.create(s, "d", "Ada", INFO, files({ "a.txt": "start\n" }), tick());
  const states = ["start\n"];
  for (let i = 0; i < saves; i++) {
    const t = `${states[states.length - 1]}line ${i} ${"x".repeat(i * 13)}\n`;
    p.save(MAIN, files({ "a.txt": t }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
    states.push(t);
  }
  s.close();
  return states;
}

test("the power goes at any moment: everything saved before it is there", () => {
  const file = fresh();
  const states = filled(file, 6);
  const whole = fs.readFileSync(file);
  const cut = fresh();
  let best = -1;
  for (let len = 400; len <= whole.length; len++) {
    fs.writeFileSync(cut, whole.subarray(0, len));
    const s = new FileStore(cut);
    let p: Project | null = null;
    try { p = Project.open(s, "d"); } catch { /* cut off before the project had a name */ }
    if (p) {
      const now = p.filesAt(MAIN).has("a.txt") ? states.indexOf(read(p, "a.txt")) : -1;
      assert.ok(now >= best, `at ${len} bytes we went backwards from ${best} to ${now}`);
      best = now;
      if (len % 37 === 0 && now >= 0) {
        // And we can carry on working in the file that was cut short.
        p.save(MAIN, files({ "a.txt": `${states[now]}after the power came back\n` }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
        s.close();
        const again = Project.open(new FileStore(cut), "d");
        assert.equal(read(again, "a.txt"), `${states[now]}after the power came back\n`);
      }
    }
    fs.rmSync(cut);
  }
  assert.equal(best, 6);
});

test("a scratched disk costs one save at most, never the rest", () => {
  const file = fresh();
  filled(file, 12);
  const whole = fs.readFileSync(file);
  const count = new FileStore(file).records().length;
  const d = dice(3);
  for (let k = 0; k < 60; k++) {
    const bad = Buffer.from(whole);
    bad[20 + Math.floor(d() * (bad.length - 20))] ^= 0xff;
    const f = fresh();
    fs.writeFileSync(f, bad);
    assert.ok(new FileStore(f).records().length >= count - 1);
  }
});

test("a second copy fills in whatever the first has lost", () => {
  const a = fresh(), b2 = fresh();
  filled(a, 8);
  new FileStore(a, b2).close();
  const good = new FileStore(b2).records().length;
  const bad = fs.readFileSync(a);
  bad.fill(0, 300, 900);
  fs.writeFileSync(a, bad);
  const s = new FileStore(a, b2);
  assert.equal(s.records().length, good);
  s.close();
  assert.equal(new FileStore(a).records().length, good, "and the first copy is whole again");
});

test("a full disk: we never say saved when it is not, and nothing older is harmed", () => {
  const file = fresh();
  let room = Infinity;
  const disk: Disk = {
    open: (f) => fs.openSync(f, "a+"),
    write: (fd, data) => {
      if (room <= 0) throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
      const n = Math.min(room, data.length);
      room -= n;
      return fs.writeSync(fd, data, 0, n);
    },
    sync: () => {},
  };
  const s = new FileStore(file, undefined, disk);
  const p = Project.create(s, "d", "Ada", INFO, files({ "a.txt": "one\n" }), tick());
  room = 40;
  assert.throws(() => p.save(MAIN, files({ "a.txt": "one\ntwo\n" }), { who: "Ada", base: p.view(MAIN).seen, when: tick() }), /space/);
  assert.equal(read(p, "a.txt"), "one\n", "the program does not pretend either");
  room = Infinity;
  p.save(MAIN, files({ "a.txt": "one\ntwo\n" }), { who: "Ada", base: p.view(MAIN).seen, when: tick() });
  assert.equal(read(Project.open(new FileStore(file), "d"), "a.txt"), "one\ntwo\n");
});

test("killed in the middle, again and again: every save that was promised is kept", async () => {
  const file = fresh();
  const child = path.join(import.meta.dirname, "crash-child.ts");
  let promised = 0;
  for (let round = 0; round < 12; round++) {
    const p = spawn(process.execPath, [child, file], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    // Killed a little after it got going, however slow this computer is.
    const going = new Promise((r) => p.stdout.on("data", (x: Buffer) => { out += x; r(0); }));
    await going;
    await new Promise((r) => setTimeout(r, 20 + round * 23));
    p.kill("SIGKILL");
    await new Promise((r) => p.on("close", r));
    const lines = out.split("\n").slice(0, -1).map(Number);
    promised = Math.max(promised, ...lines, 0);
    if (!promised) continue;
    const kept = read(Project.open(new FileStore(file), "check"), "count.txt").trim().split("\n").length;
    assert.ok(kept >= promised, `promised ${promised}, kept ${kept}`);
  }
  assert.ok(promised > 50, `only got to ${promised}: too slow to be a real test`);
});

test("the pile file is only ever added to", () => {
  const file = fresh();
  const s = new FileStore(file);
  const p = Project.create(s, "d", "Ada", INFO, files({ "a.txt": "1\n" }), tick());
  let before = fs.readFileSync(file);
  const same = () => { const now = fs.readFileSync(file); assert.ok(now.length > before.length && now.subarray(0, before.length).equals(before)); before = now; };
  p.save(MAIN, files({}), { who: "Ada", base: p.view(MAIN).seen, whole: true }); same();
  const t = p.tryOut("Ada", "x"); same();
  p.setAside("Ada", t.id); same();
  p.goBack(MAIN, "Ada", {}); same();
  const page = p.addPage({ kind: "note", who: "Ada", lane: MAIN, text: "hi" }); same();
  p.addPage({ ...page, removed: true }); same();
});

test("two computers that believe they are the same one still lose nothing", () => {
  const a = start({ "a.py": "one\n" });
  // A hard disk copied to a new computer: same device name, and both keep working.
  const b = copyTo(a, a.device);
  a.save(MAIN, files({ "a.py": "one\nfrom ada\n" }), { who: "Ada", when: tick() });
  a.save(MAIN, files({ "a.py": "one\nfrom ada\nmore ada\n" }), { who: "Ada", when: tick() });
  b.save(MAIN, files({ "a.py": "from bo\none\n" }), { who: "Bo", when: tick() });
  b.save(MAIN, files({ "a.py": "from bo\nmore bo\none\n" }), { who: "Bo", when: tick() });
  together(a, b);
  assert.equal(read(a, "a.py"), read(b, "a.py"));
  for (const l of ["one", "from ada", "more ada", "from bo", "more bo"]) assert.ok(read(a, "a.py").split("\n").includes(l), l);
});
