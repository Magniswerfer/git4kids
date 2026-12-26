// The small parts everything else is put together from.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useT } from "./words.ts";

const PATHS = {
  undo: "M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3",
  redo: "m15 5 5 5-5 5M20 10H10a6 6 0 0 0 0 12h3",
  plus: "M12 4v16M4 12h16",
  close: "m5 5 14 14M19 5 5 19",
  star: "m12 3 2.700 5.900 6.300.700-4.700 4.300 1.300 6.300L12 17l-5.600 3.200 1.300-6.300L3 9.600l6.300-.700z",
  mic: "M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4",
  picture: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M15.500 9h.01",
  draw: "m4 20 1-5L16 4l4 4L9 19zM14 6l4 4",
  film: "M3 6h12v12H3zM15 10l6-3v10l-6-3",
  find: "M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500 21 21",
  folder: "M3 6h6l2 2h10v11H3z",
  back: "m14 5-7 7 7 7",
  next: "m10 5 7 7-7 7",
  ask: "M8.500 9a3.500 3.500 0 1 1 5 3.200c-1 .500-1.500 1.300-1.500 2.300M12 18h.01",
  bug: "M8 9a4 4 0 0 1 8 0v5a4 4 0 0 1-8 0zM4 7l4 3M20 7l-4 3M3 14h5M16 14h5M5 20l4-3M19 20l-4-3M10 5 8 3M14 5l2-2",
  show: "M3 4h18v12H3zM12 16v5M8 21h8",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  gear: "M12 8.500a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22, fill = false }: { name: IconName; size?: number; fill?: boolean }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth={name === "more" ? 4 : 2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
export const Flag = () => <svg className="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v18" stroke="#2a6b35" strokeWidth="2.600" strokeLinecap="round" /><path d="M5 4c5-2.500 8 2.500 15 0v10c-7 2.500-10-2.500-15 0z" fill="#3fa54e" stroke="#2a6b35" strokeWidth="1.500" strokeLinejoin="round" /></svg>;
export const Stop = () => <svg className="icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 2.500h8L21.500 8v8L16 21.500H8L2.500 16V8z" fill="#d8392b" stroke="#8f1f15" strokeWidth="1.500" /></svg>;

type Look = "main" | "plain" | "quiet";
export function Button({ look = "plain", icon, children, className = "", ...rest }: { look?: Look; icon?: IconName } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`button ${look} ${children ? "" : "bare"} ${className}`} {...rest}>{icon && <Icon name={icon} />}{children && <span>{children}</span>}</button>;
}

/** The thing this whole program is about: every step has one of these. */
export function Switch({ on, half, label, onChange, disabled }: { on: boolean; half?: boolean; label: string; onChange: () => void; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} title={label} disabled={disabled} className={`switch ${on ? "on" : ""} ${half ? "half" : ""}`} onClick={(e) => { e.stopPropagation(); onChange(); }}><i /></button>;
}

export function Dialog({ title, onClose, children, wide, foot }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), { t } = useT();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // The browser would pick the first button, the one that closes. Then a space or Enter shuts it by accident.
    (d.querySelector<HTMLElement>(".inside :is(input:not([type=radio],[type=checkbox]), textarea)") ?? d).focus();
    return () => d.close();
  }, []);
  const down = useRef(false);
  return (
    <dialog ref={ref} tabIndex={-1} className={`dialog ${wide ? "wide" : ""}`} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { down.current = e.target === ref.current; }}
      onClick={(e) => { if (e.target === ref.current && down.current) onClose(); }}>
      <div className="sheet">
        <header><h2>{title}</h2><Button look="quiet" icon="close" aria-label={t("close")} onClick={onClose} /></header>
        <div className="inside">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
      <Toasts />
    </dialog>
  );
}

// ------------------------------------------------------------------- short messages

interface Toast { id: number; text: string; act?: { label: string; go: () => void }; bad?: boolean }
let toasts: Toast[] = [];
let nextId = 1;
const ears = new Set<() => void>();
const set = (t: Toast[]) => { toasts = t; ears.forEach((f) => f()); };
export function tell(text: string, act?: Toast["act"], bad = false): void {
  const id = nextId++;
  // An Undo is about the last thing that happened, so there is never more than one.
  set([...toasts.filter((x) => x.text !== text && !(act && x.act)).slice(-2), { id, text, act, bad }]);
  const later = () => setTimeout(() => set(toasts.filter((x) => x.id !== id)), act || bad ? 12_000 : 4500);
  // Somebody who is busy in Scratch or Thonny gets to see it when they come back here.
  if (document.hasFocus()) later(); else window.addEventListener("focus", later, { once: true });
}
/** Nothing behind an open window can be pressed, so the messages are shown inside it. */
export function Toasts() {
  const list = useSyncExternalStore((f) => { ears.add(f); return () => ears.delete(f); }, () => toasts);
  return <div className="toasts" role="status">{list.map((x) => <div key={x.id} className={`toast ${x.bad ? "bad" : ""}`}><span>{x.text}</span>{x.act && <button type="button" onClick={() => { x.act!.go(); set(toasts.filter((y) => y.id !== x.id)); }}>{x.act.label}</button>}</div>)}</div>;
}

export function Trouble({ error }: { error: Error | null | undefined }) {
  const { oops } = useT();
  return error ? <p className="trouble" role="alert">{oops(error)}</p> : null;
}

export function Field({ label, hint, ...rest }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <label className="field"><b>{label}</b><input autoComplete="off" {...rest} />{hint && <small>{hint}</small>}</label>;
}

/** Drop a file anywhere on the page. */
export function DropZone({ onFiles, say, children }: { onFiles: (f: File[]) => void; say: string; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const fn = useRef(onFiles);
  fn.current = onFiles;
  useEffect(() => {
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (has(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); if (!e.defaultPrevented || e.dataTransfer!.files.length) fn.current([...e.dataTransfer!.files]); };
    addEventListener("dragenter", enter); addEventListener("dragover", enter); addEventListener("dragleave", leave); addEventListener("drop", drop);
    return () => { removeEventListener("dragenter", enter); removeEventListener("dragover", enter); removeEventListener("dragleave", leave); removeEventListener("drop", drop); };
  }, []);
  return <>{children}{over && <div className="dropping"><p>{say}</p></div>}</>;
}

export function pickFile(accept: string, then: (f: File[]) => void, more: { capture?: string; multiple?: boolean } = {}): void {
  const i = document.createElement("input");
  i.type = "file";
  i.accept = accept;
  if (more.multiple) i.multiple = true;
  if (more.capture) i.setAttribute("capture", more.capture);
  i.onchange = () => { if (i.files?.length) then([...i.files]); };
  i.click();
}

/** One steady colour for each person. */
const TINTS = ["#2f62c0", "#c2402f", "#2c7f4b", "#8a4fb0", "#b0671a", "#177f86", "#b53f77", "#5a6472"];
export const tintOf = (who: string): string => { let h = 7; for (const c of who) h = (h * 31 + c.codePointAt(0)!) >>> 0; return TINTS[h % TINTS.length]; };
export function Face({ who, size = 28 }: { who: string; size?: number }) {
  return <span className="faces" aria-hidden="true">{who.split(" & ").map((n) => <i key={n} className="face" style={{ background: tintOf(n), width: size, height: size, fontSize: size * 0.5 }}>{[...n][0]?.toUpperCase()}</i>)}</span>;
}
