// Writing code. What you type is kept by itself; what a friend types at the same time shows up while you write.
import { autocompletion } from "@codemirror/autocomplete";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { Compartment, EditorState, Prec, StateEffect, StateField, Transaction } from "@codemirror/state";
import { EditorView, GutterMarker, gutter, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import type { Maker } from "@git4kids/desk/types";
import { changed, get } from "./api.ts";
import { useKeeping } from "./keeping.ts";
import type { Keeping, Sheet } from "./keeping.ts";
import { tell, tintOf } from "./ui.tsx";
import { useT } from "./words.ts";

const langOf = (name: string) => {
  const e = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return e === "py" ? python() : e === "html" || e === "htm" ? html({ autoCloseTags: false }) : e === "css" ? css() : ["js", "mjs", "ts", "json", "jsx", "tsx"].includes(e ?? "") ? javascript({ typescript: e === "ts", jsx: e === "jsx" || e === "tsx" }) : [];
};

// Help that gets in the way of somebody who types slowly, writes everything themselves and presses Enter at
// the end of a line: a suggestion that is taken without being picked, and an end tag or a } that is there already.
const calmly = [
  autocompletion({ selectOnOpen: false }),
  Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: ["(", "[", "'", '"', "'''", '"""'] } }])),
];

/** Goes in as far as the file already does. Python that is new gets the four spaces that Thonny and the teacher use. */
const stepIn = (name: string, text: string): string => {
  const first = /^(\t| {2,8})\S/m.exec(text)?.[1];
  return first ?? (/\.py$/i.test(name) ? "    " : "  ");
};

const look = EditorView.theme({
  "&": { height: "100%", fontSize: "15px", backgroundColor: "#fff" },
  ".cm-scroller": { fontFamily: "'Commit Mono', monospace", lineHeight: "1.6" },
  ".cm-gutters": { backgroundColor: "#f3f6f9", color: "#66718a", border: "none" },
  ".cm-activeLine": { backgroundColor: "#eef5fc" },
  ".cm-activeLineGutter": { backgroundColor: "#dfeaf5" },
  ".cm-who": { width: "76px", fontFamily: "Andika, sans-serif", fontSize: "12px", overflow: "hidden", whiteSpace: "nowrap" },
  "&.cm-focused": { outline: "none" },
});
const inks = syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.keyword, tags.tagName, tags.modifier], color: "#8a2f9c" }, { tag: [tags.string, tags.special(tags.string)], color: "#1d7a45" },
  { tag: [tags.number, tags.bool, tags.null, tags.unit, tags.color], color: "#b2480d" }, { tag: [tags.comment], color: "#5f6b80" },
  { tag: [tags.function(tags.variableName), tags.attributeName, tags.propertyName], color: "#1f55b5" }, { tag: [tags.definition(tags.variableName)], color: "#1d2340" },
]));

/** The smallest set of edits from one text to another, so nobody's cursor jumps. */
export function edits(a: string, b: string): { from: number; to: number; insert: string }[] {
  const A = a.split("\n"), B = b.split("\n");
  let s = 0, e = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const am = A.slice(s, A.length - e), bm = B.slice(s, B.length - e);
  const starts = [0];
  for (const l of A) starts.push(starts.at(-1)! + l.length + 1);
  const runs: [number, number, number, number][] = [];
  if (am.length * bm.length > 2_000_000) runs.push([0, am.length, 0, bm.length]);
  else {
    const w = bm.length + 1, t = new Uint32Array((am.length + 1) * w);
    for (let i = am.length - 1; i >= 0; i--) for (let j = bm.length - 1; j >= 0; j--) t[i * w + j] = am[i] === bm[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0, j = 0, i0 = 0, j0 = 0;
    const cut = () => { if (i > i0 || j > j0) runs.push([i0, i, j0, j]); };
    while (i < am.length && j < bm.length) {
      if (am[i] === bm[j]) { cut(); i++; j++; i0 = i; j0 = j; } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++; else j++;
    }
    i = am.length; j = bm.length;
    cut();
  }
  return runs.map(([i0, i1, j0, j1]) => {
    const from = starts[s + i0], to = starts[s + i1], ins = bm.slice(j0, j1).map((l) => `${l}\n`).join("");
    // The last line has nothing after it to lean on, so lean on what comes before.
    if (to > a.length) return from > 0 && !(i1 > i0 && j1 > j0) ? { from: from - 1, to: a.length, insert: ins ? `\n${ins.slice(0, -1)}` : "" } : { from: Math.min(from, a.length), to: a.length, insert: from > a.length ? `\n${ins.slice(0, -1)}` : ins.slice(0, -1) };
    return { from, to, insert: ins };
  });
}

const setMakers = StateEffect.define<Maker[]>();
const makers = StateField.define<Maker[]>({ create: () => [], update: (v, tr) => tr.effects.reduce((x, e) => (e.is(setMakers) ? e.value : x), v) });
class Who extends GutterMarker {
  who: string;
  constructor(who: string) { super(); this.who = who; }
  toDOM() { const d = document.createElement("span"); d.textContent = this.who; d.style.color = tintOf(this.who.split(" & ")[0]); return d; }
}
const whoGutter = [makers, gutter({
  class: "cm-who",
  lineMarker: (v, l) => { const n = v.state.doc.lineAt(l.from).number, m = v.state.field(makers); return m[n - 1] && m[n - 2]?.who !== m[n - 1].who ? new Who(m[n - 1].who) : null; },
  lineMarkerChange: (u) => u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(setMakers))),
})];

export function CodeEditor({ project, lane, name, readOnly, showWho, onState, onSaved }: { project: string; lane: string; name: string; readOnly?: boolean; showWho?: boolean; onState: (s: Keeping) => void; onSaved?: () => void }) {
  const { oops } = useT(), box = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null), sheet = useRef<Sheet | null>(null);
  const who = useRef(new Compartment()).current;
  const { state, ready, touched } = useKeeping(project, lane, name, sheet, (e) => tell(oops(e), undefined, true));
  const touch = useRef(touched);
  touch.current = touched;
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => { onState(state); if (state === "saved") { changed(`p/${project}/story`); saved.current?.(); } }, [state]);
  useEffect(() => {
    if (ready === null) return;
    let quiet = false;
    const v = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: ready,
        extensions: [basicSetup, calmly, keymap.of([indentWithTab]), indentUnit.of(stepIn(name, ready)), langOf(name), look, inks, EditorView.lineWrapping, who.of([]), EditorState.readOnly.of(!!readOnly), EditorView.contentAttributes.of({ "aria-label": name, spellcheck: "false" }),
          EditorView.updateListener.of((u) => { if (u.docChanged && !quiet) touch.current(); })],
      }),
    });
    view.current = v;
    // The file may use another sort of line ending; the program takes care of that.
    sheet.current = {
      read: () => v.state.doc.toString(),
      calm: () => !v.composing,
      show: (text) => {
        const now = v.state.doc.toString(), then = text.replace(/\r\n?/g, "\n");
        quiet = true;
        try { v.dispatch({ changes: edits(now, then), annotations: Transaction.addToHistory.of(false) }); } finally { quiet = false; }
      },
    };
    return () => { sheet.current = null; view.current = null; v.destroy(); };
  }, [ready, name]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: who.reconfigure(showWho ? whoGutter : []) });
    if (!showWho || state !== "saved") return;
    let stop = false;
    get<Maker[]>(`p/${project}/makers?lane=${lane}&name=${encodeURIComponent(name)}`).then((m) => { if (!stop) v.dispatch({ effects: setMakers.of(m) }); }, () => {});
    return () => { stop = true; };
  }, [showWho, state, ready]);
  return <div className="editor" ref={box} />;
}
