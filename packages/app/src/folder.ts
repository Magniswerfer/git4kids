// An ordinary folder on the computer that always shows a project, or a try-out of it.
//
// Whatever is saved there, by any program, is kept in the pile within a second. Whatever
// changes in the pile is put in the folder. Before a file is ever replaced, what was in it
// has been read and kept: the old one is moved aside, checked, and only then let go.
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { hashOf, sameSeen } from "@git4kids/core";
import type { Files, Project, SaveResult, Seen } from "@git4kids/core";
import { safeName } from "@git4kids/desk";
import { openSb3 } from "@git4kids/core/scratch";
import type { FolderNote } from "./home.ts";

const SKIP_DIRS = new Set(["node_modules", "__pycache__", "venv", "env", "build", "dist", "target"]);
const SKIP_FILES = /^(\.|~\$|thumbs\.db$|desktop\.ini$)|\.(pyc|tmp|part|crdownload|swp|bak)$|~$/i;
const MARK = ".g4k-";
const MOST_BASES = 400;
const MOST_FILES = 3000, BIGGEST = 200_000_000;

interface Found { size: number; mtime: number }

export class Folder {
  readonly dir: string;
  readonly project: Project;
  readonly lane: string;
  note: FolderNote;
  /** Something the person should know, such as a file that cannot be read yet. */
  trouble: string | null = null;
  private last = new Map<string, Found>();
  private missingSince = 0;

  constructor(project: Project, lane: string, note: FolderNote) {
    this.project = project;
    this.lane = lane;
    this.note = note;
    this.dir = note.dir;
    this.recover();
  }

  /** Did the power go in the middle of a swap? Then put things back where they were. */
  private recover(): void {
    const walk = (dir: string): void => {
      let list: fs.Dirent[];
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of list) {
        const at = path.join(dir, d.name);
        if (d.isDirectory() && !SKIP_DIRS.has(d.name) && !d.name.startsWith(".")) walk(at);
        else if (d.name.startsWith(`${MARK}new-`)) fs.rmSync(at, { force: true });
        else if (d.name.startsWith(`${MARK}old-`)) {
          const name = d.name.slice(`${MARK}old-`.length + 9), home = path.join(dir, name);
          if (!fs.existsSync(home)) fs.renameSync(at, home);
          else {
            const rel = path.relative(this.dir, home).split(path.sep).join("/");
            if (this.note.files[rel]?.hash === hashOf(fs.readFileSync(at))) fs.rmSync(at, { force: true });
            else fs.renameSync(at, path.join(dir, `${path.parse(name).name} (${randomBytes(2).toString("hex")})${path.parse(name).ext}`));
          }
        }
      }
    };
    walk(this.dir);
  }

  private look(): Map<string, Found> | null {
    const out = new Map<string, Found>();
    let too = false;
    const walk = (dir: string, rel: string): void => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (too || SKIP_FILES.test(d.name) || d.isSymbolicLink()) continue;
        const name = rel + d.name;
        if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name)) walk(path.join(dir, d.name), `${name}/`); continue; }
        if (!d.isFile()) continue;
        const s = fs.statSync(path.join(dir, d.name));
        if (s.size > BIGGEST) { this.trouble = `big:${name}`; continue; }
        out.set(name, { size: s.size, mtime: s.mtimeMs });
        if (out.size > MOST_FILES) too = true;
      }
    };
    try { walk(this.dir, ""); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return out.size ? null : new Map(); return null; }
    if (too) { this.trouble = "many"; return null; }
    return out;
  }

  /** Takes in what has been saved in the folder. Returns null when there was nothing, or it is not finished yet. */
  pull(who: string, now = Date.now()): SaveResult | null {
    this.trouble = null;
    const found = this.look();
    if (!found) return null;
    const known = this.note.files, names = Object.keys(known);
    // A folder that is suddenly empty has been moved or unplugged. It has not been "deleted by the kid".
    if (!found.size && names.length) { this.note.files = {}; this.note.at = null; return null; }

    const before = this.last;
    this.last = found;
    const changed: string[] = [];
    for (const [name, f] of found) {
      const k = known[name];
      if (k && k.size === f.size && k.mtime === f.mtime) continue;
      const b = before.get(name);
      // Still being written? Look again in a moment.
      if (!b || b.size !== f.size || b.mtime !== f.mtime) { if (now - f.mtime < 1500) return null; }
      changed.push(name);
    }
    const gone = names.filter((n) => !found.has(n));
    if (gone.length) {
      // Many programs save by removing the file and writing a new one. Give them time.
      if (!this.missingSince) this.missingSince = now;
      if (now - this.missingSince < 1500) return null;
    } else this.missingSince = 0;
    if (!changed.length && !gone.length) return null;

    const files: Files = new Map();
    const next: FolderNote["files"] = {};
    let different = gone.length > 0;
    for (const [name, f] of found) {
      let b: Uint8Array;
      try { b = new Uint8Array(fs.readFileSync(path.join(this.dir, name))); } catch { return null; }
      const hash = hashOf(b);
      if (known[name]?.hash !== hash) {
        // Half a Scratch file is not a new version of the project.
        if (/\.sb3$/i.test(name) && !openSb3(b)) { this.trouble = `unreadable:${name}`; return null; }
        different = true;
      }
      files.set(name, b);
      next[name] = { hash, size: f.size, mtime: f.mtime };
    }
    if (!different) { this.note.files = next; return null; }
    const bases = this.note.bases.length ? this.note.bases : undefined;
    // A file that has never been put in this folder cannot have been removed from it.
    for (const [name, b] of this.project.filesAt(this.lane, bases?.at(-1))) if (!files.has(name) && !known[safeName(name)]) files.set(name, b);
    const r = this.project.save(this.lane, files, { who, base: bases, whole: true, fresh: changed.filter((n) => known[n]?.hash !== next[n].hash) });
    this.missingSince = 0;
    this.note.files = next;
    // Whoever saved this had exactly this in front of them.
    this.note.bases = [r.moment];
    this.note.at = r.moment;
    return r;
  }

  /** Makes the folder show the project as it is now. Returns the names of files it wrote. */
  push(): string[] {
    const want = this.project.view(this.lane).seen;
    if (this.note.at && sameSeen(this.note.at, want)) return [];
    const files = this.project.filesAt(this.lane);
    const wrote: string[] = [];
    let all = true;
    fs.mkdirSync(this.dir, { recursive: true });
    const used = new Set<string>();
    for (const [name, b] of files) {
      const safe = safeName(name);
      used.add(safe);
      const hash = hashOf(b);
      if (this.note.files[safe]?.hash === hash && fs.existsSync(path.join(this.dir, safe))) continue;
      if (this.swapIn(safe, b, hash)) wrote.push(safe);
      else all = false;
    }
    for (const name of Object.keys(this.note.files)) if (!used.has(name) && !this.swapOut(name)) all = false;
    if (all) this.note.at = want;
    if (all || wrote.length) { this.remember(want); this.project.willAsk(this.lane); }
    return wrote;
  }

  private remember(m: Seen): void {
    const all = this.note.bases;
    if (all.some((b) => sameSeen(b, m))) return;
    all.push(m);
    // A program may have opened the file at any of these. When there are very many, every other of the oldest
    // will do. The first one is the last thing a program is known to have had open; never drop that.
    if (all.length > MOST_BASES) this.note.bases = all.filter((_, i) => i === 0 || i > MOST_BASES / 2 || i % 2 === 0);
  }

  private aside(at: string): string {
    return path.join(path.dirname(at), `${MARK}old-${randomBytes(4).toString("hex")}-${path.basename(at)}`);
  }

  private swapIn(name: string, data: Uint8Array, hash: string): boolean {
    const at = path.join(this.dir, name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    const tmp = path.join(path.dirname(at), `${MARK}new-${randomBytes(4).toString("hex")}`);
    let old: string | null = null;
    try {
      const fd = fs.openSync(tmp, "wx");
      try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      if (fs.existsSync(at)) {
        const moved = this.aside(at);
        fs.renameSync(at, moved);
        old = moved;
        // Somebody saved in the very last moment: put it back, and take that in first.
        if (hashOf(new Uint8Array(fs.readFileSync(old))) !== this.note.files[name]?.hash) { this.giveBack(old, at); old = null; return false; }
      }
      try { fs.linkSync(tmp, at); } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "EEXIST" || fs.existsSync(at)) return false;
        fs.renameSync(tmp, at);
      }
      const s = fs.statSync(at);
      this.note.files[name] = { hash, size: s.size, mtime: s.mtimeMs };
      this.last.set(name, { size: s.size, mtime: s.mtimeMs });
      if (old) fs.rmSync(old, { force: true });
      old = null;
      return true;
    } catch {
      return false; // open in another program, or the disk is full: try again later
    } finally {
      if (old && !fs.existsSync(at)) this.giveBack(old, at);
      fs.rmSync(tmp, { force: true });
    }
  }

  private giveBack(old: string, at: string): void {
    try { fs.linkSync(old, at); fs.rmSync(old, { force: true }); } catch { if (!fs.existsSync(at)) fs.renameSync(old, at); }
  }

  private swapOut(name: string): boolean {
    const at = path.join(this.dir, name);
    if (!fs.existsSync(at)) { delete this.note.files[name]; return true; }
    try {
      const old = this.aside(at);
      fs.renameSync(at, old);
      if (hashOf(new Uint8Array(fs.readFileSync(old))) !== this.note.files[name]?.hash) { this.giveBack(old, at); return false; }
      fs.rmSync(old, { force: true });
      delete this.note.files[name];
      return true;
    } catch { return false; }
  }

  /** Takes the folder away, but only what is certain to be in the pile. */
  clear(): boolean {
    for (const n of Object.keys(this.note.files)) if (!this.swapOut(n)) return false;
    const tidy = (dir: string): void => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory()) tidy(path.join(dir, d.name));
      try { fs.rmdirSync(dir); } catch { /* something of theirs is in it: leave it */ }
    };
    try { tidy(this.dir); } catch { /* already gone */ }
    return true;
  }
}
