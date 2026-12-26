// Something small that already works, to begin from.
import { hashOf, utf8 } from "@git4kids/core";
import { safeName } from "./desk.ts";
import type { Chapter, Files } from "@git4kids/core";
import { addCostume, addScript, b, dice, emptyProject, emptyTarget, packSb3, pictureName, svg } from "@git4kids/core/kit";
import type { Assets, Drawing } from "@git4kids/core/kit";
import type { Lang } from "./words.ts";

/** The chapters of a design process, as they are taught in teknologiforståelse. */
export function chaptersFor(lang: Lang): Chapter[] {
  const names = lang === "da"
    ? ["Undersøg", "Få idéer", "Byg", "Prøv af", "Fortæl"]
    : ["Find out", "Get ideas", "Build", "Try it out", "Tell"];
  return names.map((name, i) => ({ id: `c${i + 1}`, name }));
}

const crab: Drawing = {
  name: "crab", cx: 48, cy: 40,
  svg: svg(`<g stroke="#5c1f14" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 52 L6 60 M20 58 L10 70 M78 52 L90 60 M76 58 L86 70" fill="none"/><path d="M16 36 C4 30 2 14 14 10 L18 20 L26 14 C30 26 24 34 20 38 Z M80 36 C92 30 94 14 82 10 L78 20 L70 14 C66 26 72 34 76 38 Z" fill="#e4572e"/><ellipse cx="48" cy="48" rx="32" ry="21" fill="#f2683c"/><circle cx="38" cy="26" r="7" fill="#fff"/><circle cx="58" cy="26" r="7" fill="#fff"/><path d="M40 54 Q48 61 56 54" fill="none"/></g><circle cx="39" cy="27" r="3" fill="#2b1512"/><circle cx="59" cy="27" r="3" fill="#2b1512"/>`, 96, 80),
};
const crab2: Drawing = { ...crab, name: "crab wave", svg: crab.svg.replace("M16 36 C4 30 2 14 14 10 L18 20 L26 14 C30 26 24 34 20 38 Z", "M16 34 C2 24 4 6 16 4 L18 14 L28 10 C30 22 24 32 20 36 Z") };
const shell: Drawing = {
  name: "shell", cx: 24, cy: 22,
  svg: svg(`<path d="M24 42 L8 36 C0 18 12 4 24 4 C36 4 48 18 40 36 Z" fill="#ffd9a0" stroke="#8a5a21" stroke-width="3" stroke-linejoin="round"/><path d="M24 40 L24 8 M20 39 L12 12 M28 39 L36 12" stroke="#8a5a21" stroke-width="2.5" stroke-linecap="round"/>`, 48, 46),
};
const beach: Drawing = {
  name: "beach", cx: 240, cy: 180,
  svg: svg(`<rect width="480" height="360" fill="#f7e2a8"/><path d="M0 0 H480 V118 C400 142 330 100 240 122 C150 144 80 102 0 126 Z" fill="#4db6d6"/><path d="M0 126 C80 102 150 144 240 122 C330 100 400 142 480 118" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round"/><g fill="#e8cd86"><circle cx="70" cy="230" r="5"/><circle cx="180" cy="300" r="7"/><circle cx="330" cy="215" r="6"/><circle cx="420" cy="320" r="5"/></g>`, 480, 360),
};

function scratchStarter(lang: Lang): Files {
  const da = lang === "da", d = dice(7), md5 = pictureName(hashOf), assets: Assets = {}, json = emptyProject();
  const [stage] = json.targets;
  const score: [string, string] = [da ? "point" : "score", "g4k-score"];
  stage.variables[score[1]] = [score[0], 0];
  addCostume(stage, assets, { ...beach, name: da ? "strand" : "beach" }, md5);
  addScript(stage, [b("event_whenflagclicked"), b("data_setvariableto", { VALUE: "0" }, { fields: { VARIABLE: score } })], d);
  const c = emptyTarget(da ? "Krabbe" : "Crab", 1, { y: -100 });
  addCostume(c, assets, { ...crab, name: da ? "krabbe" : "crab" }, md5);
  addCostume(c, assets, { ...crab2, name: da ? "krabbe vinker" : "crab waving" }, md5);
  const key = (k: string, dx: number) => addScript(c, [b("event_whenkeypressed", {}, { fields: { KEY_OPTION: [k, null] } }), b("motion_changexby", { DX: dx }), b("looks_nextcostume")], d, 40, dx > 0 ? 200 : 380);
  addScript(c, [b("event_whenflagclicked"), b("motion_gotoxy", { X: 0, Y: -100 }), b("looks_sayforsecs", { MESSAGE: da ? "Fang skallerne!" : "Catch the shells!", SECS: 2 })], d);
  key("right arrow", 15);
  key("left arrow", -15);
  const s = emptyTarget(da ? "Skal" : "Shell", 2, { y: 150 });
  addCostume(s, assets, { ...shell, name: da ? "skal" : "shell" }, md5);
  addScript(s, [
    b("event_whenflagclicked"),
    b("control_forever", {}, { do: [
      b("motion_gotoxy", { X: b("operator_random", { FROM: -200, TO: 200 }), Y: 160 }),
      b("control_repeat", { TIMES: 32 }, { do: [
        b("motion_changeyby", { DY: -10 }),
        b("control_if", { CONDITION: b("sensing_touchingobject", { TOUCHINGOBJECTMENU: { menu: "sensing_touchingobjectmenu", field: "TOUCHINGOBJECTMENU", value: da ? "Krabbe" : "Crab" } }) }, { do: [
          b("data_changevariableby", { VALUE: 1 }, { fields: { VARIABLE: score } }),
          b("motion_gotoxy", { X: b("operator_random", { FROM: -200, TO: 200 }), Y: 160 }),
        ] }),
      ] }),
    ] }),
  ], d);
  json.targets.push(c, s);
  json.monitors.push({ id: score[1], mode: "default", opcode: "data_variable", params: { VARIABLE: score[0] }, spriteName: null, value: 0, width: 0, height: 0, x: 5, y: 5, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true });
  return new Map([[da ? "Krabbespil.sb3" : "Crab game.sb3", packSb3(json, assets)]]);
}

function blocksStarter(): Files {
  const num = (id: string, n: number) => ({ shadow: { type: "math_number", id, fields: { NUM: n } } });
  const doc = {
    blocks: { languageVersion: 0, blocks: [{
      type: "g4k_start", id: "start", x: 40, y: 40, next: { block: {
        type: "controls_repeat_ext", id: "rep", inputs: { TIMES: num("rep-n", 6), DO: { block: {
          type: "g4k_forward", id: "fwd", inputs: { N: num("fwd-n", 90) }, next: { block: { type: "g4k_turn", id: "trn", fields: { DIR: "RIGHT" }, inputs: { N: num("trn-n", 60) } } },
        } } },
      } },
    }] },
  };
  return new Map([["drawing.blocks", utf8(JSON.stringify(doc, null, 1))]]);
}

function webStarter(lang: Lang): Files {
  const da = lang === "da";
  return new Map([
    ["index.html", utf8(`<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <title>${da ? "Klikspil" : "Click game"}</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1>${da ? "Hvor hurtigt kan du klikke?" : "How fast can you click?"}</h1>
  <button id="star">${da ? "Klik mig" : "Click me"}</button>
  <p id="score">0</p>
  <script src="game.js"></script>
</body>
</html>
`)],
    ["style.css", utf8(`body {
  font-family: sans-serif;
  text-align: center;
  background: lightyellow;
}

button {
  font-size: 30px;
  padding: 20px;
}

#score {
  font-size: 80px;
}
`)],
    ["game.js", utf8(`let score = 0;
const button = document.getElementById("star");
const text = document.getElementById("score");

button.onclick = function () {
  score = score + 1;
  text.textContent = score;
};
`)],
  ]);
}

function codeStarter(lang: Lang): Files {
  const da = lang === "da";
  return new Map([[da ? "gæt.py" : "guess.py", utf8(da
    ? `import random

hemmeligt = random.randint(1, 20)
gæt = 0

while gæt != hemmeligt:
    gæt = int(input("Gæt et tal mellem 1 og 20: "))
    if gæt < hemmeligt:
        print("Højere!")
    if gæt > hemmeligt:
        print("Lavere!")

print("Ja! Tallet var", hemmeligt)
`
    : `import random

secret = random.randint(1, 20)
guess = 0

while guess != secret:
    guess = int(input("Guess a number from 1 to 20: "))
    if guess < secret:
        print("Higher!")
    if guess > secret:
        print("Lower!")

print("Yes! The number was", secret)
`)]]);
}

/** The Scratch file is named after the project, since the file is what a kid sees in Scratch. */
export function starter(kind: string, lang: Lang, name = ""): Files {
  const files = starting(kind, lang);
  if (kind === "scratch" && name.trim()) return new Map([...files.values()].map((b) => [`${safeName(name)}.sb3`, b]));
  return files;
}

function starting(kind: string, lang: Lang): Files {
  switch (kind) {
    case "scratch": return scratchStarter(lang);
    case "blocks": return blocksStarter();
    case "web": return webStarter(lang);
    default: return codeStarter(lang);
  }
}
