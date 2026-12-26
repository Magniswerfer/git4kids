// The piles of a whole hub. They are read when somebody asks for them, and let go when it is quiet.
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { Project } from "@git4kids/core";
import type { Info } from "@git4kids/core";
import { FileStore } from "@git4kids/core/node";
import { Oops } from "@git4kids/desk";

const MOST_OPEN = 150;

export class Piles {
  private dir: string;
  private second?: string;
  private open = new Map<string, { p: Project; store: FileStore }>();

  constructor(dir: string, second?: string) {
    this.dir = path.join(dir, "piles");
    this.second = second ? path.join(second, "piles") : undefined;
    fs.mkdirSync(this.dir, { recursive: true });
    if (this.second) fs.mkdirSync(this.second, { recursive: true });
  }

  private at(id: string, dir = this.dir): string {
    if (!/^[\w-]{4,64}$/.test(id)) throw new Oops("There is nothing here", 404);
    return path.join(dir, id.slice(0, 2), `${id}.g4k`);
  }
  private store(id: string): FileStore {
    fs.mkdirSync(path.dirname(this.at(id)), { recursive: true });
    if (this.second) fs.mkdirSync(path.dirname(this.at(id, this.second)), { recursive: true });
    return new FileStore(this.at(id), this.second ? this.at(id, this.second) : undefined);
  }
  /** Each project here has a device name of its own, so a copy of it never counts in the same strand. */
  private device = (id: string): string => `hub${id.replace(/\W/g, "").slice(0, 12)}`;

  has(id: string): boolean { return this.open.has(id) || fs.existsSync(this.at(id)) || (!!this.second && fs.existsSync(this.at(id, this.second))); }

  get(id: string): Project {
    const o = this.open.get(id);
    if (o) { this.open.delete(id); this.open.set(id, o); return o.p; }
    if (!this.has(id)) throw new Oops("There is nothing here", 404);
    const store = this.store(id);
    return this.put(id, Project.open(store, this.device(id)), store);
  }

  private put(id: string, p: Project, store: FileStore): Project {
    this.open.set(id, { p, store });
    for (const [old, o] of this.open) { if (this.open.size <= MOST_OPEN) break; if (old !== id) { o.store.close(); this.open.delete(old); } }
    return p;
  }

  /** A pile from its first records, for a project that comes from somewhere else. */
  begin(id: string, records: string[], blobs: Uint8Array[] = []): Project {
    const store = this.store(id);
    try {
      store.add(records, blobs);
      return this.put(id, Project.open(store, this.device(id)), store);
    } catch (e) { store.close(); throw e; }
  }
  create(who: string, info: Info, files: Map<string, Uint8Array>): Project {
    const store = this.store(info.id);
    return this.put(info.id, Project.create(store, this.device(info.id), who, info, files), store);
  }

  /** The one place in git4kids where something is really gone afterwards. */
  erase(id: string): void {
    this.open.get(id)?.store.close();
    this.open.delete(id);
    fs.rmSync(this.at(id), { force: true });
    if (this.second) fs.rmSync(this.at(id, this.second), { force: true });
  }
  close(): void { for (const o of this.open.values()) o.store.close(); this.open.clear(); }
}
export const newProjectId = (): string => randomBytes(8).toString("hex");
