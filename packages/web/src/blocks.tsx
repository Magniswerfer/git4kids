// Blocks right in the page: a small drawing machine for a first program, on top of Blockly.
import * as Blockly from "blockly/core";
import * as libraryBlocks from "blockly/blocks";
import { Order, javascriptGenerator as js } from "blockly/javascript";
import * as da from "blockly/msg/da";
import * as en from "blockly/msg/en";
import { useEffect, useRef } from "react";
import type { Lang } from "@git4kids/desk/words";
import { changed } from "./api.ts";
import { useKeeping } from "./keeping.ts";
import type { Keeping, Sheet } from "./keeping.ts";
import { tell } from "./ui.tsx";
import { useT } from "./words.ts";

void libraryBlocks;
const SAY: Record<string, [string, string]> = {
  start: ["when the drawing starts", "når tegningen starter"], forward: ["go forward %1", "gå %1 frem"], turn: ["turn %1 by %2 degrees", "drej %1 %2 grader"],
  right: ["right", "til højre"], left: ["left", "til venstre"], pen: ["pen %1", "pennen %1"], up: ["up", "op"], down: ["down", "ned"], color: ["use the colour %1", "brug farven %1"],
  width: ["make the pen %1 wide", "gør pennen %1 bred"], home: ["go to the middle", "gå til midten"], dot: ["make a dot %1 wide", "lav en prik der er %1 bred"], say: ["write %1", "skriv %1"], wait: ["wait %1 seconds", "vent %1 sekunder"],
  any: ["any number from %1 to %2", "et tilfældigt tal fra %1 til %2"],
  cDraw: ["Draw", "Tegn"], cAgain: ["Again and again", "Igen og igen"], cIf: ["If", "Hvis"], cNumbers: ["Numbers", "Tal"], cWords: ["Words", "Ord"], cBoxes: ["Variables", "Variabler"], cOwn: ["My blocks", "Mine blokke"],
  red: ["red", "rød"], blue: ["blue", "blå"], green: ["green", "grøn"], yellow: ["yellow", "gul"], violet: ["violet", "lilla"], orange: ["orange", "orange"], black: ["black", "sort"], pink: ["pink", "lyserød"], anycolor: ["any colour", "en tilfældig"],
};
const INK: Record<string, string> = { red: "#d8392b", blue: "#2b62c4", green: "#2f8a4e", yellow: "#f2c12e", violet: "#7a4bb5", orange: "#ef7d22", black: "#1d2340", pink: "#e0609a" };
let spoken: Lang | null = null;

function teach(lang: Lang): void {
  if (spoken === lang) return;
  spoken = lang;
  Blockly.setLocale({ ...(en as unknown as Record<string, string>), ...(lang === "da" ? (da as unknown as Record<string, string>) : {}) });
  const w = (k: string) => SAY[k][lang === "da" ? 1 : 0];
  const step = { previousStatement: null, nextStatement: null };
  const num = (name: string) => ({ type: "input_value", name, check: "Number" });
  for (const k of Object.keys(Blockly.Blocks)) if (k.startsWith("g4k_")) delete Blockly.Blocks[k];
  Blockly.defineBlocksWithJsonArray([
    { type: "g4k_start", message0: w("start"), nextStatement: null, colour: 45, hat: "cap" },
    { type: "g4k_forward", message0: w("forward"), args0: [num("N")], inputsInline: true, ...step, colour: 215 },
    { type: "g4k_turn", message0: w("turn"), args0: [{ type: "field_dropdown", name: "DIR", options: [[w("right"), "RIGHT"], [w("left"), "LEFT"]] }, num("N")], inputsInline: true, ...step, colour: 215 },
    { type: "g4k_pen", message0: w("pen"), args0: [{ type: "field_dropdown", name: "TO", options: [[w("down"), "DOWN"], [w("up"), "UP"]] }], ...step, colour: 160 },
    { type: "g4k_color", message0: w("color"), args0: [{ type: "field_dropdown", name: "C", options: [...Object.keys(INK), "anycolor"].map((c) => [w(c), c]) }], ...step, colour: 160 },
    { type: "g4k_width", message0: w("width"), args0: [num("N")], inputsInline: true, ...step, colour: 160 },
    { type: "g4k_dot", message0: w("dot"), args0: [num("N")], inputsInline: true, ...step, colour: 160 },
    { type: "g4k_home", message0: w("home"), ...step, colour: 215 },
    { type: "g4k_say", message0: w("say"), args0: [{ type: "input_value", name: "T" }], inputsInline: true, ...step, colour: 290 },
    { type: "g4k_wait", message0: w("wait"), args0: [num("N")], inputsInline: true, ...step, colour: 45 },
  ]);
  const v = (b: Blockly.Block, n: string, or = "0") => js.valueToCode(b, n, Order.COMMA) || or;
  const f = js.forBlock as Record<string, (b: Blockly.Block) => string>;
  f.g4k_start = () => "";
  f.g4k_forward = (b) => `await g4k.forward(${v(b, "N")});\n`;
  f.g4k_turn = (b) => `await g4k.turn(${b.getFieldValue("DIR") === "LEFT" ? "-1" : "1"} * (${v(b, "N")}));\n`;
  f.g4k_pen = (b) => `g4k.pen(${b.getFieldValue("TO") !== "UP"});\n`;
  f.g4k_color = (b) => `g4k.color(${JSON.stringify(INK[b.getFieldValue("C") as string] ?? "any")});\n`;
  f.g4k_width = (b) => `g4k.width(${v(b, "N")});\n`;
  f.g4k_dot = (b) => `await g4k.dot(${v(b, "N")});\n`;
  f.g4k_home = () => "g4k.home();\n";
  f.g4k_say = (b) => `g4k.say(${v(b, "T", "''")});\n`;
  f.g4k_wait = (b) => `await g4k.wait(${v(b, "N")});\n`;
}

function toolbox(lang: Lang): Blockly.utils.toolbox.ToolboxDefinition {
  const w = (k: string) => SAY[k][lang === "da" ? 1 : 0];
  const n = (NUM: number) => ({ shadow: { type: "math_number", fields: { NUM } } });
  const b = (type: string, inputs?: Record<string, unknown>, fields?: Record<string, unknown>) => ({ kind: "block", type, ...(inputs ? { inputs } : {}), ...(fields ? { fields } : {}) });
  return { kind: "categoryToolbox", contents: [
    { kind: "category", name: w("cDraw"), colour: "215", contents: [b("g4k_forward", { N: n(50) }), b("g4k_turn", { N: n(90) }), b("g4k_home"), b("g4k_color", undefined, { C: "red" }), b("g4k_width", { N: n(8) }), b("g4k_dot", { N: n(20) }), b("g4k_pen"), b("g4k_wait", { N: n(1) }), b("g4k_start")] },
    { kind: "category", name: w("cAgain"), colour: "120", contents: [b("controls_repeat_ext", { TIMES: n(10) }), b("controls_whileUntil"), b("controls_for", { FROM: n(1), TO: n(10), BY: n(1) })] },
    { kind: "category", name: w("cIf"), colour: "210", contents: [b("controls_if"), b("controls_ifelse"), b("logic_compare"), b("logic_operation"), b("logic_negate"), b("logic_boolean")] },
    { kind: "category", name: w("cNumbers"), colour: "230", contents: [b("math_number", undefined, { NUM: 10 }), b("math_arithmetic", { A: n(1), B: n(1) }), b("math_random_int", { FROM: n(1), TO: n(100) }), b("math_modulo", { DIVIDEND: n(10), DIVISOR: n(3) })] },
    { kind: "category", name: w("cWords"), colour: "290", contents: [b("g4k_say", { T: { shadow: { type: "text", fields: { TEXT: lang === "da" ? "Hej!" : "Hi!" } } } }), b("text"), b("text_join")] },
    { kind: "category", name: w("cBoxes"), colour: "330", custom: "VARIABLE" },
    { kind: "category", name: w("cOwn"), colour: "290", custom: "PROCEDURE" },
  ] } as Blockly.utils.toolbox.ToolboxDefinition;
}

const parse = (text: string): Record<string, unknown> => { try { return (JSON.parse(text) as Record<string, unknown>) ?? {}; } catch { return {}; } };
const theme = Blockly.Theme.defineTheme("g4k", { name: "g4k", base: Blockly.Themes.Zelos, fontStyle: { family: "Andika, sans-serif", size: 12 }, componentStyles: { workspaceBackgroundColour: "#ffffff", toolboxBackgroundColour: "#eef3f7", flyoutBackgroundColour: "#e1e9ef", flyoutOpacity: 0.97 } });

/** The drawing machine: a pen with a direction, on a sheet of paper. */
const MACHINE = `
const cv=document.querySelector("canvas"),g=cv.getContext("2d"),out=document.querySelector("p");
const all=[],box=[0,0,0,0];let big=1,mx=0,my=0;
const ink=m=>{if(m.r===undefined){g.strokeStyle=m.c;g.lineWidth=m.w;g.beginPath();g.moveTo(m.x,m.y);g.lineTo(m.X,m.Y);g.stroke()}else{g.fillStyle=m.c;g.beginPath();g.arc(m.x,m.y,m.r,0,7);g.fill()}};
const fit=()=>{const r=devicePixelRatio||1,w=innerWidth,h=innerHeight;cv.width=w*r;cv.height=h*r;const k=r*Math.min(w/480,h/360)/big;g.setTransform(k,0,0,k,w*r/2-mx*k,h*r/2-my*k);g.lineCap="round";g.lineJoin="round";all.forEach(ink)};
fit();addEventListener("resize",fit);
const mark=m=>{all.push(m);if(all.length>60000)all.splice(0,20000);
const e=(m.r??m.w/2)+6,X=m.X??m.x,Y=m.Y??m.y;
box[0]=Math.min(box[0],m.x-e,X-e);box[1]=Math.min(box[1],m.y-e,Y-e);box[2]=Math.max(box[2],m.x+e,X+e);box[3]=Math.max(box[3],m.y+e,Y+e);
const k=Math.min(innerWidth/480,innerHeight/360),w=innerWidth/k/2,h=innerHeight/k/2;
if(big<24&&(box[0]<mx-w*big||box[2]>mx+w*big||box[1]<my-h*big||box[3]>my+h*big)){
mx=(box[0]+box[2])/2;my=(box[1]+box[3])/2;const need=Math.max((box[2]-box[0])/2/w,(box[3]-box[1])/2/h);if(need>big)big=Math.min(24,need*1.12);fit()}else ink(m)};
addEventListener("message",e=>{if(!e.data||!e.data.photo)return;const c=document.createElement("canvas"),h=c.getContext("2d");c.width=cv.width;c.height=cv.height;h.fillStyle="#fff";h.fillRect(0,0,c.width,c.height);h.drawImage(cv,0,0);if(out.textContent){const r=devicePixelRatio||1;h.fillStyle="#1d2340";h.font=22*r+"px sans-serif";h.textAlign="center";h.fillText(out.textContent,c.width/2,32*r)}parent.postMessage({is:"photo",url:c.toDataURL("image/png")},"*")});
const s={x:0,y:0,d:-90,down:true,c:"#1d2340",w:5};let n=0;
const soon=()=>new Promise(r=>requestAnimationFrame(r));
const beat=async()=>{if(++n%SPEED===0)await soon()};
const g4k={
async forward(k){k=Number(k)||0;const a=s.d*Math.PI/180,x=s.x+Math.cos(a)*k,y=s.y+Math.sin(a)*k;if(s.down)mark({c:s.c,w:s.w,x:s.x,y:s.y,X:x,Y:y});s.x=x;s.y=y;await beat()},
async turn(k){s.d+=Number(k)||0;await beat()},pen(d){s.down=d},color(c){s.c=c==="any"?"hsl("+Math.random()*360+" 75% 48%)":c},width(w){s.w=Math.max(0.5,Number(w)||1)},
async dot(w){mark({c:s.c,x:s.x,y:s.y,r:Math.max(0,Number(w)||0)/2});await beat()},
home(){s.x=0;s.y=0;s.d=-90},say(t){out.textContent=String(t)},wait(k){return new Promise(r=>setTimeout(r,Math.max(0,Number(k)||0)*1000))}};
`;

/** The page that runs a block program. */
export function blocksPage(text: string, lang: Lang = "en"): string {
  teach(lang);
  const ws = new Blockly.Workspace();
  let code = "";
  try {
    Blockly.serialization.workspaces.load(parse(text), ws, { recordUndo: false });
    js.addReservedWords("g4k");
    js.init(ws);
    // Every loop lets the page breathe, so a program that never ends can still be stopped.
    js.INFINITE_LOOP_TRAP = "await g4k.turn(0);\n";
    for (const b of ws.getTopBlocks(true)) {
      if (/^procedures_def/.test(b.type)) { js.blockToCode(b); continue; }
      if (b.type === "g4k_start") code += js.blockToCode(b) as string;
    }
    code = js.finish(code);
  } finally { ws.dispose(); }
  // Kids' own blocks may draw too, so they have to be waited for.
  const own = [...code.matchAll(/^function (\S+?)\(/gm)].map((m) => m[1]);
  code = code.replace(/^function /gm, "async function ");
  for (const f of own) code = code.replace(new RegExp(`(?<!function )\\b${f.replace(/\$/g, "\\$")}\\(`, "g"), `await ${f}(`);
  code = code.replace(/<\/script/gi, "<\\/script");
  return `<!DOCTYPE html><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}canvas{width:100%;height:100%;display:block}p{position:fixed;left:0;right:0;top:8px;margin:0;text-align:center;font:22px sans-serif;color:#1d2340}</style><canvas></canvas><p></p><script>${MACHINE.replace("SPEED", "2")}(async()=>{${code}})().catch(e=>console.error(e.message))</script>`;
}

export function BlocksEditor({ project, lane, name, readOnly, onState, onText }: { project: string; lane: string; name: string; readOnly?: boolean; onState: (s: Keeping) => void; onText: (t: string) => void }) {
  const { lang, oops } = useT(), box = useRef<HTMLDivElement>(null), sheet = useRef<Sheet | null>(null);
  const { state, ready, touched } = useKeeping(project, lane, name, sheet, (e) => tell(oops(e), undefined, true));
  const touch = useRef(touched), text = useRef(onText);
  touch.current = touched;
  text.current = onText;
  useEffect(() => { onState(state); if (state === "saved") changed(`p/${project}/story`); }, [state]);
  useEffect(() => {
    if (ready === null) return;
    teach(lang);
    const ws = Blockly.inject(box.current!, { toolbox: readOnly ? undefined : toolbox(lang), readOnly, media: "/vendor/blockly/", renderer: "zelos", theme, trashcan: !readOnly, sounds: false, zoom: { controls: true, startScale: 0.8, wheel: false, pinch: true }, move: { scrollbars: true, drag: true, wheel: true }, grid: { spacing: 28, length: 2, colour: "#d5dfe9", snap: false } });
    let extra: Record<string, unknown> = {};
    const load = (t: string) => {
      const doc = parse(t);
      extra = doc;
      Blockly.Events.disable();
      try { Blockly.serialization.workspaces.load(doc, ws, { recordUndo: false }); } catch (e) { tell(oops(e), undefined, true); } finally { Blockly.Events.enable(); }
    };
    load(ready);
    text.current(ready);
    let last = ready;
    sheet.current = {
      // Anything in the file that Blockly has no idea about stays there.
      read: () => { const now = Blockly.serialization.workspaces.save(ws) as Record<string, unknown>; const { blocks: _b, variables: _v, ...rest } = extra; return JSON.stringify({ ...rest, blocks: { languageVersion: 0, blocks: [] }, ...now }, null, 1); },
      calm: () => !ws.isDragging() && !Blockly.WidgetDiv.isVisible() && !Blockly.DropDownDiv.isVisible(),
      show: (t) => { const x = ws.scrollX, y = ws.scrollY; load(t); ws.scroll(x, y); text.current(t); },
    };
    const on = (e: Blockly.Events.Abstract) => { if (e.isUiEvent || ws.isDragging()) return; const now = sheet.current!.read(); if (now === last) return; last = now; text.current(now); touch.current(); };
    ws.addChangeListener(on);
    const size = new ResizeObserver(() => Blockly.svgResize(ws));
    size.observe(box.current!);
    return () => { size.disconnect(); ws.dispose(); };
    // What is on the sheet has to outlive this, for the last save; `useKeeping` is told first.
  }, [ready, lang]);
  return <div className="blockly" ref={box} />;
}

/** A still picture of a block program. */
export function BlocksPicture({ text }: { text: string }) {
  const { lang } = useT(), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    teach(lang);
    const ws = Blockly.inject(box.current!, { readOnly: true, media: "/vendor/blockly/", renderer: "zelos", theme, sounds: false, zoom: { startScale: 0.6 }, move: { scrollbars: false, drag: false, wheel: false } });
    try { Blockly.serialization.workspaces.load(parse(text), ws, { recordUndo: false }); } catch { /* then there is nothing to draw */ }
    const r = ws.getBlocksBoundingBox(), k = 0.6;
    box.current!.style.width = `${Math.max(60, (r.right - r.left) * k + 24)}px`;
    box.current!.style.height = `${Math.max(40, (r.bottom - r.top) * k + 24)}px`;
    Blockly.svgResize(ws);
    ws.scroll(12 - r.left * k, 12 - r.top * k);
    return () => ws.dispose();
  }, [text, lang]);
  return <div className="blocks-picture" ref={box} />;
}
