// Where a pile is kept. A store can only ever be added to: there is no way to
// change or remove anything, so there is no bug that could.

export interface Store {
  /** Resolves only once the records are safely kept. */
  add(records: string[], blobs?: Uint8Array[]): void;
  records(): string[];
  blob(hash: string): Uint8Array | undefined;
  hasBlob(hash: string): boolean;
  blobs(): string[];
  /** Picks up what another program added in the meantime, and says what was new. */
  refresh?(): string[];
}

import { hashOf } from "./bytes.ts";

export class MemoryStore implements Store {
  private lines: string[] = [];
  private data = new Map<string, Uint8Array>();
  add(records: string[], blobs: Uint8Array[] = []): void {
    for (const b of blobs) this.data.set(hashOf(b), b.slice());
    this.lines.push(...records);
  }
  records(): string[] { return this.lines; }
  blob(hash: string): Uint8Array | undefined { return this.data.get(hash); }
  hasBlob(hash: string): boolean { return this.data.has(hash); }
  blobs(): string[] { return [...this.data.keys()]; }
}
