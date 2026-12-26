// Where git4kids keeps its things on this computer, and what it remembers between times.
import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Seen } from "@git4kids/core";

export interface Settings {
  who: string;
  people: string[];
  lang: "en" | "da";
  /** A folder for the second copy of everything: a USB stick, OneDrive, a school drive. */
  second: string | null;
  /** Fetch Scratch projects by itself each time the browser saves one in Downloads. */
  downloads: boolean;
  hub: { url: string; name: string; key: string; code?: string } | null;
  /** Projects that are put away: still here, but not on the shelf. */
  away: string[];
}

export interface FileNote {
  hash: string; size: number; mtime: number;
  /** When we put it there: its first access time, which file it is on the disk, and its contents without the number in it. */
  atime?: number; ino?: number; plain?: string;
  /** Somebody has read it since. */
  opened?: "atOnce" | "later";
}

export interface FolderNote {
  dir: string;
  /** The moment the folder is showing now, when it is all the same as the project. */
  at: Seen | null;
  /** The last moment that decided which files there are. */
  shape: Seen | null;
  /** The versions of a file that a program may still have open: the last one that was saved here, and what we have put there since. */
  had: Record<string, Seen[]>;
  files: Record<string, FileNote>;
  /** When somebody last had one of the files open, as far as we can tell. */
  used?: number;
  /** It was taken away, because the idea is finished. But a program that still has a file open may save it there again. */
  over?: true;
  /** Where it was before the project got a new name, and what it had shown there. A program that was open then makes the old folder again when it saves. */
  was?: Pick<FolderNote, "dir" | "shape" | "had">[];
}

const dataDir = (): string => {
  if (process.env.GIT4KIDS_DATA) return path.resolve(process.env.GIT4KIDS_DATA);
  const home = os.homedir();
  if (process.platform === "darwin") return path.join(home, "Library", "Application Support", "git4kids");
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(home, "AppData", "Roaming"), "git4kids");
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"), "git4kids");
};

/** Writes the new one next to the old one, then swaps: there is always one whole file. */
export function writeWhole(file: string, data: string | Uint8Array): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "w", 0o600);
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}
export function readJsonFile<T>(file: string, otherwise: T): T {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) as T; } catch { return otherwise; }
}

export class Home {
  readonly data: string;
  readonly projects: string;
  readonly device: string;
  settings: Settings;

  constructor(data = dataDir(), projects = process.env.GIT4KIDS_HOME ? path.resolve(process.env.GIT4KIDS_HOME) : path.join(os.homedir(), "git4kids")) {
    this.data = data;
    this.projects = projects;
    fs.mkdirSync(this.piles, { recursive: true, mode: 0o700 });
    fs.mkdirSync(projects, { recursive: true });
    const danish = /^da/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale);
    this.settings = { who: "", people: [], lang: danish ? "da" : "en", second: null, downloads: true, hub: null, away: [], ...readJsonFile<Partial<Settings>>(this.settingsFile, {}) };
    this.device = this.whoAmI();
  }

  get piles(): string { return path.join(this.data, "piles"); }
  private get settingsFile(): string { return path.join(this.data, "settings.json"); }
  private get foldersFile(): string { return path.join(this.data, "folders.json"); }
  get portFile(): string { return path.join(this.data, "running.json"); }

  /**
   * Every computer needs a name of its own. The name is tied to this computer and this folder,
   * so if the folder is copied to another computer, that one gets a new name.
   */
  private whoAmI(): string {
    const file = path.join(this.data, "device.json");
    const machine = ["/etc/machine-id", "/var/lib/dbus/machine-id"].map((f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return ""; } }).find(Boolean) ?? "";
    const tie = createHash("sha256").update([os.hostname(), machine, os.platform(), fs.realpathSync(this.data)].join("|")).digest("hex").slice(0, 16);
    const old = readJsonFile<{ id?: string; tie?: string }>(file, {});
    if (old.id && old.tie === tie) return old.id;
    const id = randomBytes(5).toString("hex");
    writeWhole(file, JSON.stringify({ id, tie }));
    return id;
  }

  set(change: Partial<Settings>): void {
    this.settings = { ...this.settings, ...change };
    writeWhole(this.settingsFile, JSON.stringify(this.settings, null, 2));
  }

  folders(): Record<string, Record<string, FolderNote>> { return readJsonFile(this.foldersFile, {}); }
  keepFolders(all: Record<string, Record<string, FolderNote>>): void { writeWhole(this.foldersFile, JSON.stringify(all)); }

  /** What has been looked at in Downloads, so that a save made while git4kids was closed is found the next time. */
  looked(): { since: number; done: [string, string][] } {
    const file = path.join(this.data, "downloads.json"), was = readJsonFile<{ since?: number; done?: [string, string][] }>(file, {});
    if (typeof was.since === "number" && Array.isArray(was.done)) return { since: was.since, done: was.done };
    const now = { since: Date.now() - 60_000, done: [] };
    this.keepLooked(now);
    return now;
  }
  keepLooked(x: { since: number; done: [string, string][] }): void { writeWhole(path.join(this.data, "downloads.json"), JSON.stringify(x)); }

  /** Places that would make a good second copy, if this computer has any of them. */
  goodPlaces(): string[] {
    const home = os.homedir(), out: string[] = [];
    const add = (p: string) => { try { if (fs.statSync(p).isDirectory()) out.push(p); } catch { /* not here */ } };
    try { for (const d of fs.readdirSync(home)) if (/^(OneDrive|Dropbox|Google Drive|Nextcloud)/i.test(d)) add(path.join(home, d)); } catch { /* fine */ }
    add(path.join(home, "Library", "Mobile Documents", "com~apple~CloudDocs"));
    for (const root of ["/Volumes", "/media", `/media/${path.basename(home)}`, `/run/media/${path.basename(home)}`]) {
      try { for (const d of fs.readdirSync(root)) if (!d.startsWith(".") && d !== "Macintosh HD" && d !== path.basename(home)) add(path.join(root, d)); } catch { /* fine */ }
    }
    if (process.platform === "win32") for (const l of "DEFGHIJ") add(`${l}:\\`);
    return out;
  }
  get downloadsDir(): string { return process.env.GIT4KIDS_DOWNLOADS ?? path.join(os.homedir(), "Downloads"); }
}

/** One writer at a time. Leftover locks from a program that died are recognised and cleared. */
export function withLock<T>(file: string, fn: () => T, wait = 5000): T {
  const until = Date.now() + wait;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: "wx" });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const pid = Number(readText(file));
      if (pid && !alive(pid)) { try { fs.unlinkSync(file); } catch { /* someone else did */ } continue; }
      if (Date.now() > until) throw new Error("git4kids is busy in another window");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(file); } catch { /* gone already */ } }
}
const readText = (f: string): string => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}
