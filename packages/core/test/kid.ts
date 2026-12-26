// A pretend kid, clicking around in Scratch or typing code. Used to try out months of
// teamwork in a minute. How often a kid does what is a guess, and it is written down here
// so that it can be argued with.
import { hashOf } from "../src/index.ts";
import { addCostume, addScript, b, emptyTarget, pictureName, scratchId, svg } from "../src/kit.ts";
import type { Assets, Spec } from "../src/kit.ts";

type J = Record<string, any>;
export type Dice = () => number;
const md5 = pictureName(hashOf);
export const pick = <T>(d: Dice, l: readonly T[]): T => l[Math.floor(d() * l.length)];
const upTo = (d: Dice, n: number) => 1 + Math.floor(d() * n);

const WORDS = ["Hello", "Oh no!", "You win", "Run!", "Boo", "Yum", "Help", "Wow", "Level up", "Game over"];
const MADE = ["score", "lives", "speed", "level", "coins", "time", "health", "jump", "gravity", "wave"];

const simple = (d: Dice, cat: J, stage: J): Spec => {
  const vars = [...Object.entries<any[]>(stage.variables), ...Object.entries<any[]>(cat.variables)];
  const v = vars.length ? pick(d, vars) : null;
  return pick<() => Spec>(d, [
    () => b("motion_movesteps", { STEPS: upTo(d, 20) }),
    () => b("motion_turnright", { DEGREES: upTo(d, 90) }),
    () => b("motion_gotoxy", { X: upTo(d, 200), Y: upTo(d, 150) }),
    () => b("motion_ifonedgebounce"),
    () => b("looks_say", { MESSAGE: pick(d, WORDS) }),
    () => b("looks_nextcostume"),
    () => b("looks_show"),
    () => b("control_wait", { DURATION: upTo(d, 3) }),
    () => (v ? b("data_changevariableby", { VALUE: upTo(d, 5) }, { fields: { VARIABLE: [v[1][0], v[0]] } }) : b("looks_hide")),
    () => (v ? b("looks_say", { MESSAGE: { v: [v[1][0], v[0]] } }) : b("motion_changexby", { DX: upTo(d, 10) })),
    () => b("motion_goto", { TO: { menu: "motion_goto_menu", field: "TO", value: "_random_" } }),
  ])();
};
const nested = (d: Dice, cat: J, stage: J): Spec => {
  const inside = Array.from({ length: upTo(d, 3) }, () => simple(d, cat, stage));
  return pick<() => Spec>(d, [
    () => b("control_repeat", { TIMES: upTo(d, 10) }, { do: inside }),
    () => b("control_if", { CONDITION: b("sensing_touchingobject", { TOUCHINGOBJECTMENU: { menu: "sensing_touchingobjectmenu", field: "TOUCHINGOBJECTMENU", value: "_edge_" } }) }, { do: inside }),
    () => b("control_forever", {}, { do: inside }),
  ])();
};
const hat = (d: Dice): Spec => pick<() => Spec>(d, [
  () => b("event_whenflagclicked"),
  () => b("event_whenkeypressed", {}, { fields: { KEY_OPTION: [pick(d, ["space", "up arrow", "left arrow", "a"]), null] } }),
  () => b("event_whenthisspriteclicked"),
])();

const stacky = (t: J) => Object.keys(t.blocks).filter((k) => { const x = t.blocks[k]; return !x.shadow && !/^(sensing_touching|operator_|procedures_)/.test(x.opcode); });
const noNext = (x: J) => /^control_(forever|delete_this_clone)$/.test(x.opcode);

function removeTree(t: J, id: string): void {
  const x = t.blocks[id];
  if (!x) return;
  delete t.blocks[id];
  for (const inp of Object.values<any>(x.inputs)) for (const e of inp.slice(1)) if (typeof e === "string") removeChain(t, e);
}
function removeChain(t: J, id: string | null): void { while (id && t.blocks[id]) { const n: string | null = t.blocks[id].next; removeTree(t, id); id = n; } }

function after(t: J, id: string, stack: Spec[], d: Dice): void {
  const x = t.blocks[id];
  const first = addScript(t, stack, d);
  let last = first;
  while (t.blocks[last].next) last = t.blocks[last].next;
  const n = t.blocks[first];
  n.topLevel = false; n.parent = id; delete n.x; delete n.y;
  if (!noNext(t.blocks[last])) { t.blocks[last].next = x.next; if (x.next) t.blocks[x.next].parent = last; }
  else if (x.next) { const loose = t.blocks[x.next]; loose.parent = null; loose.topLevel = true; loose.x = 500; loose.y = 50; }
  x.next = first;
}
function unhook(t: J, id: string): void {
  const x = t.blocks[id];
  const p = x.parent ? t.blocks[x.parent] : null;
  if (x.next) { const n = t.blocks[x.next]; n.parent = x.parent; if (!p) { n.topLevel = true; n.x = x.x; n.y = x.y; } }
  if (p) {
    if (p.next === id) p.next = x.next;
    else for (const k of Object.keys(p.inputs)) if (p.inputs[k][1] === id) { if (x.next) p.inputs[k][1] = x.next; else delete p.inputs[k]; }
  }
  x.next = null; x.parent = null; x.topLevel = true; x.x = 600; x.y = 60;
}

export interface Habits {
  /** How often a kid stays with their own sprites. */
  ownCorner: number;
  own: (name: string, index: number) => boolean;
}

/** One thing a kid might do in Scratch. */
export function scratchEdit(json: J, assets: Assets, d: Dice, h: Habits): string {
  const stage = json.targets[0];
  const all = json.targets.slice(1) as J[];
  const mine = all.filter((t, i) => h.own(t.name, i));
  const cat = d() < h.ownCorner && mine.length ? pick(d, mine) : pick(d, json.targets as J[]);
  // Running the game moves everything about.
  for (const t of all) if (d() < 0.5) { t.x = Math.round(d() * 400 - 200); t.y = Math.round(d() * 300 - 150); t.direction = Math.round(d() * 360 - 180); t.currentCostume = Math.floor(d() * t.costumes.length); }
  for (const v of Object.values<any[]>(stage.variables)) if (d() < 0.5) v[1] = Math.floor(d() * 100);
  const blocks = stacky(cat);
  const roll = d();
  if (roll < 0.4 && blocks.length) {
    // Fiddle with a number or some words.
    const slots: [J, string][] = [];
    for (const k of blocks) for (const n in cat.blocks[k].inputs) if (Array.isArray(cat.blocks[k].inputs[n][1]) && cat.blocks[k].inputs[n][1][0] <= 10) slots.push([cat.blocks[k], n]);
    if (slots.length) {
      const [x, n] = pick(d, slots);
      x.inputs[n] = [1, [x.inputs[n][1][0], x.inputs[n][1][0] === 10 ? pick(d, WORDS) : String(upTo(d, 100))]];
      return "fiddle";
    }
  }
  if (roll < 0.68 && blocks.length) {
    const spots = blocks.filter((k) => !noNext(cat.blocks[k]));
    if (spots.length) { after(cat, pick(d, spots), [d() < 0.25 ? nested(d, cat, stage) : simple(d, cat, stage)], d); return "add"; }
  }
  if (roll < 0.8) { addScript(cat, [hat(d), ...Array.from({ length: upTo(d, 3) }, () => simple(d, cat, stage)), ...(d() < 0.4 ? [nested(d, cat, stage)] : [])], d, Math.round(d() * 600), Math.round(d() * 900)); return "script"; }
  if (roll < 0.88 && blocks.length > 3) {
    const k = pick(d, blocks.filter((x) => !/^event_/.test(cat.blocks[x].opcode)));
    if (k) { unhook(cat, k); removeTree(cat, k); return "remove"; }
  }
  if (roll < 0.92 && blocks.length > 3) {
    const k = pick(d, blocks.filter((x) => !/^event_|^control_/.test(cat.blocks[x].opcode)));
    if (k) {
      unhook(cat, k);
      const spots = stacky(cat).filter((x) => x !== k && !noNext(cat.blocks[x]));
      if (spots.length) {
        const s = pick(d, spots), x = cat.blocks[s], m = cat.blocks[k];
        m.next = x.next; if (x.next) cat.blocks[x.next].parent = k;
        x.next = k; m.parent = s; m.topLevel = false; delete m.x; delete m.y;
      }
      return "move";
    }
  }
  if (roll < 0.95) {
    const used = new Set(json.targets.flatMap((t: J) => Object.values<any[]>(t.variables).map((v) => v[0])));
    const name = pick(d, MADE);
    if (!used.has(name)) { stage.variables[scratchId(d)] = [name, 0]; return "variable"; }
  }
  if (roll < 0.965 && all.length < 9) {
    let n = 1;
    while (json.targets.some((t: J) => t.name === `Sprite${n}`)) n++;
    const s = emptyTarget(`Sprite${n}`, json.targets.length);
    addCostume(s, assets, { name: "costume1", svg: svg(`<circle r="${upTo(d, 40)}" fill="hsl(${upTo(d, 360)},80%,50%)"/>`), cx: 0, cy: 0 }, md5);
    addScript(s, [hat(d), simple(d, s, stage)], d);
    json.targets.push(s);
    return "sprite";
  }
  if (roll < 0.985 && cat !== stage) {
    const i = Math.floor(d() * cat.costumes.length);
    const t = emptyTarget("x", 0);
    addCostume(t, assets, { name: cat.costumes[i].name, svg: svg(`<rect width="${upTo(d, 90)}" height="${upTo(d, 90)}" fill="hsl(${upTo(d, 360)},80%,50%)"/>`), cx: 5, cy: 5 }, md5);
    cat.costumes[i] = t.costumes[0];
    return "draw";
  }
  if (roll < 0.99 && cat !== stage) {
    const to = `${pick(d, ["Cat", "Dog", "Robot", "Star", "Ghost"])}${upTo(d, 30)}`;
    if (!json.targets.some((t: J) => t.name === to)) { cat.name = to; return "rename"; }
  }
  if (blocks.length) {
    const k = pick(d, blocks), x = cat.blocks[k];
    if (x.topLevel) { x.x = Math.round(d() * 600); x.y = Math.round(d() * 900); }
  }
  return "tidy";
}

const NAMES = ["score", "lives", "speed", "level", "coins", "player", "enemy", "gravity", "timer", "power"];

export const firstCode = `import random

score = 0
lives = 3
speed = 5

def move_player(player):
    player.x += speed
    player.y += 1

def hit(player):
    global lives
    lives = lives - 1
    print("ouch", lives)

def add_points(n):
    global score
    score = score + n
    print("score", score)

def draw():
    print("level", 1)
    print("speed", speed)

for turn in range(10):
    add_points(random.randint(1, 6))
    draw()
`;

/** One thing a kid might do in a Python file. */
export function codeEdit(src: string, d: Dice, own: (line: number, of: number) => boolean, ownCorner: number): string {
  const l = src.replace(/\n$/, "").split("\n");
  const spots = l.map((_, i) => i).filter((i) => l[i].trim());
  const corner = spots.filter((i) => own(i, l.length));
  const at = d() < ownCorner && corner.length ? pick(d, corner) : pick(d, spots);
  const width = /^ */.exec(l[at])![0];
  const roll = d();
  const line = () => pick<() => string>(d, [
    () => `print("${pick(d, WORDS)}", ${pick(d, NAMES)})`,
    () => `${pick(d, NAMES)} = ${upTo(d, 50)}`,
    () => `${pick(d, NAMES)} += ${upTo(d, 9)}`,
    () => `add_points(${upTo(d, 20)})`,
  ])();
  if (roll < 0.4 && /\d|"/.test(l[at])) {
    l[at] = /\d/.test(l[at]) ? l[at].replace(/\d+/, String(upTo(d, 99))) : l[at].replace(/"[^"]*"/, `"${pick(d, WORDS)}"`);
  } else if (roll < 0.75) {
    const inner = /:$/.test(l[at]) ? `${width}    ` : width;
    l.splice(at + 1, 0, inner + line());
  } else if (roll < 0.85) {
    l.push("", `def ${pick(d, ["win", "lose", "jump", "fly", "shoot", "reset", "spin", "dance"])}_${upTo(d, 40)}():`, `    ${line()}`, `    ${line()}`);
  } else if (roll < 0.93 && spots.length > 12 && !/:$/.test(l[at]) && !(l[at - 1]?.endsWith(":") && !(l[at + 1] ?? "").startsWith(" "))) {
    l.splice(at, 1);
  } else if (roll < 0.96 && !/:$|^\s*(global|def|import)/.test(l[at])) {
    l.splice(at, 1, `${width}if ${pick(d, NAMES)} > ${upTo(d, 20)}:`, `    ${l[at]}`);
  } else if (roll < 0.97) {
    const from = pick(d, NAMES), to = `${from}_${pick(d, ["now", "count", "value"])}`;
    return src.replace(new RegExp(`\\b${from}\\b`, "g"), to);
  } else l.splice(at + 1, 0, `${width}# ${pick(d, WORDS)}`);
  return `${l.join("\n")}\n`;
}
