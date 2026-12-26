// Keeping a pile safely on disk.
//
// One project is one file, and that file is only ever added to. Nothing in here can
// change or shorten it. Every entry carries its own checksum, and starts with a mark, so
// if the power goes in the middle of writing, everything before it is still perfectly
// readable and everything after it carries on.
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { hashOf, text, useHasher, utf8 } from "./bytes.ts";
import type { Store } from "./store.ts";

export function useNodeHash(): void {
  useHasher((b) => new Uint8Array(createHash("sha256").update(b).digest()));
}
useNodeHash();

const HEAD = utf8("git4kids pile 1\n");
const MARK = Buffer.from("📒"); // four bytes that are easy to find again
const FRAME = 4 + 1 + 1 + 4 + 16;
const RECORD = 1, BLOB = 2;

interface Place { at: number; length: number; squeezed: boolean }

/** The disk, as far as we use it. Swapped out in tests for one that misbehaves. */
export interface Disk {
  open(file: string): number;
  write(fd: number, data: Uint8Array): number;
  sync(fd: number): void;
}
const realDisk: Disk = {
  open: (file) => fs.openSync(file, "a+", 0o600),
  write: (fd, data) => fs.writeSync(fd, data, 0, data.length),
  sync: (fd) => fs.fsyncSync(fd),
};

class PileFile {
  readonly file: string;
  private fd: number;
  private disk: Disk;
  private read = 0;
  lines: string[] = [];
  places = new Map<string, Place>();
  /** Bytes that could not be read. They are left where they are. */
  damaged = 0;

  constructor(file: string, disk: Disk) {
    this.file = file;
    this.disk = disk;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const fresh = !fs.existsSync(file);
    this.fd = disk.open(file);
    if (fresh || fs.fstatSync(this.fd).size === 0) {
      this.writeAll(HEAD);
      const dir = fs.openSync(path.dirname(file), "r");
      try { fs.fsyncSync(dir); } catch { /* some systems cannot, and do not need to */ } finally { fs.closeSync(dir); }
    }
    this.refresh();
  }

  /** Reads whatever has been added since last time, by us or by another program. */
  refresh(): string[] {
    const size = fs.fstatSync(this.fd).size;
    if (size <= this.read) return [];
    const buf = Buffer.alloc(size - this.read);
    let got = 0;
    while (got < buf.length) {
      const n = fs.readSync(this.fd, buf, got, buf.length - got, this.read + got);
      if (!n) break;
      got += n;
    }
    const news: string[] = [];
    let i = this.read === 0 && buf.subarray(0, HEAD.length).equals(HEAD) ? HEAD.length : 0;
    let trusted = i;
    while (i + FRAME <= got) {
      const next = this.entry(buf, i, got);
      if (next) {
        this.damaged += i - trusted;
        const place = { at: this.read + i + FRAME, length: next.payload.length, squeezed: next.squeezed };
        const body = next.squeezed ? inflateRawSync(next.payload) : next.payload;
        if (next.type === RECORD) { const line = text(body); this.lines.push(line); news.push(line); }
        else if (next.type === BLOB) this.places.set(hashOf(body), place);
        i += FRAME + next.payload.length;
        trusted = i;
        continue;
      }
      // Something is wrong here. Look for the next mark and carry on from there.
      const j = buf.indexOf(MARK, i + 1);
      if (j < 0) break;
      i = j;
    }
    this.read += trusted;
    this.tail = got - trusted;
    return news;
  }
  /** Unreadable bytes at the very end: usually a write that was cut short. */
  tail = 0;

  private entry(buf: Buffer, i: number, end: number): { type: number; squeezed: boolean; payload: Buffer } | null {
    if (!buf.subarray(i, i + 4).equals(MARK)) return null;
    const length = buf.readUInt32LE(i + 6);
    if (i + FRAME + length > end) return null;
    const payload = buf.subarray(i + FRAME, i + FRAME + length);
    const sum = createHash("sha256").update(buf.subarray(i + 4, i + 10)).update(payload).digest().subarray(0, 16);
    return sum.equals(buf.subarray(i + 10, i + FRAME)) ? { type: buf[i + 4], squeezed: buf[i + 5] === 1, payload } : null;
  }

  static pack(type: number, body: Uint8Array): Buffer {
    const small = body.length > 160 ? deflateRawSync(body) : null;
    const squeezed = !!small && small.length < body.length * 0.95;
    const payload = squeezed ? small : body;
    const head = Buffer.alloc(FRAME);
    MARK.copy(head);
    head[4] = type;
    head[5] = squeezed ? 1 : 0;
    head.writeUInt32LE(payload.length, 6);
    createHash("sha256").update(head.subarray(4, 10)).update(payload).digest().copy(head, 10, 0, 16);
    return Buffer.concat([head, payload]);
  }

  append(entries: Buffer[]): void {
    this.writeAll(Buffer.concat(entries));
    this.disk.sync(this.fd);
    this.refresh();
  }

  private writeAll(data: Uint8Array): void {
    let at = 0;
    while (at < data.length) {
      const n = this.disk.write(this.fd, data.subarray(at));
      if (n <= 0) throw new Error("The disk did not take it");
      at += n;
    }
  }

  blob(hash: string): Uint8Array | undefined {
    const p = this.places.get(hash);
    if (!p) return undefined;
    const buf = Buffer.alloc(p.length);
    let got = 0;
    while (got < p.length) {
      const n = fs.readSync(this.fd, buf, got, p.length - got, p.at + got);
      if (!n) return undefined;
      got += n;
    }
    try {
      const body = new Uint8Array(p.squeezed ? inflateRawSync(buf) : buf);
      return hashOf(body) === hash ? body : undefined;
    } catch {
      return undefined;
    }
  }

  close(): void {
    fs.closeSync(this.fd);
  }
}

/**
 * A pile kept in one file, and in a second one somewhere else if you like. Whatever
 * either of them is missing is filled in from the other when they are opened.
 */
export class FileStore implements Store {
  private files: PileFile[];
  private seen = new Set<string>();
  private all: string[] = [];
  /** Things a grown-up may want to know, such as a second copy that could not be written. */
  warnings: string[] = [];
  readonly file: string;

  constructor(file: string, second?: string, disk: Disk = realDisk) {
    this.file = file;
    this.files = [new PileFile(file, disk)];
    if (second) {
      try { this.files.push(new PileFile(second, disk)); } catch (e) { this.warnings.push(`The second copy could not be opened: ${(e as Error).message}`); }
    }
    for (const f of this.files) this.learn(f.lines);
    this.heal();
  }

  private learn(lines: string[]): string[] {
    const news: string[] = [];
    for (const l of lines) {
      const k = hashOf(l);
      if (this.seen.has(k)) continue;
      this.seen.add(k);
      this.all.push(l);
      news.push(l);
    }
    return news;
  }

  private heal(): void {
    if (this.files.length < 2) return;
    const blobs = new Set(this.files.flatMap((f) => [...f.places.keys()]));
    for (const f of this.files) {
      const has = new Set(f.lines);
      const missing = this.all.filter((l) => !has.has(l)).map((l) => PileFile.pack(RECORD, utf8(l)));
      for (const h of blobs) if (!f.places.has(h)) { const b = this.blob(h); if (b) missing.unshift(PileFile.pack(BLOB, b)); }
      if (missing.length) try { f.append(missing); } catch (e) { this.warnings.push(`A copy could not be filled in: ${(e as Error).message}`); }
    }
  }

  add(records: string[], blobs: Uint8Array[] = []): void {
    const entries = [
      ...blobs.filter((b) => !this.hasBlob(hashOf(b))).map((b) => PileFile.pack(BLOB, b)),
      ...records.map((r) => PileFile.pack(RECORD, utf8(r))),
    ];
    if (!entries.length) return;
    let safe = false;
    let trouble: unknown;
    for (const f of this.files) {
      try {
        f.append(entries);
        safe = true;
      } catch (e) {
        trouble = e;
        this.warnings.push(`${f.file}: ${(e as Error).message}`);
      }
    }
    // Only say it is kept when at least one disk has said so.
    if (!safe) throw trouble;
    this.learn(records);
  }

  /** Picks up what another program added to the same file. */
  refresh(): string[] {
    return this.files.flatMap((f) => this.learn(f.refresh()));
  }

  records(): string[] { return this.all; }
  blob(hash: string): Uint8Array | undefined {
    for (const f of this.files) { const b = f.blob(hash); if (b) return b; }
    return undefined;
  }
  hasBlob(hash: string): boolean { return this.files.some((f) => f.places.has(hash)); }
  blobs(): string[] { return [...new Set(this.files.flatMap((f) => [...f.places.keys()]))]; }
  get damaged(): number { return this.files.reduce((n, f) => n + f.damaged + f.tail, 0); }
  close(): void { this.files.forEach((f) => f.close()); }
}

/** A whole pile as the bytes of one file: for a USB stick, an email or a friend. */
export function packPile(records: string[], blobs: Uint8Array[]): Uint8Array {
  return Buffer.concat([HEAD, ...blobs.map((b) => PileFile.pack(BLOB, b)), ...records.map((r) => PileFile.pack(RECORD, utf8(r)))]);
}

export const looksLikePile = (b: Uint8Array): boolean => Buffer.from(b.subarray(0, HEAD.length)).equals(HEAD);

/** Reads such a file. Damaged parts are skipped, the rest is used. */
export function openPile(bytes: Uint8Array): { records: string[]; blobs: Uint8Array[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-in-"));
  try {
    const file = path.join(dir, "in.g4k");
    fs.writeFileSync(file, bytes);
    const s = new FileStore(file);
    const out = { records: s.records().slice(), blobs: s.blobs().map((h) => s.blob(h)!).filter(Boolean) };
    s.close();
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
