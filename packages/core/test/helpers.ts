import { MAIN, MemoryStore, Project, text, utf8 } from "../src/index.ts";
import type { Files, Seen } from "../src/index.ts";

export const files = (o: Record<string, string>): Files => new Map(Object.entries(o).map(([k, v]) => [k, utf8(v)]));
export const read = (p: Project, name: string, lane = MAIN): string => text(p.filesAt(lane).get(name) ?? utf8("<missing>"));

let clock = Date.parse("2026-01-05T09:00:00Z");
export const tick = (ms = 1000): number => (clock += ms);

export function start(o: Record<string, string>, who = "Ada"): Project {
  return Project.create(new MemoryStore(), "dev0", who, { id: "p1", name: "Test", kind: "code", color: "red" }, files(o), tick());
}

/** The same project on another computer. */
export function copyTo(p: Project, device: string): Project {
  const s = new MemoryStore();
  s.add(p.store.records(), p.store.blobs().map((h) => p.store.blob(h)!));
  return Project.open(s, device);
}

/** Put two piles together, both ways. */
export function together(a: Project, b: Project): void {
  const ra = a.store.records().slice(), rb = b.store.records().slice();
  const ba = a.store.blobs().map((h) => a.store.blob(h)!), bb = b.store.blobs().map((h) => b.store.blob(h)!);
  a.absorb(rb, bb);
  b.absorb(ra, ba);
}

/** Two people change the same start at the same time, then it comes together. */
export function both(name: string, base: string, ada: string, bo: string): { text: string; project: Project; choices: number } {
  const a = start({ [name]: base });
  const b = copyTo(a, "dev1");
  const at: Seen = a.view(MAIN).seen;
  a.save(MAIN, files({ [name]: ada }), { who: "Ada", base: at, when: tick() });
  b.save(MAIN, files({ [name]: bo }), { who: "Bo", base: at, when: tick() });
  together(a, b);
  const x = read(a, name), y = read(b, name);
  if (x !== y) throw new Error(`Two computers disagree:\n${x}\n-----\n${y}`);
  return { text: x, project: a, choices: a.choices(MAIN).length };
}
