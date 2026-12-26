// Saving while somebody types. Every keystroke is noted in the browser at once, and goes to the
// program about a second later. If the program is away, the browser keeps it and tries again;
// if the browser is closed first, it is handed over next time.
import { useEffect, useRef, useState } from "react";
import type { SaveReply, Seen } from "@git4kids/desk/types";
import { call, fileAt, get, useNews } from "./api.ts";

interface Jotted { base: Seen; text: string; when: number }

// Each tab has its own notes, so two tabs with one file never hand over each other's half-typed words.
const TAB = Math.random().toString(36).slice(2, 10);
void navigator.locks?.request(`g4k-tab:${TAB}`, () => new Promise(() => {}));
const FRONT = "g4k-jot:";
const place = (project: string, lane: string, name: string) => `:${project}:${lane}:${name}`;

function jot(k: string, j: Jotted): void {
  try { localStorage.setItem(k, JSON.stringify(j)); } catch { /* full: the save a second from now still counts */ }
}
/** What a tab that is gone had not handed over yet. */
async function leftBehind(where: string): Promise<[string, Jotted][]> {
  const alive = new Set((await navigator.locks?.query())?.held?.map((l) => l.name) ?? []);
  const out: [string, Jotted][] = [];
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(FRONT) || !k.endsWith(where) || (k !== FRONT + TAB + where && alive.has(`g4k-tab:${k.slice(FRONT.length, -where.length)}`))) continue;
    try { out.push([k, JSON.parse(localStorage.getItem(k)!) as Jotted]); } catch { /* half written */ }
  }
  return out.sort((a, b) => a[1].when - b[1].when);
}

export type Keeping = "saved" | "saving" | "away";

/** What an editor has to be able to do. */
export interface Sheet {
  read: () => string;
  /** Put this text on the screen, disturbing the person as little as possible. */
  show: (text: string) => void;
  /** False while a block is in the air or a letter is half typed. */
  calm: () => boolean;
}

/** Saves of one file that are on their way, so they arrive in the order they were made. */
const onTheWay = new Map<string, Promise<unknown>>();

/** Keeps one file in step. `touched` is to be called on every change the person makes. */
export function useKeeping(project: string, lane: string, name: string, sheet: React.RefObject<Sheet | null>, onError?: (e: Error) => void): { state: Keeping; ready: string | null; touched: () => void } {
  const [state, setState] = useState<Keeping>("saved");
  const [ready, setReady] = useState<string | null>(null);
  const where = place(project, lane, name), k = FRONT + TAB + where;
  const fresh = () => ({ base: null as Seen | null, sent: "", timer: 0, busy: false, dirty: false, gone: false, woven: false, unsure: false });
  const job = useRef(fresh());
  const dec = new TextDecoder(), enc = new TextEncoder();
  const put = (text: string, base: Seen, again: boolean, more?: RequestInit): Promise<SaveReply> => {
    const go = () => call<SaveReply>("PUT", `p/${project}/file?lane=${lane}&name=${encodeURIComponent(name)}&base=${encodeURIComponent(JSON.stringify(base))}${again ? "&again" : ""}`, enc.encode(text), more);
    const before = onTheWay.get(where);
    const mine = before ? before.then(go, go) : go();
    onTheWay.set(where, mine);
    const over = () => { if (onTheWay.get(where) === mine) onTheWay.delete(where); };
    mine.then(over, over);
    return mine;
  };
  const fetchNow = async (): Promise<{ text: string; moment: Seen }> => {
    // The moment and the text have to belong together, so ask for the text of that very moment.
    const { moment } = await get<{ moment: Seen }>(`p/${project}?lane=${lane}`);
    return { text: dec.decode(await get<Uint8Array>(fileAt(project, lane, name, moment))), moment };
  };

  const catchUp = async () => {
    const j = job.current;
    if (j.gone || !sheet.current) return;
    // Not now, then: right after the save that is under way. Whatever is new must not be forgotten.
    if (j.dirty || j.busy) { j.woven = true; return; }
    if (!sheet.current.calm()) { setTimeout(() => { if (!j.gone) void catchUp().catch(() => {}); }, 700); return; }
    const before = sheet.current.read();
    const { text, moment } = await fetchNow();
    if (j.gone || !sheet.current) return;
    if (j.dirty || j.busy || sheet.current.read() !== before) { j.woven = true; return; }
    j.base = moment;
    j.woven = false;
    j.sent = text;
    if (text !== before) sheet.current?.show(text);
  };

  const save = async () => {
    const j = job.current;
    if (j.busy || !j.dirty || !j.base || !sheet.current) return;
    j.busy = true;
    j.dirty = false;
    const text = sheet.current.read();
    if (!j.gone) setState("saving");
    try {
      const r = await put(text, j.base, j.unsure);
      // "Saved" is only said when the program has really said so.
      if (!r?.moment || !["saved", "same", "old"].includes(r.is)) throw new Error("The program does not answer");
      j.base = r.moment;
      j.sent = text;
      j.unsure = false;
      j.woven ||= r.woven;
      j.busy = false;
      if (j.gone) return;
      if (!j.dirty) localStorage.removeItem(k);
      else jot(k, { base: j.base, text: sheet.current?.read() ?? text, when: Date.now() });
      setState(j.dirty ? "saving" : "saved");
      if (j.dirty) later(600);
      else if (j.woven) await catchUp().catch(() => {});
    } catch (e) {
      // It may have arrived all the same, with only the answer getting lost.
      j.busy = false;
      j.dirty = true;
      j.unsure = true;
      if (j.gone) return;
      setState("away");
      if ((e as { status?: number }).status) onError?.(e as Error);
      later(2500);
    }
  };
  const later = (ms: number) => { const j = job.current; clearTimeout(j.timer); if (!j.gone) j.timer = window.setTimeout(() => void save(), ms); };

  const touched = () => {
    const j = job.current;
    if (!sheet.current) return;
    if (!j.base) { setState("away"); return; }
    const text = sheet.current.read();
    if (text === j.sent && !j.dirty && !j.busy) return;
    j.dirty = true;
    jot(k, { base: j.base, text, when: Date.now() });
    setState((s) => (s === "away" ? s : "saving"));
    later(800);
  };

  useEffect(() => {
    const j = (job.current = fresh());
    setReady(null);
    setState("saved");
    let stop = false;
    void (async () => {
      await onTheWay.get(where)?.catch(() => {});
      for (const [was, left] of await leftBehind(where)) {
        // The browser was closed before this reached the program.
        const ok = await put(left.text, left.base, true).then(() => true, () => false);
        if (ok) localStorage.removeItem(was);
      }
      const { text, moment } = await fetchNow();
      if (stop) return;
      j.base = moment;
      j.sent = text;
      setReady(text);
    })().catch((e: Error) => onError?.(e));
    const closing = () => {
      if (!j.dirty || !j.base || !sheet.current) return;
      const text = sheet.current.read();
      jot(k, { base: j.base, text, when: Date.now() });
      // With a save still on its way there is no telling which would arrive first. The note stays, and is handed over next time.
      if (!j.busy && text.length < 60_000) void put(text, j.base, true, { keepalive: true }).then(() => { if (!j.dirty || sheet.current?.read() === text) localStorage.removeItem(k); }, () => {});
    };
    const hidden = () => { if (document.visibilityState === "hidden") { clearTimeout(j.timer); void save(); } };
    addEventListener("pagehide", closing);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stop = true;
      clearTimeout(j.timer);
      j.gone = true;
      removeEventListener("pagehide", closing);
      document.removeEventListener("visibilitychange", hidden);
      if ((j.dirty || j.busy) && j.base && sheet.current) {
        const text = sheet.current.read();
        jot(k, { base: j.base, text, when: Date.now() });
        void put(text, j.base, true).then(() => localStorage.removeItem(k), () => {});
      }
    };
  }, [k]);

  useNews((n) => { if (n.project === project && job.current.base) void catchUp().catch(() => {}); });
  return { state, ready, touched };
}
