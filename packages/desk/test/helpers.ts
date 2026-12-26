import { MAIN, MemoryStore, Project, stepsOf, text, utf8 } from "@git4kids/core";
import { act } from "../src/desk.ts";
import { sayFacts } from "../src/words.ts";

export const code = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\nnine\nten\n";
let now = Date.parse("2026-01-05T09:00:00Z");
export const later = (ms = 1000) => (now += ms);

/** One kid, one project, and the buttons on the screen. */
export function make(start: string | null = code) {
  const p = Project.create(new MemoryStore(), "dev0", "Ada", { id: "x", name: "T", kind: "code", color: "" }, start === null ? new Map() : new Map([["a.py", utf8(start)]]), later());
  const read = (lane = MAIN) => text(p.filesAt(lane).get("a.py")!);
  const write = (t: string, lane = MAIN, ms = 1000) => p.save(lane, new Map([["a.py", utf8(t)]]), { who: "Ada", base: p.view(lane).seen, when: later(ms) });
  const press = (a: Parameters<typeof act>[2]) => act(p, "Ada", a, later());
  const steps = (lane = MAIN) => stepsOf(p, lane);
  const say = (lane = MAIN) => steps(lane).map((s) => `${s.off ? `(${s.off}) ` : ""}${sayFacts(s.facts, "en")}`);
  return { p, read, write, press, steps, say };
}

/** A copy on another computer, and the way back. */
export function copyOf(p: Project, device: string): Project {
  const store = new MemoryStore();
  store.add(p.store.records(), p.store.blobs().map((h) => p.store.blob(h)!));
  return Project.open(store, device);
}
export function together(...all: Project[]): void {
  for (const a of all) for (const b of all) if (a !== b) a.absorb(b.store.records(), b.store.blobs().map((h) => b.store.blob(h)!));
}
