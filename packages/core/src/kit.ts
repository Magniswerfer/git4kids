// Builds small Scratch projects from code: for starter projects, the demo and the tests.
import { zipSync } from "fflate";
import { utf8 } from "./bytes.ts";

type J = Record<string, any>;
const ALPHABET = "!#%()*+,-./:;=?@[]^_`{|}~ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** Random numbers that come out the same every time for the same seed. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Makes ids the way Scratch does: twenty random characters. */
export const scratchId = (rnd: () => number): string => Array.from({ length: 20 }, () => ALPHABET[Math.floor(rnd() * ALPHABET.length)]).join("");

export interface Spec {
  op: string;
  /** Values: number, text, another block, {menu,field,value}, or {v:[name,id]} for a variable. */
  in?: Record<string, number | string | Spec | { menu: string; field: string; value: string } | { v: [string, string] }>;
  fields?: Record<string, [string, string | null]>;
  do?: Spec[];
  else?: Spec[];
  mutation?: J;
}
export const b = (op: string, inputs: Spec["in"] = {}, more: Partial<Spec> = {}): Spec => ({ op, in: inputs, ...more });

const BOOL = /^(CONDITION|OPERAND\d?)$/;

export function addScript(target: J, stack: Spec[], rnd: () => number, x = 40, y = 40): string {
  const place = (list: Spec[], parent: string | null): string | null => {
    const ids = list.map(() => scratchId(rnd));
    list.forEach((s, i) => {
      const id = ids[i];
      const out: J = { opcode: s.op, next: ids[i + 1] ?? null, parent: i ? ids[i - 1] : parent, inputs: {}, fields: {}, shadow: false, topLevel: !parent && !i };
      if (out.topLevel) { out.x = x; out.y = y; }
      for (const f in s.fields ?? {}) out.fields[f] = s.fields![f];
      target.blocks[id] = out;
      for (const n in s.in ?? {}) {
        const v = s.in![n];
        if (typeof v === "number") out.inputs[n] = [1, [4, String(v)]];
        else if (typeof v === "string") out.inputs[n] = [1, [10, v]];
        else if ("v" in v) out.inputs[n] = [3, [12, v.v[0], v.v[1]], [4, "0"]];
        else if ("menu" in v) {
          const m = scratchId(rnd);
          target.blocks[m] = { opcode: v.menu, next: null, parent: id, inputs: {}, fields: { [v.field]: [v.value, null] }, shadow: true, topLevel: false };
          out.inputs[n] = [1, m];
        } else {
          const kid = place([v], id)!;
          out.inputs[n] = BOOL.test(n) ? [2, kid] : [3, kid, [4, "10"]];
        }
      }
      if (s.do?.length) out.inputs.SUBSTACK = [2, place(s.do, id)];
      if (s.else?.length) out.inputs.SUBSTACK2 = [2, place(s.else, id)];
      if (s.mutation) out.mutation = s.mutation;
    });
    return ids[0] ?? null;
  };
  return place(stack, null)!;
}

export const svg = (body: string, w = 96, h = 100): string => `<svg version="1.1" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;

export interface Drawing { name: string; svg: string; cx: number; cy: number }
export interface Assets { [file: string]: Uint8Array }

export function addCostume(target: J, assets: Assets, d: Drawing, md5: (s: string) => string): void {
  const id = md5(d.svg);
  assets[`${id}.svg`] = utf8(d.svg);
  target.costumes.push({ name: d.name, dataFormat: "svg", assetId: id, md5ext: `${id}.svg`, rotationCenterX: d.cx, rotationCenterY: d.cy });
}

export const emptyTarget = (name: string, layer: number, more: J = {}): J => ({
  isStage: false, name, variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0, costumes: [], sounds: [],
  volume: 100, layerOrder: layer, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: "all around", ...more,
});

export function emptyProject(): J {
  const stage: J = {
    isStage: true, name: "Stage", variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0, costumes: [], sounds: [],
    volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: "on", textToSpeechLanguage: null,
  };
  return { targets: [stage], monitors: [], extensions: [], meta: { semver: "3.0.0", vm: "0.2.0", agent: "git4kids" } };
}

export const packSb3 = (json: J, assets: Assets): Uint8Array =>
  zipSync({ "project.json": utf8(JSON.stringify(json)), ...assets }, { level: 6, mtime: new Date(1980, 0, 2) });

/** Scratch names pictures by a checksum. Any steady 32 hex digits will do. */
export function pictureName(hash: (s: string) => string): (s: string) => string {
  return (s) => hash(s).slice(0, 32);
}
