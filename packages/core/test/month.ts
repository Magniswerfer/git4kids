// How often does a kid get asked something? Plays months of teamwork and counts.
//   node packages/core/test/month.ts [teams]
import { execFile } from "node:child_process";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";
import { MAIN, ROOT, MemoryStore, Project, hashOf, text, utf8 } from "../src/index.ts";
import type { Files, Seen, Thing } from "../src/index.ts";
import { useNodeHash } from "../src/node.ts";
import { openSb3 } from "../src/formats/scratch.ts";
import { addCostume, addScript, b, dice, emptyProject, emptyTarget, packSb3, pictureName, svg } from "../src/kit.ts";
import type { Assets } from "../src/kit.ts";
import { copyTo, together } from "./helpers.ts";
import { codeEdit, firstCode, scratchEdit } from "./kid.ts";
import { checkSb3 } from "./check.ts";

useNodeHash();
type J = Record<string, any>;

export interface Setup {
  name: string;
  kind: "scratch" | "code";
  kids: number;
  /** Work sessions per kid in a month, and things done in each. */
  sessions: number;
  edits: number;
  /** "live": everyone online. "after": put together when the session ends. "weekly": once a week, by USB stick. */
  sync: "live" | "after" | "weekly";
  ownCorner: number;
  /** How often everyone works at the very same time, rather than taking turns. */
  sameTime: number;
}

export function firstGame(): Files {
  const d = dice(5), json = emptyProject(), assets: Assets = {}, md5 = pictureName(hashOf);
  addCostume(json.targets[0], assets, { name: "sky", svg: svg("<g/>", 480, 360), cx: 240, cy: 180 }, md5);
  json.targets[0].variables["first-score"] = ["score", 0];
  ["Cat", "Dog", "Star"].forEach((n, i) => {
    const t = emptyTarget(n, i + 1);
    addCostume(t, assets, { name: "costume1", svg: svg(`<circle r="${10 + i}"/>`), cx: 0, cy: 0 }, md5);
    addCostume(t, assets, { name: "costume2", svg: svg(`<circle r="${20 + i}"/>`), cx: 0, cy: 0 }, md5);
    addScript(t, [b("event_whenflagclicked"), b("motion_gotoxy", { X: 0, Y: 0 }), b("control_forever", {}, { do: [b("motion_movesteps", { STEPS: 10 }), b("motion_ifonedgebounce")] })], d);
    addScript(t, [b("event_whenkeypressed", {}, { fields: { KEY_OPTION: ["space", null] } }), b("looks_say", { MESSAGE: "Hi" }), b("control_wait", { DURATION: 1 }), b("looks_hide")], d, 40, 400);
    json.targets.push(t);
  });
  return new Map([["Game.sb3", packSb3(json, assets)]]);
}

export interface Outcome { choices: number; mentioned: number; saves: number; edits: number; kept: number; moments: number; what: string[]; trouble: string[] }

/** What a line or block says, without who made it. */
const says = (things: Map<string, Thing>, id: string): string => {
  const t = things.get(id)!;
  if (t.kind === "line") return String(t.props.t).trim();
  return JSON.stringify(Object.entries(t.props).filter(([k, v]) => k[0] !== "~" && v !== null).sort());
};

const under = (state: { nodes: Map<string, { parent: string }> }, id: string, top: string): boolean => {
  for (let at = id; at; at = state.nodes.get(at)?.parent ?? "") if (at === top) return true;
  return false;
};

/** What can really be seen, reached from the top. Hidden things stay in the map, so the map alone will not do. */
function visible(things: Map<string, Thing>): Set<string> {
  const out = new Set<string>();
  const walk = (id: string) => { out.add(id); const t = things.get(id)!; for (const s in t.kids) t.kids[s].forEach(walk); };
  walk(ROOT);
  return out;
}

/**
 * The promise, checked from the outside: everything anyone ever made is still on show, unless
 * a person took it away. Being tucked away behind an open choice, or being the second of two
 * identical twins, is fine. Anything else is lost work.
 *
 * `folded`: twins that became one for good when somebody saved. That an identical one was in plain
 * sight is checked there and then; what happens to that one afterwards is checked here like the rest.
 */
function nothingVanished(p: Project, takenAway: Set<string>, folded: Set<string>): void {
  const shown = p.shown(MAIN);
  const there = new Set<string>();
  const onShow = visible(shown.things);
  for (const id of onShow) there.add(says(shown.things, id));
  const waiting = new Set<string>();
  const wait = (id: string) => { const n = shown.state.nodes.get(id); if (!n || waiting.has(id)) return; waiting.add(id); for (const l of n.kids.values()) l.forEach(wait); };
  shown.waiting.forEach(wait);
  for (const c of shown.choices) wait(c.thing);
  for (const n of shown.state.nodes.values()) {
    if ((n.kind !== "line" && n.kind !== "block") || onShow.has(n.id) || takenAway.has(n.id) || folded.has(n.id) || waiting.has(n.id)) continue;
    let gone = false;
    for (let at = n.parent; at && !gone; at = shown.state.nodes.get(at)?.parent ?? "") gone = takenAway.has(at) || folded.has(at) || waiting.has(at);
    if (gone) continue;
    const mine: Thing = { id: n.id, kind: n.kind, kids: {}, props: Object.fromEntries([...n.now].map(([k, e]) => [k, e[e.length - 1].val])) };
    const say = says(new Map([[n.id, mine]]), n.id);
    if (say && !there.has(say)) throw new Error(`LOST WORK: ${n.kind} ${n.id} by ${n.addedBy.who}: ${say.slice(0, 200)}`);
  }
}

/** One team, one month. Throws if anything is ever lost, broken, or different between computers. */
export function month(s: Setup, seed: number): Outcome {
  const d = dice(seed);
  const file = s.kind === "scratch" ? "Game.sb3" : "game.py";
  const first: Files = s.kind === "scratch" ? firstGame() : new Map([[file, utf8(firstCode)]]);
  let when = Date.parse("2026-01-05T09:00:00Z");
  const kids: Project[] = [Project.create(new MemoryStore(), "d0", "kid0", { id: "p", name: "G", kind: s.kind, color: "" }, first, when)];
  for (let i = 1; i < s.kids; i++) kids.push(copyTo(kids[0], `d${i}`));
  const asked = new Set<string>();
  const mentioned = new Set<string>();
  const what: string[] = [];
  const takenAway = new Set<string>();
  const folded = new Set<string>();
  let saves = 0, edits = 0;
  const syncAll = () => {
    for (let i = 1; i < kids.length; i++) together(kids[0], kids[i]);
    for (let i = 1; i < kids.length; i++) together(kids[0], kids[i]);
  };
  const lookAt = (p: Project, who: string) => {
    for (const c of p.choices(MAIN)) {
      if (asked.has(c.id)) continue;
      if (c.small) { mentioned.add(c.id); continue; }
      asked.add(c.id);
      what.push(`${c.kind} ${c.key}: ${JSON.stringify(c.before)} -> ${c.options.map((o) => `${o.who} ${JSON.stringify(o.value)}`).join(" | ")}`.slice(0, 260));
      const pick = d() < 0.5 ? 0 : c.options.length - 1, still = p.choices(MAIN).find((x) => x.id === c.id);
      if (!still) continue; // the answer to another one settled this one too
      for (const op of still.picks[pick]) if (op.o === "del") op.ids.forEach((id) => takenAway.add(id));
      p.choose(MAIN, who, c.id, pick, when);
    }
  };

  for (let n = 0; n < s.sessions; n++) {
    const sameTime = d() < s.sameTime;
    // What each kid has open in their editor. Editors do not notice when the file changes.
    const open = kids.map((p) => ({ files: p.filesAt(MAIN), seen: p.view(MAIN).seen as Seen, d: dice(Math.floor(d() * 1e9)) }));
    const work = (i: number) => {
      const o = open[i];
      when += 20_000;
      let bytes: Uint8Array;
      const kidsN = kids.length;
      if (s.kind === "scratch") {
        const { json, files } = openSb3(o.files.get(file)!)!;
        const { "project.json": _, ...assets } = files;
        scratchEdit(json, assets, o.d, { ownCorner: s.ownCorner, own: (_n, k) => k % kidsN === i });
        bytes = packSb3(json, assets);
      } else bytes = utf8(codeEdit(text(o.files.get(file)!), o.d, (line, of) => Math.min(kidsN - 1, Math.floor((line / of) * kidsN)) === i, s.ownCorner));
      edits++;
      const files = new Map([[file, bytes]]);
      const { things } = kids[i].shownAt(MAIN, o.seen), onScreen = visible(things);
      let sayings: Set<string> | null = null;
      const r = kids[i].save(MAIN, files, { who: `kid${i}`, base: o.seen, when });
      if (r.is === "saved") {
        saves++;
        // Only what was really on this kid's screen can have been taken away by this kid.
        for (const op of r.change.ops) if (op.o === "del") for (const id of op.ids) {
          if (onScreen.has(id)) { takenAway.add(id); continue; }
          const hidden = things.get(id);
          if (!hidden || (hidden.kind !== "line" && hidden.kind !== "block")) continue;
          sayings ??= new Set([...onScreen].map((x) => says(things, x)));
          if (!sayings.has(says(things, id))) {
            // Not a twin. Then it has to be back in the project straight away.
            const after = kids[i].shown(MAIN);
            if (visible(after.things).has(id) || [...after.waiting].some((w) => under(after.state, id, w))) continue;
            throw new Error(`LOST WORK: kid${i} never saw ${hidden.kind} ${id}, and saving took it away: ${says(things, id).slice(0, 200)}`);
          }
          folded.add(id);
        }
      }
      if (r.is === "old") throw new Error("a known base is never an old copy");
      o.files = files;
      o.seen = r.moment;
      if (s.sync === "live") {
        syncAll();
        // Our own editor shows friends' work as it comes in; Scratch does not until it is opened again.
        if (s.kind === "code") for (let k = 0; k < kids.length; k++) { open[k].files = kids[k].filesAt(MAIN); open[k].seen = kids[k].view(MAIN).seen; }
      }
    };
    if (sameTime) for (let e = 0; e < s.edits; e++) for (let i = 0; i < kids.length; i++) work(i);
    else for (let i = 0; i < kids.length; i++) {
      open[i].files = kids[i].filesAt(MAIN);
      open[i].seen = kids[i].view(MAIN).seen;
      for (let e = 0; e < s.edits; e++) work(i);
      if (s.sync !== "weekly") syncAll();
    }
    if (s.sync !== "weekly" || n % 5 === 4 || n === s.sessions - 1) syncAll();
    if (s.kind === "scratch") for (const p of kids) { const x = openSb3(p.filesAt(MAIN).get(file)!)!; checkSb3(x.json, x.files); }
    lookAt(kids[n % kids.length], `kid${n % kids.length}`);
    if (s.sync !== "weekly") syncAll();
  }
  syncAll();
  nothingVanished(kids[0], takenAway, folded);
  const shapes = kids.map((p) => hashOf(p.filesAt(MAIN).get(file)!));
  if (new Set(shapes).size !== 1) throw new Error("computers disagree");
  const trouble = kids.flatMap((p) => p.problems);
  return { choices: asked.size, mentioned: mentioned.size, saves, edits, kept: trouble.length, moments: kids[0].view(MAIN).changes.length, what, trouble };
}

const usual = { sessions: 20, edits: 25, ownCorner: 0.8, sameTime: 0.5 };
export const SETUPS: Setup[] = [
  { name: "Scratch, 2 kids, both online", kind: "scratch", kids: 2, sync: "live", ...usual },
  { name: "Scratch, 2 kids, offline until the end", kind: "scratch", kids: 2, sync: "after", ...usual },
  { name: "Scratch, 3 kids, offline until the end", kind: "scratch", kids: 3, sync: "after", ...usual },
  { name: "Scratch, 2 kids, USB stick once a week", kind: "scratch", kids: 2, sync: "weekly", ...usual },
  { name: "Scratch, 2 kids, always in each other's way", kind: "scratch", kids: 2, sync: "after", ...usual, ownCorner: 0, sameTime: 1 },
  { name: "Python, 2 kids, both online", kind: "code", kids: 2, sync: "live", ...usual },
  { name: "Python, 2 kids, offline until the end", kind: "code", kids: 2, sync: "after", ...usual },
  { name: "Python, 3 kids, offline until the end", kind: "code", kids: 3, sync: "after", ...usual },
  { name: "Python, 2 kids, USB stick once a week", kind: "code", kids: 2, sync: "weekly", ...usual },
  { name: "Python, 2 kids, always in each other's way", kind: "code", kids: 2, sync: "after", ...usual, ownCorner: 0, sameTime: 1 },
];

if (process.argv[1]?.endsWith("month.ts")) {
  if (process.argv[2] === "--one") {
    const [i, seed] = process.argv.slice(3).map(Number);
    try { console.log(JSON.stringify(month(SETUPS[i], seed))); } catch (e) { console.log(JSON.stringify({ failed: String((e as Error).stack).slice(0, 700) })); }
  } else {
    const teams = Number(process.argv[2] ?? 4);
    console.log(`${teams} teams each, one month: 20 sessions with 25 things done in each, per kid\n`);
    console.log(`${"".padEnd(46)}${"saves".padStart(7)}${"asked".padStart(7)}${"per kid".padStart(9)}${"by itself".padStart(11)}${"mentioned".padStart(11)}${"whole".padStart(7)}`);
    const jobs = SETUPS.flatMap((_, i) => Array.from({ length: teams }, (_x, t) => [i, 1000 + t * 7]));
    const got: (Outcome & { failed?: string })[][] = SETUPS.map(() => []);
    const run = promisify(execFile);
    let shown = 0;
    const worker = async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        const { stdout } = await run(process.execPath, [process.argv[1], "--one", ...j.map(String)], { maxBuffer: 1e8 });
        got[j[0]].push(JSON.parse(stdout));
        while (shown < SETUPS.length && got[shown].length === teams) {
          const s = SETUPS[shown], r = got[shown++];
          const bad = r.filter((x) => x.failed);
          bad.forEach((x) => console.log(`${s.name}: FAILED ${x.failed}`));
          const sum = (k: "choices" | "saves" | "kept" | "mentioned") => r.reduce((n, x) => n + (x[k] ?? 0), 0);
          console.log(`${s.name.padEnd(46)}${String(sum("saves")).padStart(7)}${String(sum("choices")).padStart(7)}${(sum("choices") / teams / s.kids).toFixed(2).padStart(9)}${`${(100 - (100 * sum("choices")) / sum("saves")).toFixed(2)}%`.padStart(11)}${(sum("mentioned") / teams / s.kids).toFixed(2).padStart(11)}${String(sum("kept")).padStart(7)}`);
        }
      }
    };
    await Promise.all(Array.from({ length: availableParallelism() }, worker));
  }
}
