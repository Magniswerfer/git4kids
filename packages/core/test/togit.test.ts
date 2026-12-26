// The way out has to be real: Git itself reads what we write.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { MAIN } from "../src/index.ts";
import { toGit } from "../src/togit.ts";
import { copyTo, files, start, tick, together } from "./helpers.ts";

const git = (() => { try { execFileSync("git", ["--version"]); return true; } catch { return false; } })();
const HOUR = 3_600_000;

test("a project becomes a Git repository that Git is happy with", { skip: !git && "git is not installed here" }, () => {
  const p = start({ "a.py": "one\n", "pics/map.txt": "x\n" });
  const c = copyTo(p, "dev2");
  p.save(MAIN, files({ "a.py": "one\ntwo\n" }), { who: "Ada", when: tick(HOUR) });
  c.save(MAIN, files({ "a.py": "zero\none\n" }), { who: "Bo", when: tick() });
  together(p, c);
  const t = p.tryOut("Bo", "Flyvende kat æøå", MAIN, tick(HOUR));
  p.save(t.id, files({ "a.py": "zero\none\ntwo\nfly\n" }), { who: "Bo", when: tick() });
  p.save(MAIN, files({ "a.py": "zero\none!\ntwo\n" }), { who: "Ada", when: tick(HOUR) });
  p.addStar({ name: "Works!", lane: MAIN, moment: p.view(MAIN).seen, who: "Ada", when: tick() });
  p.keepTryOut("Ada", t.id, tick(HOUR));
  const u = p.tryOut("Bo", "Later", MAIN, tick(HOUR));
  p.save(u.id, files({ "a.py": "zero\none!\ntwo\nfly\nhigh\n" }), { who: "Bo", when: tick() });
  p.save(MAIN, files({ "a.py": "ZERO\none!\ntwo\nfly\n" }), { who: "Ada", when: tick(HOUR) });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-git-"));
  try {
    for (const [n, b] of toGit(p, { step: (s) => `${s.who} worked`, joined: (n) => `Kept ${n}`, along: "And what is new" })) {
      fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true });
      fs.writeFileSync(path.join(dir, n), b);
    }
    const run = (...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    run("fsck", "--full", "--strict");
    assert.equal(run("status", "--porcelain"), "", "the files on disk are exactly the last commit");
    assert.equal(run("show", "main:a.py"), "ZERO\none!\ntwo\nfly\n");
    assert.equal(run("show", "later:a.py"), "ZERO\none!\ntwo\nfly\nhigh\n");
    assert.match(run("log", "-1", "--format=%s|%P", "later"), /^And what is new\|\w+ \w+$/m, "an idea that the project has moved on from is a merge");
    assert.equal(run("merge-base", "later", "main").trim(), run("rev-parse", "main").trim());
    assert.equal(run("show", "main:pics/map.txt"), "x\n");
    assert.match(run("branch"), /flyvende-kat-aeoeaa/);
    assert.equal(run("rev-list", "--merges", "--count", "main").trim(), "1");
    assert.equal(run("show", "works:a.py"), "zero\none!\ntwo\n");
    assert.match(run("shortlog", "-sn", "main"), /Ada[\s\S]*Bo/);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
