// An ordinary folder on the computer that always shows a project, or a try-out of it.
//
// Whatever is saved there, by any program, is kept in the pile within a second. Whatever
// changes in the pile is put in the folder. Before a file is ever replaced, what was in it
// has been read and kept: the old one is moved aside, checked, and only then let go.
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { hashOf, momentAfter, sameSeen } from "@git4kids/core";
import type { Files, Project, SaveResult, Seen } from "@git4kids/core";
import { safeName } from "@git4kids/desk";
import { openSb3, scratchFormat } from "@git4kids/core/scratch";
import type { FileNote, FolderNote } from "./home.ts";

const SKIP_DIRS = new Set(["node_modules", "__pycache__", "venv", "env", "build", "dist", "target"]);
const SKIP_FILES = /^(\.|~\$|thumbs\.db$|desktop\.ini$)|\.(pyc|tmp|part|crdownload|swp|bak)$|~$/i;
const MARK = ".g4k-";
const MOST_BASES = 100;
const MOST_FILES = 3000, BIGGEST = 200_000_000;

interface Found { size: number; mtime: number; atime: number; ino: number }

/** What came of looking in the folder. */
export interface Pulled {
  is: "saved" | "same";
  /** Files where something new is gone, and it is likely but not certain that somebody deleted it; and the change that did it. */
  unsure: { file: string; change: string }[];
}

const joined = (a: Seen, b: Seen): Seen => { const out = { ...a }; for (const k in b) out[k] = Math.max(out[k] ?? 0, b[k]); return out; };

/** Whether this disk notes when a file was last read. Some do not, and Windows only does it now and then. */
const tells = new Map<string, boolean>();
function canTell(dir: string): boolean {
  let yes = tells.get(dir);
  if (yes === undefined) {
    yes = false;
    if (process.platform !== "win32") {
      const at = path.join(dir, `${MARK}new-${randomBytes(4).toString("hex")}`), old = new Date(Date.now() - 60_000);
      try { fs.writeFileSync(at, "?"); fs.utimesSync(at, old, old); fs.readFileSync(at); yes = fs.statSync(at).atimeMs > old.getTime() + 1000; } catch { /* then not */ } finally { fs.rmSync(at, { force: true }); }
    }
    tells.set(dir, yes);
  }
  return yes;
}

export class Folder {
  readonly dir: string;
  readonly project: Project;
  readonly lane: string;
  note: FolderNote;
  /** Something the person should know, such as a file that cannot be read yet. */
  trouble: string | null = null;
  /** What is read sooner than this after we put it there is read by a program that watches the file, not by a person. */
  static soon = 3000;
  private last = new Map<string, Found>();
  private missingSince = 0;

  constructor(project: Project, lane: string, note: FolderNote) {
    this.project = project;
    this.lane = lane;
    this.note = note;
    this.dir = note.dir;
    this.recover();
  }

  /** Might somebody still have one of its files open in a program? */
  get inUse(): boolean { return Date.now() - (this.note.used ?? 0) < 12 * 3600_000; }

  /** Whether this disk would have told us. */
  get tells(): boolean { return canTell(this.dir); }

  /** Moves it, when the project has got a new name. What is saved in the old place after that is still found. */
  moveTo(to: string): Folder {
    fs.renameSync(this.dir, to);
    const { shape, had } = this.note, was = [{ dir: this.dir, shape, had: structuredClone(had) }, ...(this.note.was ?? [])].filter((w) => w.dir !== to).slice(0, 5);
    return new Folder(this.project, this.lane, { ...this.note, dir: to, was });
  }

  /** The old places that are back, because a program that was open from before has saved in them. */
  oldPlaces(): Folder[] {
    const one = (d: string): string => { try { const s = fs.statSync(d); return `${s.dev} ${s.ino}`; } catch { return ""; } };
    return (this.note.was ?? []).filter((w) => one(w.dir) && one(w.dir) !== one(this.dir) && Object.keys(w.had).some((n) => fs.existsSync(path.join(w.dir, n))))
      .map((w) => new Folder(this.project, this.lane, { ...w, at: null, files: {} }));
  }

  /** What was saved in an old place is in the project, so there can be one folder again. */
  done(old: Folder): void {
    const w = this.note.was?.find((x) => x.dir === old.dir);
    if (w) { w.had = old.note.had; w.shape = old.note.shape; }
    if (old.note.used) this.note.used = Math.max(this.note.used ?? 0, old.note.used);
    old.clear();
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
        // Where a folder of ours used to be, everything else is somebody's own.
        if (!d.isFile() || (this.note.over && !this.note.had[name])) continue;
        const s = fs.statSync(path.join(dir, d.name));
        if (s.size > BIGGEST) { this.trouble = `big:${name}`; continue; }
        out.set(name, { size: s.size, mtime: s.mtimeMs, atime: s.atimeMs, ino: s.ino });
        if (out.size > MOST_FILES) too = true;
      }
    };
    if (this.note.over && !fs.existsSync(this.dir)) return new Map();
    try { walk(this.dir, ""); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return out.size ? null : new Map(); return null; }
    if (too) { this.trouble = "many"; return null; }
    return out;
  }

  /** Has a program read what we put there? */
  private noteOpened(k: FileNote, f: Found): void {
    // Another file in its place, and git4kids was not there to see what happened before that.
    if (k.ino !== f.ino && !this.last.size && !k.opened) delete k.atime;
    if (k.atime === undefined || k.ino !== f.ino || f.atime <= k.atime) return;
    // Read again after it was saved: then there is no telling whether it had been read before.
    if (f.mtime !== k.mtime && f.atime >= f.mtime) { if (!k.opened) delete k.atime; return; }
    if (k.opened !== "later") k.opened = f.atime - k.atime > Folder.soon ? "later" : "atOnce";
    if (k.opened === "later") this.note.used = Math.max(this.note.used ?? 0, f.atime);
  }

  /** Takes in what has been saved in the folder. Returns null when there was nothing, or it is not finished yet. */
  pull(who: string, now = Date.now()): Pulled | null {
    this.trouble = null;
    const found = this.look();
    if (!found) return null;
    const known = this.note.files, names = Object.keys(known);
    // A folder that is suddenly empty has been moved or unplugged. It has not been "deleted by the kid".
    if (!found.size && names.length) { this.note.files = {}; this.note.at = null; return null; }
    for (const [name, f] of found) if (known[name]) this.noteOpened(known[name], f);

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

    const next: FolderNote["files"] = {}, fresh = new Map<string, Uint8Array>();
    for (const [name, f] of found) {
      const k = known[name];
      if (!changed.includes(name)) { next[name] = k; continue; }
      let b: Uint8Array;
      try { b = new Uint8Array(fs.readFileSync(path.join(this.dir, name))); } catch { return null; }
      const hash = hashOf(b);
      if (k?.hash === hash) { next[name] = { ...k, size: f.size, mtime: f.mtime }; continue; }
      // Half a Scratch file is not a new version of the project.
      if (/\.sb3$/i.test(name) && !openSb3(b)) { this.trouble = `unreadable:${name}`; return null; }
      fresh.set(name, b);
      next[name] = { hash, size: f.size, mtime: f.mtime };
    }
    this.missingSince = 0;
    if (!fresh.size && !gone.length) { this.note.files = next; return null; }
    const r = this.takeIn(who, fresh, gone);
    this.note.files = next;
    return r;
  }

  private takeIn(who: string, fresh: Map<string, Uint8Array>, gone: string[]): Pulled | null {
    const { project: p, lane, note } = this;
    if (fresh.size) note.used = Date.now();
    const out: Pulled = { is: "same", unsure: [] };
    let exact = true;
    // The folder may be behind in one file and up to date in another, so each file is looked at by itself.
    // Those that came and went say something about the whole folder; all others are left as they were.
    const now = p.view(lane).seen, shape = note.shape ?? now, then = p.filesAt(lane, shape), here = p.filesAt(lane);
    const isNew = [...fresh.keys()].filter((n) => !note.had[n]?.length && !then.has(n) && !here.has(n));
    // Files that were saved together from the same version are one piece of work, to be undone with one press.
    const unsure = new Set<string>();
    const work = new Map<string, { base?: Seen; names: string[]; whole?: boolean }>();
    const keyOf = (m?: Seen): string => (m ? Object.keys(m).sort().map((k) => `${k}#${m[k]}`).join() : "?");
    if (isNew.length || gone.length) work.set(keyOf(shape), { base: shape, names: isNew, whole: true });
    for (const [name, bytes] of fresh) {
      if (isNew.includes(name)) continue;
      const had = note.had[name], known = note.files[name];
      const from = had?.length ? p.baseOf(lane, name, bytes, had, known?.opened ?? (known?.atime !== undefined && canTell(this.dir) ? "no" : undefined)) : undefined;
      if (from?.unsure) unsure.add(name);
      const key = from ? keyOf(from.base) : `?${name}`, group = work.get(key);
      if (group) group.names.push(name);
      else work.set(key, { base: from?.base, names: [name] });
    }
    let last = shape;
    for (const { base, names, whole } of work.values()) {
      const files: Files = new Map(whole ? [...then].filter(([n]) => !gone.includes(safeName(n))) : []);
      for (const n of names) files.set(n, fresh.get(n)!);
      // A base may be from before a file was taken away: then all of it comes back.
      const r = p.save(lane, files, { who, base, whole, fresh: names });
      if (r.is === "saved" ? r.woven : !sameSeen(r.moment, p.view(lane).seen)) exact = false;
      if (r.is === "saved") { out.is = "saved"; last = joined(last, momentAfter(r.change)); for (const n of names) if (unsure.has(n)) out.unsure.push({ file: n, change: r.change.id }); }
      for (const n of names) note.had[n] = [r.moment];
    }
    note.shape = last;
    // Only when nothing had to be put together does the folder show exactly what the project is now.
    note.at = exact ? p.view(lane).seen : null;
    return out;
  }

  /** Makes the folder show the project as it is now. Returns the names of files it wrote. */
  push(): string[] {
    const want = this.project.view(this.lane).seen;
    if (this.note.over) { delete this.note.over; this.note.at = null; }
    if (this.note.at && sameSeen(this.note.at, want)) return [];
    const files = this.project.filesAt(this.lane);
    let stamped: Files | null = null;
    const wrote: string[] = [];
    let all = true;
    fs.mkdirSync(this.dir, { recursive: true });
    const used = new Set<string>();
    for (const [name, b] of files) {
      const safe = safeName(name), known = this.note.files[safe], plain = hashOf(b);
      used.add(safe);
      if (known && (known.hash === plain || known.plain === plain) && fs.existsSync(path.join(this.dir, safe))) continue;
      if (known && !known.plain && this.saysThat(safe, known, b)) { known.plain = plain; continue; }
      const mine = /\.sb3$/i.test(name) ? (stamped ??= this.project.handOut(this.lane)).get(name)! : b;
      if (this.swapIn(safe, mine, hashOf(mine), plain)) { wrote.push(safe); this.remember(safe, want); }
      else all = false;
    }
    for (const name of Object.keys(this.note.files)) if (!used.has(name) && !this.swapOut(name)) all = false;
    if (all) { this.note.at = want; this.note.shape = want; }
    if (all || wrote.length) this.project.willAsk(this.lane);
    return wrote;
  }

  /** Scratch writes the same game in its own way. Then there is no reason to disturb it. */
  private saysThat(name: string, known: FileNote, b: Uint8Array): boolean {
    if (!/\.sb3$/i.test(name)) return false;
    try {
      const there = new Uint8Array(fs.readFileSync(path.join(this.dir, name)));
      return hashOf(there) === known.hash && scratchFormat.equal!(there, b);
    } catch { return false; }
  }

  private remember(name: string, m: Seen): void {
    const all = (this.note.had[name] ??= []);
    if (all.length && sameSeen(all.at(-1)!, m)) return;
    all.push(m);
    // A program may have opened the file at any of these. When there are very many, every other of the oldest
    // will do. The first one is the last thing a program is known to have had open; never drop that.
    if (all.length > MOST_BASES) this.note.had[name] = all.filter((_, i) => i === 0 || i > MOST_BASES / 2 || i % 2 === 0);
  }

  private aside(at: string): string {
    return path.join(path.dirname(at), `${MARK}old-${randomBytes(4).toString("hex")}-${path.basename(at)}`);
  }

  private swapIn(name: string, data: Uint8Array, hash: string, plain: string): boolean {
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
      this.note.files[name] = { hash, size: s.size, mtime: s.mtimeMs, atime: s.atimeMs, ino: s.ino, plain };
      this.last.set(name, { size: s.size, mtime: s.mtimeMs, atime: s.atimeMs, ino: s.ino });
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
    this.note.over = true;
    return true;
  }
}
