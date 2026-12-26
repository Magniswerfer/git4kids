// Scratch projects (.sb3): sprites, scripts, blocks, costumes, sounds and variables.
import { unzipSync, zipSync } from "fflate";
import { hashOf, text, utf8 } from "../bytes.ts";
import { diffThings } from "../difftree.ts";
import { inOrder } from "../state.ts";
import type { Json, Thing } from "../types.ts";
import { ROOT } from "../types.ts";
import { at, everyId, hideTwinRuns, hideTwinScripts, kids, madeApart, sayBlock, settleSlot, spreadOut } from "./blocks.ts";
import type { Format, ReadTo, Shown, Things } from "./format.ts";
import { addMark } from "./format.ts";

type J = Record<string, any>;

const MAX_UNZIPPED = 300_000_000;
export const VAR = 12, LIST = 13, CAST = 11;

/** Menus whose text is really the name of something in the project. */
const NAMES: Record<string, ["costume" | "backdrop" | "sound" | "sprite", string]> = {
  looks_costume: ["costume", "COSTUME"],
  looks_backdrops: ["backdrop", "BACKDROP"],
  event_whenbackdropswitchesto: ["backdrop", "BACKDROP"],
  sound_sounds_menu: ["sound", "SOUND_MENU"],
  motion_goto_menu: ["sprite", "TO"],
  motion_glideto_menu: ["sprite", "TO"],
  motion_pointtowards_menu: ["sprite", "TOWARDS"],
  sensing_touchingobjectmenu: ["sprite", "TOUCHINGOBJECTMENU"],
  sensing_distancetomenu: ["sprite", "DISTANCETOMENU"],
  sensing_of_object_menu: ["sprite", "OBJECT"],
  control_create_clone_of_menu: ["sprite", "CLONE_OPTION"],
};
const REF_FIELDS: Record<string, string> = { VARIABLE: "v", LIST: "l", BROADCAST_OPTION: "b" };
const KNOWN_EXTENSIONS = ["pen", "music", "videoSensing", "text2speech", "translate", "makeymakey", "microbit", "ev3", "boost", "wedo2", "gdxfor"];
const TARGET_KEYS = new Set(["isStage", "name", "variables", "lists", "broadcasts", "blocks", "comments", "currentCostume", "costumes", "sounds"]);
const HATS = /^(event_when|control_start_as_clone$|procedures_definition$)|_when[A-Za-z]/;
const CAPS = new Set(["control_forever", "control_delete_this_clone"]);

export const isHat = (t: Thing): boolean => HATS.test(String(t.props.op));
const isCap = (t: Thing): boolean => CAPS.has(String(t.props.op)) || (t.props.op === "control_stop" && t.props["f:STOP_OPTION"] !== "other scripts in sprite" && t.props["f:STOP_OPTION"] !== "other scripts in stage");
const tail = (id: string): string => id.slice(id.indexOf("/") + 1);

/** The ids of the blocks and the pictures in a Scratch file. */
export function marksOfSb3(bytes: Uint8Array): Set<string> {
  const out = new Set<string>();
  for (const t of openSb3(bytes)?.json.targets ?? []) {
    for (const b of Object.keys(t.blocks ?? {})) out.add(b);
    for (const m of [...(t.costumes ?? []), ...(t.sounds ?? [])]) if (m.assetId) out.add(String(m.assetId));
  }
  return out;
}

// Scratch tells nobody which version of a file it has open. So every file that is handed out carries a
// number of its own, tucked in behind the decimals of the stage's video setting: 50 becomes 50.00001234.
// Scratch keeps that setting as it is, shows it to nobody, and only uses it to dim the camera picture.
const STEP = 1e-13;
const neat = (v: number): number => Math.round(v * 1000) / 1000;
const stamped = (v: Json, stamp: number): Json => (typeof v === "number" && v >= 0 && v <= 100 && neat(v) === v ? v + stamp * STEP : v);
function unstamp(v: Json): { value: Json; stamp: number } {
  if (typeof v !== "number" || v < 0 || v > 101) return { value: v, stamp: 0 };
  const value = neat(v), stamp = Math.round((v - value) / STEP);
  return stamp > 0 && stamp < 2 ** 30 && Math.abs(value + stamp * STEP - v) < STEP / 3 ? { value, stamp } : { value: v, stamp: 0 };
}

/** The number a Scratch file carries: 0 when there is none, null when that says nothing. */
export function stampOfSb3(bytes: Uint8Array): number | null {
  try {
    const json = JSON.parse(text(unzipSync(bytes, { filter: (f) => f.name === "project.json" && f.originalSize < MAX_UNZIPPED })["project.json"])) as J;
    const { stamp } = unstamp(json.targets.find((t: J) => t.isStage).videoTransparency);
    // A game with the camera on may have changed the setting while it ran.
    return stamp || ((json.extensions ?? []).includes("videoSensing") ? null : 0);
  } catch {
    return null;
  }
}

export function openSb3(bytes: Uint8Array): { json: J; files: Record<string, Uint8Array> } | null {
  try {
    let total = 0;
    const files = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new Error("too big");
        return true;
      },
    });
    const pj = files["project.json"];
    if (!pj) return null;
    const json = JSON.parse(text(pj)) as J;
    return Array.isArray(json.targets) && json.targets.some((t: J) => t.isStage) ? { json, files } : null;
  } catch {
    return null;
  }
}

export const scratchFormat: Format = {
  kind: "scratch",

  read(name, bytes, to) {
    const sb3 = openSb3(bytes);
    if (!sb3) return null;
    const { json, files } = sb3;
    const file: Thing = { id: to.was?.id ?? `f:${to.mint()}`, kind: "scratch", props: { name, "~meta": json.meta ?? {} }, kids: {} };
    to.out.set(file.id, file);
    for (const e of json.extensions ?? []) file.props[`ext:${e}`] = true;
    const more = Object.fromEntries(Object.entries(json).filter(([k]) => !["targets", "monitors", "extensions", "meta"].includes(k)));
    if (Object.keys(more).length) file.props["~more"] = more as Json;

    const ids = matchTargets(json.targets, to);
    const everyone: Everyone = { json, ids, before: to.before };
    const targets = json.targets.map((t: J, i: number) => new TargetReader(t, ids[i], to, files, everyone).read());
    if (targets.length) file.kids.targets = targets;

    const monitors = (json.monitors ?? []).map((m: J, i: number) => {
      const id = `${file.id}/m:${m.id}:${m.spriteName ?? ""}`;
      if (to.out.has(id)) return null;
      void i;
      to.out.set(id, { id, kind: "monitor", props: { "~m": m as Json }, kids: {} });
      return id;
    }).filter(Boolean) as string[];
    if (monitors.length) file.kids.monitors = keepOrder(kids(to.was, "monitors"), monitors);
    return file;
  },

  write(file, things, blob, stamp) {
    const { json, assets } = toProjectJson(file, things);
    if (stamp) for (const t of json.targets) if (t.isStage && t.videoTransparency !== undefined) t.videoTransparency = stamped(t.videoTransparency, stamp);
    const zip: Record<string, Uint8Array> = { "project.json": utf8(JSON.stringify(json)) };
    for (const [n, hash] of assets) if (!zip[n]) zip[n] = blob(hash);
    return zipSync(zip, { level: 6, mtime: new Date(1980, 0, 2) });
  },

  equal(a, b) {
    const read = (bytes: Uint8Array, was?: { t: Thing; out: Things }) => {
      const out: Things = new Map();
      let n = 0;
      const t = scratchFormat.read("x", bytes, { was: was?.t, before: was?.out ?? new Map(), out, mint: () => `n${n++}${was ? "b" : "a"}`, keepBlob: hashOf });
      if (!t) return null;
      out.set(ROOT, { id: ROOT, kind: "project", props: {}, kids: { files: [t.id] } });
      return { t, out };
    };
    const x = read(a), y = x && read(b, x);
    return !!x && !!y && diffThings(x.out, y.out).every((op) => op.o === "set" && (op.key === "~meta" || op.key.startsWith("ext:") || op.key === "~p:layerOrder"));
  },

  tidy: (file, shown) => tidyScratch(file, shown),

  marks(bytes) {
    const out: Things = new Map();
    let n = 0;
    const file = scratchFormat.read("x", bytes, { before: new Map(), out, mint: () => `n${n++}`, keepBlob: hashOf });
    return file ? scratchFormat.marksOf!(file, out) : new Map([[hashOf(bytes), 1]]);
  },

  marksOf(file, out) {
    const m = new Map<string, number>();
    // Only names, and the ids Scratch itself gave: ids made up here differ from one reading to the next.
    const label = (t: Thing): string => (t.kind === "stage" || t.kind === "sprite" || t.kind === "costume" || t.kind === "sound" ? String(t.props.name) : t.kind === "script" ? "" : tail(t.id));
    for (const tid of kids(file, "targets")) {
      const target = at(out, tid);
      const walk = (t: Thing, prev: string) => {
        const props = Object.keys(t.props).filter((k) => k[0] !== "~" && t.props[k] !== null).sort().map((k) => `${k}=${JSON.stringify(t.props[k]).replace(/"ref":"((?:[^"\\]|\\.)*)"/g, (_, r) => { const id = JSON.parse(`"${r}"`) as string, to = out.get(id); return `"ref":${JSON.stringify(to ? label(to) : tail(id))}`; })}`).join();
        if (t.kind !== "script") addMark(m, hashOf(`${target.props.name}|${label(t)}|${prev}|${props}`).slice(0, 16));
        for (const s in t.kids) { let p = `${label(t)}/${s}`; for (const k of t.kids[s]) { const x = at(out, k); walk(x, t.kind === "script" || t.kids[s].length > 1 ? p : ""); p = label(x); } }
      };
      walk(target, "");
    }
    return m;
  },
};

/** Keeps the old order for things whose order means nothing, so it never looks like a change. */
function keepOrder(old: string[], now: string[]): string[] {
  const has = new Set(now), had = new Set(old);
  return [...old.filter((x) => has.has(x)), ...now.filter((x) => !had.has(x))];
}

function matchTargets(targets: J[], to: ReadTo): string[] {
  const old = kids(to.was, "targets").map((id) => at(to.before, id));
  const free = new Set(old.map((t) => t.id));
  const ids = targets.map((t) => {
    const hit = old.find((o) => free.has(o.id) && (t.isStage ? o.kind === "stage" : o.kind === "sprite" && o.props.name === t.name));
    if (hit) free.delete(hit.id);
    return hit?.id ?? "";
  });
  // A sprite with a new name, but the same blocks or the same pictures, is the same sprite.
  targets.forEach((t, i) => {
    if (ids[i]) return;
    let best = "", most = 0;
    for (const id of free) {
      const o = at(to.before, id);
      if (o.kind === "stage") continue;
      const mine = new Set(everyId(to.before, id).map(tail));
      let score = Object.keys(t.blocks ?? {}).filter((b) => mine.has(b)).length * 2;
      const pics = new Set(kids(o, "costumes").map((c) => (at(to.before, c).props.pic as J).assetId));
      score += (t.costumes ?? []).filter((c: J) => pics.has(c.assetId)).length;
      if (score > most) { most = score; best = id; }
    }
    if (best) { ids[i] = best; free.delete(best); }
    else ids[i] = to.mint();
  });
  return ids;
}

interface Everyone { json: J; ids: string[]; before: Things }

class TargetReader {
  t: J; id: string; to: ReadTo; files: Record<string, Uint8Array>; all: Everyone;
  was: Thing | undefined;
  stageId: string;
  costumeIds: string[] = [];

  constructor(t: J, id: string, to: ReadTo, files: Record<string, Uint8Array>, all: Everyone) {
    this.t = t; this.id = id; this.to = to; this.files = files; this.all = all;
    this.was = to.before.get(id);
    this.stageId = all.ids[all.json.targets.findIndex((x: J) => x.isStage)];
  }

  private put(id: string, kind: string, props: Record<string, Json>, k: Record<string, string[]> = {}): string {
    this.to.out.set(id, { id, kind, props, kids: k });
    return id;
  }

  read(): string {
    const { t, id } = this;
    const me: Thing = { id, kind: t.isStage ? "stage" : "sprite", props: { name: t.name }, kids: {} };
    this.to.out.set(id, me);
    for (const k in t) if (!TARGET_KEYS.has(k)) me.props[`~p:${k}`] = k === "videoTransparency" ? unstamp(t[k]).value : t[k];
    const list = (slot: string, now: string[], ordered = false) => { if (now.length) me.kids[slot] = ordered ? now : keepOrder(kids(this.was, slot), now); };
    this.costumeIds = this.media("c", t.costumes ?? [], "costumes");
    list("costumes", this.costumeIds, true);
    if (this.costumeIds.length) me.props["~costume"] = this.costumeIds[Math.max(0, Math.min(t.currentCostume ?? 0, this.costumeIds.length - 1))];
    list("sounds", this.media("n", t.sounds ?? [], "sounds"), true);
    list("vars", Object.entries<any[]>(t.variables ?? {}).map(([v, [name, value, cloud]]) => this.put(`${id}/v:${v}`, "var", { name, "~value": value, ...(cloud ? { cloud: true } : {}) })));
    list("lists", Object.entries<any[]>(t.lists ?? {}).map(([v, [name, items]]) => this.put(`${id}/l:${v}`, "list", { name, items })));
    list("casts", Object.entries<string>(t.broadcasts ?? {}).map(([v, name]) => this.put(`${id}/b:${v}`, "cast", { name })));
    list("scripts", this.scripts());
    list("comments", Object.entries<J>(t.comments ?? {}).map(([c, v]) => this.put(`${id}/k:${c}`, "comment", {
      text: v.text ?? "", on: v.blockId && t.blocks?.[v.blockId] ? { ref: `${id}/${v.blockId}` } : null,
      "~place": { x: v.x ?? null, y: v.y ?? null, width: v.width ?? 200, height: v.height ?? 200, minimized: !!v.minimized },
    })));
    return id;
  }

  /** Costumes and sounds: matched by name first, then by picture. */
  private media(mark: string, items: J[], slot: string): string[] {
    const old = kids(this.was, slot).map((id) => at(this.to.before, id));
    const free = new Set(old);
    const ids: (string | null)[] = items.map((c) => {
      const hit = old.find((o) => free.has(o) && o.props.name === c.name);
      if (hit) free.delete(hit);
      return hit?.id ?? null;
    });
    return items.map((c, i) => {
      let id = ids[i];
      if (!id) {
        const hit = [...free].find((o) => (o.props.pic as J).assetId === c.assetId);
        if (hit) { free.delete(hit); id = hit.id; }
      }
      id ??= `${this.id}/${mark}:${this.to.mint()}`;
      const { name, ...rest } = c;
      const file = this.files[c.md5ext ?? `${c.assetId}.${c.dataFormat}`];
      const oldBlob = (this.to.before.get(id)?.props.pic as J | undefined);
      const blob = file ? this.to.keepBlob(file) : oldBlob?.assetId === c.assetId ? oldBlob?.blob ?? null : null;
      return this.put(id, mark === "c" ? "costume" : "sound", { name, pic: { ...rest, blob } });
    });
  }

  private scripts(): string[] {
    const blocks = (this.t.blocks ?? {}) as Record<string, any>;
    const tops = Object.keys(blocks).filter((b) => Array.isArray(blocks[b]) || (blocks[b].topLevel && !blocks[b].shadow));
    // Which script was each block in before?
    const home = new Map<string, string>();
    for (const s of kids(this.was, "scripts")) for (const b of everyId(this.to.before, s)) home.set(b, s);
    const taken = new Set<string>();
    const chains = tops.map((b) => ({ b, chain: this.chain(b, blocks) }));
    const claim = chains.map(({ b, chain }) => {
      const votes = new Map<string, number>();
      for (const c of chain) { const h = home.get(`${this.id}/${c}`); if (h) votes.set(h, (votes.get(h) ?? 0) + 1); }
      return { b, chain, votes: [...votes].sort((x, y) => y[1] - x[1]), id: "" };
    });
    for (const c of [...claim].sort((x, y) => (y.votes[0]?.[1] ?? 0) - (x.votes[0]?.[1] ?? 0))) {
      const s = c.votes.find(([v]) => !taken.has(v))?.[0];
      if (s) { c.id = s; taken.add(s); }
    }
    return claim.map((c) => {
      if (!c.id) {
        c.id = `${this.id}/s:${c.b}`;
        if (taken.has(c.id) || this.to.before.has(c.id)) c.id += `:${this.to.mint()}`;
        taken.add(c.id);
      }
      const top = blocks[c.b];
      const [x, y] = Array.isArray(top) ? [top[3], top[4]] : [top.x, top.y];
      return this.put(c.id, "script", { "~x": Math.round(x ?? 0), "~y": Math.round(y ?? 0) }, { do: c.chain.map((b) => this.block(b, blocks)) });
    });
  }

  private chain(first: string, blocks: Record<string, any>): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let b: string | null = first; b && blocks[b] && !seen.has(b); b = Array.isArray(blocks[b]) ? null : blocks[b].next) { seen.add(b); out.push(b); }
    return out;
  }

  private varRef(kind: string, vid: string): string {
    const key = kind === "v" ? "variables" : kind === "l" ? "lists" : "broadcasts";
    const mine = kind !== "b" && this.t[key] && vid in this.t[key];
    return `${mine ? this.id : this.stageId}/${kind}:${vid}`;
  }

  private prim(p: any[]): Json {
    if (p[0] === VAR) return { prim: VAR, ref: this.varRef("v", p[2]) };
    if (p[0] === LIST) return { prim: LIST, ref: this.varRef("l", p[2]) };
    if (p[0] === CAST) return { prim: CAST, ref: this.varRef("b", p[2]) };
    return p as Json;
  }

  private field(op: string, name: string, f: any[]): Json {
    if (REF_FIELDS[name] && typeof f[1] === "string") return { ref: this.varRef(REF_FIELDS[name], f[1]) };
    const n = NAMES[op];
    if (n && n[1] === name) {
      const hit = this.byName(n[0], String(f[0]));
      if (hit) return { ref: hit };
    }
    return f[1] === null || f[1] === undefined ? f[0] : [f[0], f[1]];
  }

  private byName(kind: string, name: string): string | null {
    if (kind === "sprite") {
      const i = this.all.json.targets.findIndex((t: J) => !t.isStage && t.name === name);
      return i >= 0 ? this.all.ids[i] : null;
    }
    const slot = kind === "sound" ? "sounds" : "costumes";
    const owner = kind === "backdrop" ? this.stageId : this.id;
    const src = kind === "backdrop" ? this.all.json.targets.find((t: J) => t.isStage) : this.t;
    const i = (src[slot] ?? []).findIndex((c: J) => c.name === name);
    if (i < 0) return null;
    // Media ids are settled per target; the target may not have been read yet, so look it up by its place.
    return `${owner}#${slot}:${i}`;
  }

  private block(sid: string, blocks: Record<string, any>): string {
    const id = `${this.id}/${sid}`;
    const b = blocks[sid];
    if (Array.isArray(b)) return this.put(id, "block", { op: "~var", "v:": this.prim(b) });
    const props: Record<string, Json> = { op: b.opcode };
    const k: Record<string, string[]> = {};
    if (b.shadow) props.shadow = true;
    for (const f in b.fields ?? {}) props[`f:${f}`] = this.field(b.opcode, f, b.fields[f]);
    const lit = (name: string, e: any): void => {
      if (e === null || e === undefined) return;
      if (Array.isArray(e)) {
        props[`${e[0] === VAR || e[0] === LIST ? "v" : "n"}:${name}`] = this.prim(e);
        return;
      }
      const c = blocks[e];
      if (!c) return;
      if (Array.isArray(c)) props[`v:${name}`] = this.prim(c);
      else if (/^SUBSTACK\d*$/.test(name)) k[`do:${name}`] = this.chain(e, blocks).map((x) => this.block(x, blocks));
      else if (c.shadow && !Object.keys(c.inputs ?? {}).length && c.opcode !== "procedures_prototype") {
        props[`m:${name}`] = { op: c.opcode, f: Object.fromEntries(Object.entries<any[]>(c.fields ?? {}).map(([n, v]) => [n, this.field(c.opcode, n, v)])) };
      } else k[`in:${name}`] = [this.block(e, blocks)];
    };
    for (const name in b.inputs ?? {}) {
      const inp = b.inputs[name];
      lit(name, inp[1]);
      if (inp[0] === 3) lit(name, inp[2]);
    }
    const m = b.mutation;
    if (b.opcode === "procedures_prototype" && m) {
      const list = (x: any) => { try { return JSON.parse(x ?? "[]"); } catch { return []; } };
      props.proto = { proccode: m.proccode, ids: list(m.argumentids), names: list(m.argumentnames), defaults: list(m.argumentdefaults), warp: m.warp === true || m.warp === "true" };
    } else if (b.opcode === "procedures_call" && m) {
      const home = Object.keys(blocks).find((x) => blocks[x].opcode === "procedures_prototype" && blocks[x].mutation?.proccode === m.proccode);
      if (home) props.call = { ref: `${this.id}/${home}` };
      else props.mut = m;
      if (m.return !== undefined) props.returns = m.return;
    } else if (m) props.mut = m;
    return this.put(id, "block", props, k);
  }
}

// ---------------------------------------------------------------------- names

/** Every {ref} in a thing's props, wherever it is tucked away. */
function eachRef(v: Json, fn: (ref: string) => Json | undefined): Json {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v;
  if (typeof v.ref === "string") {
    const r = fn(v.ref);
    return r === undefined ? v : r;
  }
  if (v.f && typeof v.f === "object") {
    const f = v.f as Record<string, Json>;
    const out: Record<string, Json> = {};
    let changed = false;
    for (const k in f) { out[k] = eachRef(f[k], fn); if (out[k] !== f[k]) changed = true; }
    return changed ? { ...v, f: out } : v;
  }
  return v;
}

function mapRefs(things: Things, ids: Iterable<string>, fn: (ref: string) => Json | undefined): void {
  for (const id of ids) {
    const t = things.get(id);
    if (!t || (t.kind !== "block" && t.kind !== "comment")) continue;
    for (const k in t.props) {
      const v = eachRef(t.props[k], fn);
      if (v !== t.props[k]) t.props[k] = v;
    }
  }
}

/** While reading, media refs are "3rd costume of that sprite". Swap in the real ids. */
export function settleMediaRefs(file: Thing, out: Things): void {
  mapRefs(out, everyId(out, file.id), (ref) => {
    const m = /^(.*)#(costumes|sounds):(\d+)$/.exec(ref);
    if (!m) return undefined;
    return { ref: kids(out.get(m[1]), m[2])[Number(m[3])] };
  });
}
const readPlain = scratchFormat.read;
scratchFormat.read = (name, bytes, to) => {
  const file = readPlain(name, bytes, to);
  if (file) settleMediaRefs(file, to.out);
  return file;
};

// --------------------------------------------------------------------- tidying

const layered = (targets: Thing[]): Thing[] => targets.filter((t) => t.kind === "sprite")
  .map((t, i) => ({ t, l: Number(t.props["~p:layerOrder"] ?? 999), i })).sort((a, b) => a.l - b.l || a.i - b.i).map((x) => x.t);

function tidyScratch(file: Thing, shown: Shown): void {
  const { things, state } = shown;
  const targets = kids(file, "targets").map((id) => at(things, id));
  const stage = targets.find((t) => t.kind === "stage");
  if (!stage) return;
  const born = (id: string) => state.nodes.get(id)?.addedBy;
  const older = (a: string, b: string) => { const x = born(a), y = born(b); return x && y ? inOrder(x, y) : 0; };

  // Two new sprites both on layer 2: count the layers again from the bottom.
  layered(targets).forEach((t, i) => { t.props["~p:layerOrder"] = i + 1; });
  stage.props["~p:layerOrder"] = 0;

  // Everyone calls their second sprite "Sprite2". Give the newer one the next free number.
  const spriteNames = new Set<string>();
  for (const t of targets.filter((x) => x.kind === "sprite").sort((a, b) => older(a.id, b.id))) freshName(t, spriteNames);
  for (const t of targets) for (const slot of ["costumes", "sounds"]) {
    const names = new Set<string>();
    for (const id of [...kids(t, slot)].sort(older)) freshName(at(things, id), names);
  }

  // Two people both made a variable called "score": they meant the same one.
  const alias = new Map<string, string>();
  for (const [slot] of [["vars"], ["lists"], ["casts"]] as const) {
    const global = new Map<string, string>();
    const settle = (t: Thing) => {
      const mine = new Map<string, string>();
      const keep: string[] = [];
      for (const id of [...kids(t, slot)].sort(older)) {
        const name = String(at(things, id).props.name);
        const twin = mine.get(name) ?? (t === stage ? undefined : global.get(name));
        if (twin && madeApart(shown, twin, id)) { alias.set(id, twin); continue; }
        mine.set(name, id);
        if (t === stage) global.set(name, id);
        keep.push(id);
      }
      if (t.kids[slot]) t.kids[slot] = t.kids[slot].filter((x) => keep.includes(x));
    };
    settle(stage);
    for (const t of targets) if (t !== stage) settle(t);
  }
  const all = () => targets.flatMap((t) => kids(t, "scripts").flatMap((s) => everyId(things, s)));
  if (alias.size) mapRefs(things, all(), (r) => (alias.has(r) ? { ref: alias.get(r)! } : undefined));

  for (const t of targets) {
    if (!kids(t, "scripts").length) continue;
    settleCustomBlocks(t, shown, older);
    t.kids.scripts = kids(t, "scripts").filter((s) => kids(things.get(s), "do").length);
    t.kids.scripts = hideTwinScripts(shown, t.kids.scripts);
    for (const s of [...t.kids.scripts]) for (const id of everyId(things, s)) {
      const b = at(things, id);
      if (b.kind !== "block") continue;
      const holes = new Set(Object.keys(b.kids).filter((k) => k.startsWith("in:")));
      for (const h of holes) settleSlot(shown, b, h, { key: `v:${h.slice(3)}` });
      for (const k in b.kids) if (k.startsWith("do:")) b.kids[k] = legalStack(shown, t, hideTwinRuns(shown, b.kids[k]), null);
    }
    for (const s of [...t.kids.scripts]) {
      const script = at(things, s);
      script.kids.do = legalStack(shown, t, hideTwinRuns(shown, kids(script, "do")), script);
    }
    spreadOut(shown, t.kids.scripts);
  }

  // A name that points at something no longer here: bring back variables, spell out the rest.
  mapRefs(things, all(), (ref) => {
    if (things.has(ref)) return undefined;
    const node = state.nodes.get(ref);
    const name = String(node?.past.get("name")?.at(-1)?.val ?? "");
    if (node && (node.kind === "var" || node.kind === "list" || node.kind === "cast")) {
      const home = things.get(node.parent) ?? stage;
      const slot = node.kind === "var" ? "vars" : node.kind === "list" ? "lists" : "casts";
      const props: Record<string, Json> = {};
      for (const [k, e] of node.now) props[k] = e[e.length - 1].val;
      things.set(ref, { id: ref, kind: node.kind, props, kids: {} });
      home.kids[slot] = [...kids(home, slot), ref];
      return undefined;
    }
    if (node?.kind === "block") return undefined;
    return name;
  });
  // Notes stuck to a block that has gone become loose notes.
  for (const t of targets) for (const c of kids(t, "comments")) {
    const k = at(things, c), on = (k.props.on as J | null)?.ref;
    if (on && !things.has(on)) k.props.on = null;
  }
  file.kids.monitors = kids(file, "monitors").filter((id) => {
    const m = at(things, id).props["~m"] as J;
    if (m.opcode !== "data_variable" && m.opcode !== "data_listcontents") return true;
    const v = m.opcode === "data_variable" ? "v" : "l";
    return targets.some((t) => things.has(`${t.id}/${v}:${m.id}`) && kids(t, v === "v" ? "vars" : "lists").includes(`${t.id}/${v}:${m.id}`));
  });
  if (!file.kids.monitors.length) delete file.kids.monitors;
}

function freshName(t: Thing, taken: Set<string>): void {
  let name = String(t.props.name);
  if (taken.has(name)) {
    const stem = name.replace(/\d+$/, "");
    for (let n = 2; taken.has(name); n++) name = `${stem}${n}`;
    t.props.name = name;
  }
  taken.add(name);
}

/** Two custom blocks with one name: the same thing twice, or two things that need two names. */
function settleCustomBlocks(t: Thing, shown: Shown, older: (a: string, b: string) => number): void {
  const { things } = shown;
  const protos: { script: string; id: string }[] = [];
  for (const s of kids(t, "scripts")) for (const b of kids(things.get(s), "do")) for (const p of kids(things.get(b), "in:custom_block")) if (things.get(p)?.props.proto) protos.push({ script: s, id: p });
  protos.sort((a, b) => older(a.id, b.id));
  const first = new Map<string, { script: string; id: string }>();
  const swap = new Map<string, string>();
  for (const p of protos) {
    const proto = at(things, p.id).props.proto as J;
    const twin = first.get(proto.proccode);
    if (!twin) { first.set(proto.proccode, p); continue; }
    const other = at(things, twin.id).props.proto as J;
    const say = (x: { script: string; id: string }, ids: string[]) => {
      let s = kids(things.get(x.script), "do").map((b) => sayBlock(things, b)).join(";");
      ids.forEach((a, i) => { s = s.split(a).join(`arg${i}`); });
      return s.split(x.id).join("self");
    };
    if (madeApart(shown, twin.id, p.id) && say(p, proto.ids) === say(twin, other.ids)) {
      swap.set(p.id, twin.id);
      t.kids.scripts = t.kids.scripts.filter((s) => s !== p.script);
      // The calls send their inputs under the other one's labels now.
      for (const id of kids(t, "scripts").flatMap((s) => everyId(things, s))) {
        const b = at(things, id);
        if ((b.props.call as J | undefined)?.ref !== p.id) continue;
        proto.ids.forEach((from: string, i: number) => {
          const to = other.ids[i];
          for (const m of ["n:", "m:", "v:"]) if (m + from in b.props) { b.props[m + to] = b.props[m + from]; delete b.props[m + from]; }
          if (b.kids[`in:${from}`]) { b.kids[`in:${to}`] = b.kids[`in:${from}`]; delete b.kids[`in:${from}`]; }
        });
      }
      continue;
    }
    for (let n = 2; ; n++) {
      const code = proto.proccode.replace(/^((?:(?!%[sbn]).)*?)(\s*)(?=%[sbn]|$)/, `$1 ${n}$2`);
      if (first.has(code)) continue;
      at(things, p.id).props.proto = { ...proto, proccode: code } as Json;
      first.set(code, p);
      break;
    }
  }
  if (swap.size) mapRefs(things, kids(t, "scripts").flatMap((s) => everyId(things, s)), (r) => (swap.has(r) ? { ref: swap.get(r)! } : undefined));
}

/**
 * Blocks snap together only in certain ways. Nothing goes above a "when flag clicked" and
 * nothing goes below a "forever", so when two people's additions break that, the second
 * one becomes a script of its own: just what a Scratcher would do by hand.
 */
function legalStack(shown: Shown, target: Thing, list: string[], script: Thing | null): string[] {
  const { things } = shown;
  const get = (id: string) => at(things, id);
  const hats = list.filter((id) => isHat(get(id)));
  const own = (first: string[], why: string, copyFrom: string[] = []): void => {
    const id = `${target.id}/s:+${tail(first[0])}`;
    const copies = copyFrom.map((b) => copyBlock(shown, b, tail(first[0])));
    const x = Number(script?.props["~x"] ?? 40), y = Number(script?.props["~y"] ?? 40);
    things.set(id, { id, kind: "script", props: { "~x": x + 420, "~y": y }, kids: { do: [...first, ...copies] } });
    target.kids.scripts.push(id);
    shown.notes.push({ k: why, thing: first[0] });
  };
  let main = list;
  if (hats.length && (hats.length > 1 || list[0] !== hats[0])) {
    const body = list.filter((id) => !hats.includes(id));
    main = script ? [hats[0], ...body] : body;
    for (const h of script ? hats.slice(1) : hats) own([h], "two-starts", script ? body : []);
  }
  const cap = main.findIndex((id) => isCap(get(id)));
  if (cap < 0 || cap === main.length - 1) return main;
  const rest = main.slice(cap + 1);
  const caps = rest.filter((id) => isCap(get(id)));
  const plain = rest.filter((id) => !isCap(get(id)));
  main = [...main.slice(0, cap), ...plain, main[cap]];
  for (const c of caps) {
    if (sayBlock(things, c) === sayBlock(things, list[cap])) continue;
    const start = script && isHat(get(main[0])) ? [main[0]] : [];
    const id = `${target.id}/s:+${tail(c)}`;
    const copies = start.map((b) => copyBlock(shown, b, tail(c)));
    things.set(id, { id, kind: "script", props: { "~x": Number(script?.props["~x"] ?? 40) + 420, "~y": Number(script?.props["~y"] ?? 40) }, kids: { do: [...copies, c] } });
    target.kids.scripts.push(id);
    shown.notes.push({ k: "two-forevers", thing: c });
  }
  return main;
}

function copyBlock(shown: Shown, id: string, salt: string): string {
  const t = at(shown.things, id);
  const nid = `${id.slice(0, id.indexOf("/"))}/+${hashOf(`${id}|${salt}`).slice(0, 18)}`;
  const k: Record<string, string[]> = {};
  for (const s in t.kids) k[s] = t.kids[s].map((x) => copyBlock(shown, x, salt));
  shown.things.set(nid, { id: nid, kind: t.kind, props: { ...t.props }, kids: k });
  return nid;
}

// --------------------------------------------------------------------- writing

export function toProjectJson(file: Thing, things: Things): { json: J; assets: Map<string, string> } {
  const assets = new Map<string, string>();
  const targets = kids(file, "targets").map((id) => at(things, id));
  const layer = new Map(layered(targets).map((t, i) => [t.id, i + 1]));
  const ops = new Set<string>();
  const json: J = {
    targets: targets.map((t) => writeTarget(t, things, layer.get(t.id) ?? 0, assets, ops)),
    monitors: kids(file, "monitors").map((id) => at(things, id).props["~m"]),
    extensions: Object.keys(file.props).filter((k) => k.startsWith("ext:") && file.props[k]).map((k) => k.slice(4)),
    meta: file.props["~meta"],
    ...((file.props["~more"] as J | null) ?? {}),
  };
  for (const op of ops) {
    const e = op.slice(0, op.indexOf("_"));
    if (KNOWN_EXTENSIONS.includes(e) && !json.extensions.includes(e)) json.extensions.push(e);
  }
  return { json, assets };
}

function writeTarget(t: Thing, things: Things, layer: number, assets: Map<string, string>, ops: Set<string>): J {
  const media = (slot: string) => kids(t, slot).map((id) => {
    const c = at(things, id);
    const { blob, ...rest } = c.props.pic as J;
    if (blob) assets.set(rest.md5ext ?? `${rest.assetId}.${rest.dataFormat}`, blob);
    return { name: c.props.name, ...rest };
  });
  const map = (slot: string, fn: (v: Thing) => any) => Object.fromEntries(kids(t, slot).map((id) => [tail(id).slice(2), fn(at(things, id))]));
  const notes = new Map<string, string>();
  for (const id of kids(t, "comments")) { const on = (at(things, id).props.on as J | null)?.ref; if (on) notes.set(on, tail(id).slice(2)); }
  const blocks: J = {};
  for (const s of kids(t, "scripts")) {
    const script = at(things, s);
    writeStack(kids(script, "do"), null, things, blocks, notes, ops, { x: Number(script.props["~x"] ?? 0), y: Number(script.props["~y"] ?? 0) });
  }
  const costumes = media("costumes");
  const out: J = {
    isStage: t.kind === "stage",
    name: t.props.name,
    variables: map("vars", (v) => (v.props.cloud ? [v.props.name, v.props["~value"], true] : [v.props.name, v.props["~value"]])),
    lists: map("lists", (v) => [v.props.name, v.props.items]),
    broadcasts: map("casts", (v) => v.props.name),
    blocks,
    comments: map("comments", (c) => ({ blockId: c.props.on ? tail((c.props.on as J).ref) : null, ...(c.props["~place"] as J), text: c.props.text })),
    currentCostume: Math.max(0, kids(t, "costumes").indexOf(String(t.props["~costume"]))),
    costumes,
    sounds: media("sounds"),
  };
  for (const k in t.props) if (k.startsWith("~p:") && t.props[k] !== null) out[k.slice(3)] = t.props[k];
  out.layerOrder = layer;
  return out;
}

function writeStack(list: string[], parent: string | null, things: Things, blocks: J, notes: Map<string, string>, ops: Set<string>, pos?: { x: number; y: number }): void {
  list.forEach((id, i) => {
    const b = at(things, id);
    if (b.props.op === "~var") { blocks[tail(id)] = [...(primOut(b.props["v:"] as J, things) as any[]), pos?.x ?? 0, pos?.y ?? 0]; return; }
    writeBlock(b, i ? tail(list[i - 1]) : parent, list[i + 1] ? tail(list[i + 1]) : null, things, blocks, notes, ops, !parent && !i ? pos : undefined);
  });
}

function writeBlock(b: Thing, parent: string | null, next: string | null, things: Things, blocks: J, notes: Map<string, string>, ops: Set<string>, pos?: { x: number; y: number }): string {
  const sid = tail(b.id);
  const op = String(b.props.op);
  ops.add(op);
  const out: J = { opcode: op, next, parent, inputs: {}, fields: {}, shadow: !!b.props.shadow, topLevel: !!pos };
  if (pos) { out.x = pos.x; out.y = pos.y; }
  const comment = notes.get(b.id);
  if (comment) out.comment = comment;
  blocks[sid] = out;
  const names = new Set<string>();
  for (const k in b.props) {
    if (b.props[k] === null) continue;
    if (k.startsWith("f:")) out.fields[k.slice(2)] = fieldOut(b.props[k], things);
    else if (/^[nmv]:/.test(k)) names.add(k.slice(2));
  }
  for (const k in b.kids) if (k.startsWith("in:") && b.kids[k].length) names.add(k.slice(3));
  let mutation = b.props.mut as J | undefined;
  if (b.props.proto) mutation = protoOut(b.props.proto as J, true);
  else if (b.props.call) {
    const proto = things.get((b.props.call as J).ref)?.props.proto as J | undefined;
    if (proto) {
      mutation = protoOut(proto, false);
      // The custom block got a new input since this was placed: give it an empty one.
      const kinds = proto.proccode.match(/%[sbn]/g) ?? [];
      proto.ids.forEach((a: string, i: number) => { if (!names.has(a) && kinds[i] !== "%b") out.inputs[a] = [1, [10, ""]]; });
      for (const n of [...names]) if (!proto.ids.includes(n)) names.delete(n);
    }
    if (b.props.returns !== undefined && b.props.returns !== null && mutation) mutation.return = b.props.returns;
  }
  if (mutation) out.mutation = mutation;
  for (const name of names) {
    const lit = b.props[`n:${name}`] ?? null, menu = b.props[`m:${name}`] as J | null | undefined, v = b.props[`v:${name}`] ?? null;
    const kid = b.kids[`in:${name}`]?.[0];
    let under: any = null;
    if (menu) {
      const mid = `${sid}~${name}`;
      ops.add(menu.op);
      blocks[mid] = { opcode: menu.op, next: null, parent: sid, inputs: {}, fields: Object.fromEntries(Object.entries<Json>(menu.f).map(([f, x]) => [f, fieldOut(x, things)])), shadow: true, topLevel: false };
      under = mid;
    } else if (lit !== null) under = primOut(lit as J, things);
    const top = kid ? writeBlock(at(things, kid), sid, null, things, blocks, notes, ops) : v !== null ? primOut(v as J, things) : null;
    if (kid && at(things, kid).props.shadow) out.inputs[name] = [1, top];
    else out.inputs[name] = top === null ? [1, under] : under === null ? [2, top] : [3, top, under];
  }
  for (const k in b.kids) {
    if (!k.startsWith("do:") || !b.kids[k].length) continue;
    out.inputs[k.slice(3)] = [2, tail(b.kids[k][0])];
    writeStack(b.kids[k], sid, things, blocks, notes, ops);
  }
  return sid;
}

function protoOut(p: J, full: boolean): J {
  const m: J = { tagName: "mutation", children: [], proccode: p.proccode, argumentids: JSON.stringify(p.ids), warp: p.warp ? "true" : "false" };
  if (full) { m.argumentnames = JSON.stringify(p.names); m.argumentdefaults = JSON.stringify(p.defaults); }
  return m;
}

const nameOf = (ref: string, things: Things): string => String(things.get(ref)?.props.name ?? "");

function primOut(p: J, things: Things): any {
  return Array.isArray(p) ? p : [p.prim, nameOf(p.ref, things), tail(p.ref).slice(2)];
}

function fieldOut(v: Json, things: Things): any[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === "object") {
    const ref = String((v as J).ref);
    const isVar = /\/[vlb]:/.test(ref);
    return [nameOf(ref, things), isVar ? tail(ref).slice(2) : null];
  }
  return [v, null];
}
