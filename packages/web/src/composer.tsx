// Writing in the logbook: words, a picture, a drawing, a sound or a film.
import { useEffect, useRef, useState } from "react";
import type { Page, PageKind } from "@git4kids/desk/types";
import { act, blobUrl, usePress } from "./api.ts";
import type { Draft } from "./drafts.ts";
import { findDraft, keepDraft, tidyPicture } from "./drafts.ts";
import { asData } from "./shelf.tsx";
import { Button, Dialog, Trouble, pickFile } from "./ui.tsx";
import { useT } from "./words.ts";
import type { Word } from "./words.ts";

/** The first three are asked in every lesson plan; the others come from the same place. */
export const QUESTIONS: [Word, PageKind][] = [["askWhat", "decision"], ["askWhy", "decision"], ["askBest", "note"], ["askIdea", "note"], ["askChange", "note"], ["askError", "note"], ["askNext", "note"]];

export function Composer({ project, lane, chapter, hand, taken }: { project: string; lane: string; chapter?: string; hand: Blob | null; taken: () => void }) {
  const { t } = useT(), key = `${project}/${lane}`, { press, busy, error } = usePress();
  const [draft, setDraft] = useState<Draft>({ text: "" }), [asking, setAsking] = useState(false), [drawing, setDrawing] = useState(false), [taping, setTaping] = useState(false), [ready, setReady] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setReady(false); void findDraft(key).then((d) => { setDraft(d ?? { text: "" }); setReady(true); }); }, [key]);
  useEffect(() => { if (ready) void keepDraft(key, draft); }, [draft]);
  useEffect(() => { if (hand) { setDraft((d) => ({ ...d, media: { kind: "picture", blob: hand } })); taken(); field.current?.focus(); } }, [hand]);
  useEffect(() => { const f = field.current; if (f) { f.style.height = "auto"; f.style.height = `${Math.min(f.scrollHeight, 220)}px`; } }, [draft.text]);
  const media = (kind: PageKind, blob: Blob) => setDraft((d) => ({ ...d, media: { kind, blob } }));
  const picture = (f: File[]) => press(async () => media("picture", await tidyPicture(f[0])));
  const put = () => press(async () => {
    const q = QUESTIONS.find(([w]) => t(w) === draft.ask);
    await act(project, { do: "page", page: { kind: draft.media?.kind ?? q?.[1] ?? "note", lane, chapter, text: draft.text.trim() || undefined, ask: draft.ask, type: draft.media?.blob.type }, ...(draft.media ? { data: await asData(draft.media.blob) } : {}) });
    setDraft({ text: "" });
  });
  const something = !!draft.text.trim() || !!draft.media;
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (something) put(); }} onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); picture([f]); } }}>
      {draft.ask && <p className="asked"><span>{draft.ask}</span><Button look="quiet" icon="close" aria-label={t("close")} onClick={() => setDraft((d) => ({ ...d, ask: undefined }))} /></p>}
      {draft.media && <div className="attached"><Preview {...draft.media} /><Button look="quiet" icon="close" aria-label={t("remove")} onClick={() => setDraft((d) => ({ ...d, media: undefined }))} /></div>}
      {taping && <Tape onDone={(b) => { setTaping(false); if (b) media("sound", b); }} onPart={(b) => void keepDraft(key, { ...draft, media: { kind: "sound", blob: b } })} />}
      <textarea ref={field} rows={1} aria-label={draft.ask ?? t("writeHere")} placeholder={t("writeHere")} value={draft.text} onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && something) { e.preventDefault(); put(); } }} />
      <div className="tools">
        <Button look="quiet" icon="ask" aria-expanded={asking} onClick={() => setAsking(!asking)}>{t("ask")}</Button>
        <Button look="quiet" icon="picture" title={t("photo")} aria-label={t("photo")} onClick={() => pickFile("image/*", picture)} />
        <Button look="quiet" icon="draw" title={t("draw")} aria-label={t("draw")} onClick={() => setDrawing(true)} />
        <Button look="quiet" icon="mic" title={t("speak")} aria-label={t("speak")} disabled={taping} onClick={() => setTaping(true)} />
        <Button look="quiet" icon="film" title={t("film")} aria-label={t("film")} onClick={() => pickFile("video/*", (f) => media("video", f[0]), { capture: "environment" })} />
        <Button look="main" type="submit" disabled={!something || busy}>{t("add")}</Button>
      </div>
      {asking && <ul className="questions">{QUESTIONS.map(([w]) => <li key={w}><button type="button" onClick={() => { setDraft((d) => ({ ...d, ask: t(w) })); setAsking(false); field.current?.focus(); }}>{t(w)}</button></li>)}</ul>}
      <Trouble error={error} />
      {drawing && <Draw onClose={() => setDrawing(false)} onDone={(b) => { media("drawing", b); setDrawing(false); }} />}
    </form>
  );
}

function Preview({ kind, blob }: { kind: PageKind; blob: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url ? kind === "sound" ? <audio controls src={url} /> : kind === "video" ? <video controls src={url} /> : <img src={url} alt="" /> : null;
}

export function PageMedia({ project, page }: { project: string; page: Page }) {
  if (!page.blob) return null;
  const url = blobUrl(project, { blob: page.blob, type: page.type });
  return page.kind === "sound" ? <audio controls src={url} /> : page.kind === "video" ? <video controls src={url} /> : <img src={url} alt={page.text ?? ""} loading="lazy" />;
}

function Tape({ onDone, onPart }: { onDone: (b: Blob | null) => void; onPart: (b: Blob) => void }) {
  const { t } = useT(), [secs, setSecs] = useState(0), [error, setError] = useState<Error | null>(null), rec = useRef<MediaRecorder | null>(null);
  useEffect(() => {
    let off = false, stream: MediaStream | null = null;
    const parts: Blob[] = [];
    const all = () => new Blob(parts, { type: rec.current?.mimeType.split(";")[0] || "audio/webm" });
    Promise.resolve().then(() => navigator.mediaDevices.getUserMedia({ audio: true })).then((s) => {
      if (off) { s.getTracks().forEach((x) => x.stop()); return; }
      stream = s;
      const r = (rec.current = new MediaRecorder(s));
      r.ondataavailable = (e) => { if (e.data.size) { parts.push(e.data); onPart(all()); } };
      r.onstop = () => { s.getTracks().forEach((x) => x.stop()); if (!off) onDone(parts.length ? all() : null); };
      r.start(1000);
    }).catch(() => { if (!off) setError(new Error(t("noMic"))); });
    const clock = setInterval(() => setSecs((x) => x + 1), 1000);
    return () => { off = true; clearInterval(clock); if (rec.current?.state === "recording") rec.current.stop(); stream?.getTracks().forEach((x) => x.stop()); };
  }, []);
  if (error) return <div className="tape"><Trouble error={error} /><Button onClick={() => onDone(null)}>{t("ok")}</Button></div>;
  return <div className="tape" role="status"><i className="red" /><span>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</span><Button look="main" onClick={() => { if (rec.current) rec.current.stop(); else onDone(null); }}>{t("stopSpeak")}</Button></div>;
}

const PENS = ["#1d2340", "#d8392b", "#2b62c4", "#2f8a4e", "#f2c12e", "#ef7d22", "#7a4bb5", "#ffffff"];
function Draw({ onClose, onDone }: { onClose: () => void; onDone: (b: Blob) => void }) {
  const { t } = useT(), at = useRef<HTMLCanvasElement>(null), [pen, setPen] = useState(PENS[0]), [wide, setWide] = useState(6), past = useRef<ImageData[]>([]), [strokes, setStrokes] = useState(0);
  const line = useRef<{ x: number; y: number } | null>(null);
  const g = () => at.current!.getContext("2d", { willReadFrequently: true })!;
  const keep = "g4k-drawing";
  useEffect(() => {
    const c = g();
    c.fillStyle = "#fff";
    c.fillRect(0, 0, 960, 640);
    void findDraft(keep).then(async (d) => { if (d?.media) { c.drawImage(await createImageBitmap(d.media.blob), 0, 0); setStrokes(1); } });
  }, []);
  const spot = (e: React.PointerEvent) => { const r = at.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * 960, y: ((e.clientY - r.top) / r.height) * 640 }; };
  const draw = (to: { x: number; y: number }) => { const c = g(), from = line.current!; c.strokeStyle = pen; c.lineWidth = pen === "#ffffff" ? wide * 4 : wide; c.lineCap = "round"; c.beginPath(); c.moveTo(from.x, from.y); c.lineTo(to.x, to.y); c.stroke(); line.current = to; };
  const blob = () => new Promise<Blob>((r) => at.current!.toBlob((b) => r(b!), "image/png"));
  return (
    <Dialog title={t("draw")} wide onClose={onClose} foot={<Button look="main" disabled={!strokes} onClick={() => void blob().then((b) => { void keepDraft(keep, { text: "" }); onDone(b); })}>{t("drawn")}</Button>}>
      <div className="pens" role="group">
        {PENS.map((c) => <button type="button" key={c} aria-label={c} aria-pressed={pen === c} style={{ background: c }} onClick={() => setPen(c)} />)}
        <span className="space" />
        {[3, 6, 14].map((w) => <button type="button" key={w} className="nib" aria-label={`${w}`} aria-pressed={wide === w} onClick={() => setWide(w)}><i style={{ width: w + 3, height: w + 3 }} /></button>)}
        <Button look="quiet" icon="undo" aria-label={t("undo")} disabled={!strokes} onClick={() => { const p = past.current.pop(); if (p) g().putImageData(p, 0, 0); setStrokes(past.current.length); }} />
      </div>
      <canvas ref={at} width={960} height={640} className="easel"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); past.current = [...past.current.slice(-19), g().getImageData(0, 0, 960, 640)]; line.current = spot(e); draw(line.current); }}
        onPointerMove={(e) => { if (line.current) draw(spot(e)); }}
        onPointerUp={() => { line.current = null; setStrokes((n) => n + 1); void blob().then((b) => keepDraft(keep, { text: "", media: { kind: "drawing", blob: b } })); }}
        onPointerCancel={() => { line.current = null; }} />
    </Dialog>
  );
}
