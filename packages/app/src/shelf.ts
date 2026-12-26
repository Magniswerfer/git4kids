// All the projects on this computer.
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { MAIN, goodRecord, Project, formatKind, hashOf, likeness } from "@git4kids/core";
import type { Files, Info } from "@git4kids/core";
import { FileStore, openPile } from "@git4kids/core/node";
import { marksOfSb3, openSb3, stampOfSb3 } from "@git4kids/core/scratch";
import { card, safeName } from "@git4kids/desk";
import type { Card, Found } from "@git4kids/desk/types";
import { Folder } from "./folder.ts";
import type { FolderNote, Home } from "./home.ts";

export interface News { project: string; what: "changed" | "folder" | "downloads" | "found" | "new" | "less" | "in" | "awake" | "hello"; lane?: string; text?: string; change?: string }

type Hit = { project: Project; lane: string; name: string; sure: boolean };

const newId = (): string => randomBytes(8).toString("hex");

const plainName = (p: Project, lane: { id: string; name: string }): string => safeName(lane.id === MAIN ? p.info.name : `${p.info.name} - ${lane.name}`).replace(/\//g, "-");
/** The project that a pile is of. */
function idIn(records: string[]): string | null {
  const line = records.find((r) => r.startsWith('{"t":"info"')), id = line && String((JSON.parse(line) as { info: Info }).info.id);
  return id && /^[\w-]{1,64}$/.test(id) ? id : null;
}
const pilesIn = (d: string): string[] => { try { return fs.readdirSync(d).filter((f) => f.endsWith(".g4k")); } catch { return []; } };

export class Shelf {
  readonly home: Home;
  /** How often the second place is looked after, in milliseconds. */
  static every = 5000;
  projects = new Map<string, Project>();
  folders = new Map<string, Map<string, Folder>>();
  warnings = new Set<string>();
  /** Called whenever something happened that a screen would want to know. */
  tell: (n: News) => void = () => {};
  /** Downloads that have been dealt with, by place, and since when that has been kept. */
  private looked: { since: number; done: Map<string, string> };
  private asking = new Map<string, Found & { at: string; mark: string; time: number }>();

  constructor(home: Home) {
    this.home = home;
    const { since, done } = home.looked();
    this.looked = { since, done: new Map(done) };
    this.open();
  }

  private get second(): string | null {
    const s = this.home.settings.second;
    return s ? path.join(s, "git4kids backup") : null;
  }

  /** Reads every pile, here and in the second place. What one of them lacks is filled in from the other. */
  open(): void {
    for (const p of this.projects.values()) (p.store as FileStore).close();
    this.projects.clear();
    this.warnings.clear();
    for (const f of pilesIn(this.home.piles)) {
      try { this.shelve(this.store(f.slice(0, -4))); } catch (e) { this.warnings.add(`pile:${f}: ${(e as Error).message}`); }
    }
    this.tend();
    this.openFolders(true);
  }

  /** The folder for the second copies, if it can be reached. The place it is in is never made: a stick that is not there is not there. */
  private reach(): string | null {
    const { second } = this;
    try { if (second && fs.statSync(path.dirname(second)).isDirectory()) { fs.mkdirSync(second, { recursive: true }); return second; } } catch { /* not there now */ }
    return null;
  }

  private tended = 0;
  /** The second place may be a stick that comes and goes. When it is there, both places get whatever they lack. */
  tend(): void {
    this.tended = Date.now();
    const place = this.reach();
    let ok = !!place || !this.second;
    if (!this.second) for (const p of this.projects.values()) (p.store as FileStore).alone();
    if (place) {
      for (const f of pilesIn(place)) if (!this.projects.has(f.slice(0, -4))) try { this.fromSecond(path.join(place, f)); } catch { /* not a pile, or not a whole one yet */ }
      for (const [id, p] of this.projects) if (!(p.store as FileStore).tend(path.join(place, `${id}.g4k`))) ok = false;
    }
    if (ok !== this.warnings.has("second")) return;
    if (ok) this.warnings.delete("second"); else this.warnings.add("second");
    this.tell({ project: "", what: "hello" });
  }

  private tried = new Map<string, string>();
  /** A pile that is only in the second place: made on another computer, or here before this one broke down. */
  private fromSecond(at: string): void {
    const s = fs.statSync(at), mark = `${s.size}:${s.mtimeMs}`, id = path.basename(at).slice(0, -4);
    if (this.tried.get(at) === mark) return;
    this.tried.set(at, mark);
    const bytes = new Uint8Array(fs.readFileSync(at)), known = this.projects.size;
    if (idIn(openPile(bytes).records) === id) this.shelve(this.store(id));
    // Cloud folders make an extra file when two computers wrote at once, with something added to its name.
    else this.take(bytes);
    if (this.projects.size > known) this.tell({ project: id, what: "new" });
  }

  private store(id: string): FileStore {
    const second = this.reach();
    return new FileStore(path.join(this.home.piles, `${id}.g4k`), second ? path.join(second, `${id}.g4k`) : undefined);
  }

  private shelve(store: FileStore): Project {
    const p = Project.open(store, this.home.device);
    this.projects.set(p.info.id, p);
    return p;
  }

  get(id: string): Project | undefined { return this.projects.get(id); }

  create(who: string, name: string, kind: string, color: string, files: Files, chapters: Info["chapters"] = [], dir?: string): Project {
    const id = newId();
    fs.mkdirSync(this.home.piles, { recursive: true });
    const p = Project.create(this.store(id), this.home.device, who, { id, name, kind, color, chapters }, files);
    this.projects.set(id, p);
    if (dir) this.folders.set(id, new Map([[MAIN, new Folder(p, MAIN, { dir, at: null, shape: null, had: {}, files: {} })]]));
    this.openFolders();
    this.keepNotes();
    this.tell({ project: id, what: "new" });
    return p;
  }

  /** Somebody's pile, from a USB stick or an email. Put together with ours if we have it already. */
  take(bytes: Uint8Array): { project: Project; news: number } {
    const got = openPile(bytes), blobs = got.blobs, records = got.records.filter(goodRecord);
    const id = idIn(records);
    if (!id) throw new Error("This is not a git4kids project");
    const have = this.projects.get(id);
    if (have) {
      const news = have.absorb(records, blobs);
      this.outAgain(id);
      this.after(id);
      return { project: have, news };
    }
    const s = this.store(id);
    s.add(records, blobs);
    const p = this.shelve(s);
    this.after(id);
    return { project: p, news: records.length };
  }

  cards(): Card[] {
    return [...this.projects.values()].map((p) => ({ ...card(p), folder: this.folderOf(p.info.id, MAIN)?.dir, ...(this.isAway(p.info.id) ? { away: true } : {}) })).sort((a, b) => b.last - a.last);
  }

  /** Somebody went on working in it, so it is not put away any more. */
  private outAgain(id: string): void { if (this.isAway(id)) this.home.set({ away: this.home.settings.away.filter((x) => x !== id) }); }
  isAway(id: string): boolean { return this.home.settings.away.includes(id); }

  /** Takes a project off the shelf, folders and all, or puts it back. The pile stays where it is. */
  putAway(id: string, away: boolean): void {
    if (!this.projects.has(id)) return;
    this.takeIn(id, true);
    this.home.set({ away: [...this.home.settings.away.filter((x) => x !== id), ...(away ? [id] : [])] });
    this.after(id);
  }

  // ---------------------------------------------------------------- folders

  /** Gives every project, and every try-out that is still going, a folder of its own. */
  private openFolders(starting = false): void {
    const notes = this.home.folders();
    // A new project does not get a folder that another one had before: a program may still save in it.
    const places = (n: FolderNote): string[] => [n.dir, ...(n.was ?? []).map((w) => w.dir)];
    const taken = new Set([...Object.values(notes).flatMap((n) => Object.values(n).flatMap(places)), ...[...this.folders.values()].flatMap((m) => [...m.values()].flatMap((f) => places(f.note)))].map((d) => d.toLowerCase()));
    let fresh = false;
    for (const [id, p] of this.projects) {
      let mine = this.folders.get(id);
      if (!mine) this.folders.set(id, (mine = new Map()));
      for (const lane of p.lanes.values()) {
        if (mine.get(lane.id)?.project === p) continue;
        let note = notes[id]?.[lane.id] ?? mine.get(lane.id)?.note;
        if (!note) {
          if (this.isAway(id) || (lane.id !== MAIN && lane.is !== "open")) continue;
          const plain = plainName(p, lane);
          let dir = path.join(this.home.projects, plain);
          for (let n = 2; taken.has(dir.toLowerCase()) || fs.existsSync(dir); n++) dir = path.join(this.home.projects, `${plain} ${n}`);
          note = { dir, at: null, shape: null, had: {}, files: {} };
          fresh = true;
        }
        taken.add(note.dir.toLowerCase());
        mine.set(lane.id, new Folder(p, lane.id, note));
      }
      if (this.nameAgain(p, mine, taken, starting)) fresh = true;
    }
    if (fresh) this.keepNotes();
  }

  /**
   * A project that has got a new name gets a folder with that name. But not while a program may have one of
   * the files open, since it would no longer find it. Then it waits until nobody has used the folder for a while.
   */
  private nameAgain(p: Project, mine: Map<string, Folder>, taken: Set<string>, starting: boolean): boolean {
    let did = false;
    for (const [lane, f] of mine) {
      const l = p.lanes.get(lane), dir = path.resolve(f.dir), home = path.resolve(this.home.projects), was = path.basename(dir);
      if (!l || f.note.over || path.dirname(dir) !== home) continue;
      const plain = plainName(p, l), rest = was.toLowerCase().startsWith(plain.toLowerCase()) ? was.slice(plain.length) : null;
      if (was.startsWith(plain) && /^( \d+)?$/.test(rest ?? "?")) continue;
      if (!fs.existsSync(dir) || f.inUse || !(starting || f.tells)) continue;
      // A disk that sees no difference between "game" and "Game" says that the new one is there already.
      let to = path.join(home, plain);
      const own = new Set(f.note.was?.map((w) => w.dir));
      if (to.toLowerCase() !== dir.toLowerCase()) for (let n = 2; (taken.has(to.toLowerCase()) && !own.has(to)) || fs.existsSync(to); n++) to = path.join(home, `${plain} ${n}`);
      try { mine.set(lane, f.moveTo(to)); } catch { continue; }
      taken.add(to.toLowerCase());
      did = true;
    }
    return did;
  }

  /** The folder of a project or an idea, unless it has been taken away. */
  folderOf(id: string, lane: string): Folder | undefined { const f = this.folders.get(id)?.get(lane); return f?.note.over ? undefined : f; }

  private keepNotes(): void {
    const all: ReturnType<Home["folders"]> = {};
    for (const [id, m] of this.folders) for (const [lane, f] of m) (all[id] ??= {})[lane] = f.note;
    this.home.keepFolders(all);
  }

  /** Something changed in a project: bring its folders up to date. */
  after(id: string): void {
    this.openFolders();
    this.syncOne(id);
    this.tell({ project: id, what: "changed" });
  }

  /** Whatever was saved in the folders since the last look. */
  takeIn(id: string, sure = false): void {
    if (this.syncOne(id, sure)) this.tell({ project: id, what: "changed" });
  }

  private syncOne(id: string, sure = false): boolean {
    const p = this.projects.get(id);
    if (!p) return false;
    let changed = false, notes = false;
    // First everything that was saved in any of them is taken in, and only then are they brought up to date.
    const all = [...(this.folders.get(id) ?? [])].map(([lane, f]) => ({ lane, f, had: JSON.stringify(f.note.files) }));
    const old = all.flatMap(({ lane, f }) => f.oldPlaces().map((o) => ({ lane, f: o, now: f })));
    for (const { lane, f } of [...all, ...old]) {
      const l = p.lanes.get(lane);
      const r = f.pull(this.home.settings.who || "?", Date.now() + (sure ? 10_000 : 0));
      if (r) notes = true;
      if (r?.is === "saved") {
        changed = true;
        // Someone went on working in an idea that was finished. That goes into the project, or the idea goes on.
        const woke = l && l.is !== "open" ? p.wake(this.home.settings.who || "?", lane) ?? "open" : null;
        if (woke) this.tell({ project: id, what: woke === "in" ? "in" : "awake", lane, text: l!.name });
        this.outAgain(id);
        this.tell({ project: id, what: "folder", lane });
        for (const u of r.unsure) this.tell({ project: id, what: "less", lane, text: u.file, change: u.change });
      }
    }
    for (const { f, now } of old) if (Object.keys(f.note.files).length) { now.done(f); notes = true; }
    for (const { lane, f, had } of all) {
      // A folder that was theirs before it was a project is never taken away.
      const ours = path.dirname(path.resolve(f.dir)) === path.resolve(this.home.projects);
      if ((lane !== MAIN && p.lanes.get(lane)?.is !== "open") || (this.isAway(id) && ours)) {
        if ((!f.note.over || Object.keys(f.note.files).length > 0) && f.clear()) notes = true;
        continue;
      }
      f.push();
      if (JSON.stringify(f.note.files) !== had) notes = true;
    }
    if (notes) this.keepNotes();
    return changed;
  }

  /** Looks at everything once. Called about every second, for as long as the program runs. */
  tick(): void {
    if (this.second && Date.now() - this.tended > Shelf.every) this.tend();
    for (const [id, p] of this.projects) {
      try {
        const news = p.refresh();
        if (news) this.openFolders();
        const changed = this.syncOne(id);
        if (news || changed) this.tell({ project: id, what: "changed" });
      } catch (e) {
        this.warnings.add(`${p.info.name}: ${(e as Error).message}`);
      }
    }
    if (this.home.settings.downloads) try { this.fetchDownloads(); } catch { /* no such folder, or not allowed */ }
  }

  /**
   * Scratch in the browser saves to Downloads as "Game (3).sb3". If it is certain that it grew out of one
   * of our projects, it is taken in as a new save. If it only looks like it, somebody is asked, some time.
   * The file itself is left alone.
   */
  private fetchDownloads(): void {
    const files = fs.readdirSync(this.home.downloadsDir).filter((f) => /\.sb3$/i.test(f)).flatMap((f) => {
      const at = path.join(this.home.downloadsDir, f);
      try { const s = fs.statSync(at); return [{ f, at, time: s.mtimeMs, mark: `${s.size}:${s.mtimeMs}` }]; } catch { return []; }
    });
    // Several saves may have come while git4kids was closed: the oldest first, as they were made.
    for (const { f, at, time, mark } of files.sort((a, b) => a.time - b.time)) {
      if (this.looked.done.get(at) === mark || this.asking.get(hashOf(at).slice(0, 12))?.mark === mark || time < this.looked.since || Date.now() - time < 700) continue;
      const bytes = new Uint8Array(fs.readFileSync(at));
      // Half a download is looked at again in a moment. One that never gets whole is left alone.
      if (!openSb3(bytes)) { if (Date.now() - time > 600_000) this.dealtWith(at, mark, time); continue; }
      this.dealtWith(at, mark, time);
      const hit = this.belongsTo(f, bytes);
      if (!hit) continue;
      if (hit.sure) { this.takeInto(hit, bytes, time); continue; }
      if (hit.project.grewFrom(hit.lane, new Map([[hit.name, bytes]])).exact) continue;
      const id = hashOf(at).slice(0, 12);
      this.asking.set(id, { id, file: f, project: hit.project.info.id, name: hit.project.info.name, at, mark, time });
      // Not until somebody has answered.
      this.looked.done.delete(at);
      this.keepLooked();
      this.tell({ project: hit.project.info.id, what: "found", text: f });
    }
  }

  private dealtWith(at: string, mark: string, time: number): void {
    const { done } = this.looked;
    done.delete(at);
    done.set(at, mark);
    // The list stays short: what is older than the oldest in it is over and done with.
    if (done.size > 300) { const [first] = done; done.delete(first[0]); this.looked.since = Math.max(this.looked.since, Math.min(time, Number(first[1].split(":")[1]) + 1)); }
    this.keepLooked();
  }
  private keepLooked(): void { try { this.home.keepLooked({ since: this.looked.since, done: [...this.looked.done] }); } catch { /* the disk is full: then it is looked at again */ } }

  private takeInto(hit: Hit, bytes: Uint8Array, saved?: number): void {
    const id = hit.project.info.id;
    this.takeIn(id, true);
    if (hit.project.save(hit.lane, new Map([[hit.name, bytes]]), { who: this.home.settings.who || "?", ...(saved ? { live: true, when: Math.min(saved, Date.now()) } : {}) }).is !== "saved") return;
    this.outAgain(id);
    this.after(id);
    this.tell({ project: id, what: "downloads", lane: hit.lane, text: hit.project.info.name });
  }

  found(): Found[] { return [...this.asking.values()].filter((f) => this.projects.has(f.project)).map(({ id, file, project, name }) => ({ id, file, project, name })); }

  /** What to do with a file somebody was asked about. Returns the project it went into. */
  settle(id: string, what: "here" | "own" | "leave", make: (name: string, bytes: Uint8Array) => Project): string | null {
    const f = this.asking.get(id);
    this.asking.delete(id);
    if (f) this.dealtWith(f.at, f.mark, f.time);
    if (!f || what === "leave") return null;
    const bytes = new Uint8Array(fs.readFileSync(f.at));
    if (what === "own") return make(f.file, bytes).info.id;
    const hit = this.belongsTo(f.file, bytes, f.project);
    if (hit) this.takeInto(hit, bytes);
    return f.project;
  }

  /**
   * Which project does a Scratch file belong to? Two games that began the same way look much the same,
   * so looking like it is not enough. It has to hold something that was made in this project. And while
   * nothing has been made in it yet, the file has to have its name.
   */
  belongsTo(file: string, bytes: Uint8Array, only?: string): Hit | null {
    const stamp = stampOfSb3(bytes) ?? 0, from = [...this.projects.values()].find((p) => p.gaveOut(stamp));
    if (from) only = from.info.id;
    let best: Hit | null = null, most = only ? 0 : 0.5;
    for (const p of this.projects.values()) for (const l of p.lanes.values()) {
      if (l.is !== "open" || (only && p.info.id !== only)) continue;
      for (const [name, b] of p.filesAt(l.id)) {
        if (!/\.sb3$/i.test(name)) continue;
        const like = likeness(b, bytes, "scratch");
        if (like > most) { most = like; best = { project: p, lane: l.id, name, sure: false }; }
      }
    }
    if (best) {
      const own = best.project.ownMarks(), here = marksOfSb3(bytes), bare = (s: string) => s.replace(/\.sb3$/i, "").replace(/\s*\(\d+\)$/, "").trim().toLowerCase();
      best.sure = !!from || (own.size ? [...here].some((x) => own.has(x)) : [best.name, best.project.info.name].some((n) => bare(n) === bare(file)));
    }
    return best;
  }

  /** Makes a project out of a folder that is there already. */
  adopt(who: string, dir: string, name = path.basename(dir)): Project {
    for (const m of this.folders.values()) for (const f of m.values()) if (path.resolve(f.dir) === path.resolve(dir)) return f.project;
    const p = this.create(who, name, "code", "", new Map(), [], path.resolve(dir));
    const f = this.folders.get(p.info.id)!.get(MAIN)!;
    f.pull(who, Date.now() + 10_000);
    this.keepNotes();
    const files = p.filesAt(MAIN);
    const kinds = [...files].map(([n, b]) => formatKind(n, b));
    p.setInfo(who, { ...p.info, kind: kinds.includes("scratch") ? "scratch" : kinds.some((k) => k.startsWith("blockly")) ? "blocks" : [...files.keys()].some((n) => /\.html?$/i.test(n)) ? "web" : "code", color: colorFor(p.info.id) });
    this.after(p.info.id);
    return p;
  }

  close(): void { for (const p of this.projects.values()) (p.store as FileStore).close(); }
}

export const COLORS = ["red", "blue", "green", "yellow", "violet", "orange", "teal", "pink"];
export const colorFor = (id: string): string => COLORS[parseInt(hashOf(id).slice(0, 6), 16) % COLORS.length];
