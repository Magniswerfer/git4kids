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
import type { Home } from "./home.ts";

export interface News { project: string; what: "changed" | "folder" | "downloads" | "found" | "new" | "less" | "in" | "awake"; lane?: string; text?: string; change?: string }

type Hit = { project: Project; lane: string; name: string; sure: boolean };

const newId = (): string => randomBytes(8).toString("hex");

export class Shelf {
  readonly home: Home;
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
    const here = (d: string) => { try { return fs.readdirSync(d).filter((f) => f.endsWith(".g4k")); } catch { return []; } };
    let second = this.second;
    if (second) {
      try { fs.mkdirSync(second, { recursive: true }); } catch { this.warnings.add("second"); second = null; }
    }
    for (const f of new Set([...here(this.home.piles), ...(second ? here(second) : [])])) {
      try { this.shelve(this.store(f.slice(0, -4), second)); } catch (e) { this.warnings.add(`pile:${f}: ${(e as Error).message}`); }
    }
    this.openFolders();
  }

  private store(id: string, second = this.second): FileStore {
    const s = new FileStore(path.join(this.home.piles, `${id}.g4k`), second ? path.join(second, `${id}.g4k`) : undefined);
    if (s.warnings.length) this.warnings.add("second");
    return s;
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
    const line = records.find((r) => r.startsWith('{"t":"info"'));
    const id = line && String((JSON.parse(line) as { info: Info }).info.id);
    if (!id || !/^[\w-]{1,64}$/.test(id)) throw new Error("This is not a git4kids project");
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
  private openFolders(): void {
    const notes = this.home.folders();
    const taken = new Set([...Object.values(notes).flatMap((n) => Object.values(n).map((x) => x.dir)), ...[...this.folders.values()].flatMap((m) => [...m.values()].map((f) => f.dir))].map((d) => d.toLowerCase()));
    let fresh = false;
    for (const [id, p] of this.projects) {
      let mine = this.folders.get(id);
      if (!mine) this.folders.set(id, (mine = new Map()));
      for (const lane of p.lanes.values()) {
        if (mine.get(lane.id)?.project === p) continue;
        let note = notes[id]?.[lane.id] ?? mine.get(lane.id)?.note;
        if (!note) {
          if (this.isAway(id) || (lane.id !== MAIN && lane.is !== "open")) continue;
          const plain = safeName(lane.id === MAIN ? p.info.name : `${p.info.name} - ${lane.name}`).replace(/\//g, "-");
          let dir = path.join(this.home.projects, plain);
          for (let n = 2; taken.has(dir.toLowerCase()) || fs.existsSync(dir); n++) dir = path.join(this.home.projects, `${plain} ${n}`);
          note = { dir, at: null, shape: null, had: {}, files: {} };
          fresh = true;
        }
        taken.add(note.dir.toLowerCase());
        mine.set(lane.id, new Folder(p, lane.id, note));
      }
    }
    if (fresh) this.keepNotes();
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
    for (const { lane, f } of all) {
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
