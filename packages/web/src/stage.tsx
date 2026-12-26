// The left page: the project itself. Scratch is played here, blocks and code are made here.
import { Suspense, lazy, useEffect, useState } from "react";
import type { FileInfo, Overview } from "@git4kids/desk/types";
import { act, call, changed, download, fileAt, get, pictureOf, seenArg, useData, usePress } from "./api.ts";
import { openFolder } from "./book.tsx";
import { useHello } from "./hello.ts";
import type { Keeping } from "./keeping.ts";
import { Room, ScratchPlayer, firstPage, webPage } from "./players.tsx";
import { Button, Dialog, Field, Trouble, pickFile } from "./ui.tsx";
import { useT } from "./words.ts";

const CodeEditor = lazy(() => import("./code.tsx").then((m) => ({ default: m.CodeEditor })));
const BlocksEditor = lazy(() => import("./blocks.tsx").then((m) => ({ default: m.BlocksEditor })));

interface Props { overview: Overview; readOnly: boolean; onState: (s: Keeping) => void; onPhoto?: (b: Blob) => void; onFiles: (f: File[]) => void }

export function Stage({ overview: o, readOnly, onState, onPhoto, onFiles }: Props) {
  const { t } = useT(), [name, setName] = useState<string | null>(null), [adding, setAdding] = useState(false);
  const file = o.files.find((f) => f.name === name) ?? o.files.find((f) => f.name.endsWith(".sb3")) ?? o.files.find((f) => f.kind === "blockly" || f.name.endsWith(".blocks")) ?? o.files.find((f) => f.name === firstPage(o.files)) ?? o.files.find((f) => f.kind === "text") ?? o.files[0];
  const many = o.files.length > 1 || o.info.kind === "web" || o.info.kind === "code";
  useEffect(() => { onState("saved"); }, [file?.name]);
  return (
    <div className="stage">
      {many && <nav className="files" aria-label={t("files")}>
        {o.files.map((f) => <button type="button" key={f.name} aria-pressed={f === file} onClick={() => setName(f.name)}>{f.name}</button>)}
        {!readOnly && <Button look="quiet" icon="plus" aria-label={t("addFile")} title={t("addFile")} onClick={() => setAdding(true)} />}
      </nav>}
      {!file && <p className="empty">{t("noFile")} <Button onClick={() => pickFile("", onFiles)}>{t("pickFile")}</Button></p>}
      {file && <OneFile key={file.name} file={file} overview={o} readOnly={readOnly} onState={onState} onPhoto={onPhoto} onFiles={onFiles} />}
      {adding && <NewFile id={o.info.id} lane={o.lane.id} files={o.files} onClose={() => setAdding(false)} onMade={setName} />}
    </div>
  );
}

function OneFile({ file: f, ...rest }: Props & { file: FileInfo }) {
  const { overview: o, readOnly, onState } = rest, { t } = useT();
  if (f.name.toLowerCase().endsWith(".sb3") && f.kind === "scratch") return <ScratchStage file={f} {...rest} />;
  if (f.name.endsWith(".blocks")) return <BlocksStage file={f} overview={o} readOnly={readOnly} onState={onState} onPhoto={rest.onPhoto} />;
  if (/\.(png|jpe?g|gif|svg|webp)$/i.test(f.name) && f.kind !== "text") return <div className="just-a-picture"><img src={`/api/${fileAt(o.info.id, o.lane.id, f.name, o.moment)}`} alt={f.name} /></div>;
  if (f.kind === "text" || f.kind === "json" || f.kind === "xml") return <CodeStage file={f} overview={o} readOnly={readOnly} onState={onState} />;
  return <p className="quiet">{t("notText")} <Button onClick={() => download(`/api/${fileAt(o.info.id, o.lane.id, f.name)}&download`)}>{t("getFile")}</Button></p>;
}

function ScratchStage({ overview: o, file: f, readOnly, onPhoto, onFiles }: Props & { file: FileInfo }) {
  const { t } = useT(), hello = useHello(), id = o.info.id, lane = o.lane.id, { press, error } = usePress();
  const { data: where } = useData<{ dir: string | null; trouble: string | null; used: boolean }>(hello.place === "here" ? `p/${id}/where?lane=${lane}` : null);
  // Only somebody who has the file open in Scratch has to open it again.
  const others = (hello.place === "hub" || where?.used) && o.last && !o.last.who.split(" & ").some((w) => hello.who.split(" & ").includes(w)) ? o.last.who : null;
  const photo = onPhoto && ((url: string) => { const b = pictureOf(url); if (b) onPhoto(b); });
  return (
    <>
      <ScratchPlayer project={id} lane={lane} name={f.name} rev={seenArg(o.moment)} onPhoto={photo} />
      {!readOnly && <div className="how">
        {others && <p className="notice">{t("wovenScratch", { who: others })}</p>}
        <p>{hello.place === "here" ? t("scratchHow", { file: f.name }) : t("scratchHub")}</p>
        <div className="row">
          {hello.place === "here" && where?.dir && <Button look="main" icon="folder" onClick={() => press(() => openFolder(id, lane))}>{t("openFolder")}</Button>}
          <Button icon="file" onClick={() => download(`/api/${fileAt(id, lane, f.name)}&download`)}>{t("getFile")}</Button>
          <Button onClick={() => pickFile(".sb3", onFiles)}>{t("putFile")}</Button>
        </div>
        {where?.dir && <p className="path small">{where.dir}</p>}
        <Trouble error={error} />
      </div>}
    </>
  );
}

function CodeStage({ overview: o, file: f, readOnly, onState }: { overview: Overview; file: FileInfo; readOnly: boolean; onState: (s: Keeping) => void }) {
  const { t } = useT(), hello = useHello(), id = o.info.id, lane = o.lane.id, [who, setWho] = useState(false), [page, setPage] = useState<string | null>(null), [state, setState] = useState<Keeping>("saved"), [sure, setSure] = useState(false), [name, setName] = useState<string | null>(null);
  const { press, busy, error } = usePress(), start = /\.html?$/i.test(f.name) ? f.name : firstPage(o.files);
  const [due, setDue] = useState<string | null>(null);
  // Pressing Run right after typing means: run what I just typed.
  useEffect(() => {
    if (!due || state === "saving") return;
    setDue(null);
    press(async () => { const now = await get<Overview>(`p/${id}?lane=${lane}`); setPage(await webPage(id, lane, due)); setRan(seenArg(now.moment)); });
  }, [due, state]);
  // What is on show does not change by itself, so say when it is not what the project looks like now.
  const [ran, setRan] = useState(""), [old, setOld] = useState(false), moment = seenArg(o.moment);
  useEffect(() => {
    setOld(false);
    if (page === null || moment === ran) return;
    const x = setTimeout(() => setOld(true), 900);
    return () => clearTimeout(x);
  }, [page === null, moment, ran]);
  return (
    <>
      <div className="code-bar">
        {start && <Button look="main" disabled={busy} onClick={() => setDue(start)}>{t("run")}</Button>}
        {page !== null && <Button onClick={() => setPage(null)}>{t("stopGame")}</Button>}
        {old && <span className="stale" role="status">{t("runAgain")}</span>}
        <span className="space" />
        <Button look="quiet" aria-pressed={who} onClick={() => setWho(!who)}>{t("whoWrote")}</Button>
        {!readOnly && <Button look="quiet" className="slim" icon="draw" aria-label={t("rename")} onClick={() => setName(f.name)}>{t("rename")}</Button>}
        {!readOnly && <Button look="quiet" className="slim" icon="close" aria-label={t("removeFile")} onClick={() => setSure(true)}>{t("removeFile")}</Button>}
      </div>
      <Trouble error={error} />
      <div className={`split ${page !== null ? "two" : ""}`}>
        <Suspense fallback={null}><CodeEditor project={id} lane={lane} name={f.name} readOnly={readOnly} showWho={who} onState={(s) => { setState(s); onState(s); }} /></Suspense>
        {page !== null && <Room page={page} title={f.name} onGo={(to) => setDue(to)} />}
      </div>
      {!start && hello.place === "here" && <p className="how-code">{t("runOutside")} <Button look="quiet" icon="folder" onClick={() => press(() => openFolder(id, lane))}>{t("openFolder")}</Button></p>}
      {sure && <Dialog title={t("removeFile")} onClose={() => setSure(false)} foot={<><Button onClick={() => setSure(false)}>{t("cancel")}</Button><Button look="main" onClick={() => press(async () => { await act(id, { do: "file-gone", lane, name: f.name }); setSure(false); })}>{t("removeFile")}</Button></>}><p><b>{f.name}</b></p></Dialog>}
      {name !== null && <Dialog title={t("rename")} onClose={() => setName(null)} foot={<Button look="main" type="submit" form="rename">{t("ok")}</Button>}><form id="rename" onSubmit={(e) => { e.preventDefault(); if (name.trim() && name !== f.name) press(() => act(id, { do: "file-name", lane, name: f.name, to: name.trim() })); setName(null); }}><Field label={t("fileName")} value={name} onChange={(e) => setName(e.target.value)} autoFocus /></form></Dialog>}
    </>
  );
}

function BlocksStage({ overview: o, file: f, readOnly, onState, onPhoto }: { overview: Overview; file: FileInfo; readOnly: boolean; onState: (s: Keeping) => void; onPhoto?: (b: Blob) => void }) {
  const { t, lang } = useT(), [text, setText] = useState(""), [page, setPage] = useState<string | null>(null), { press, error } = usePress();
  const [ran, setRan] = useState("");
  const run = () => press(async () => { const m = await import("./blocks.tsx"); setPage(null); setRan(text); await new Promise((r) => setTimeout(r)); setPage(m.blocksPage(text, lang)); });
  return (
    <>
      <div className="code-bar"><Button look="main" disabled={!text} onClick={run}>{t("run")}</Button>{page !== null && <Button onClick={() => setPage(null)}>{t("stopGame")}</Button>}{page !== null && ran !== text && <span className="stale" role="status">{t("runAgain")}</span>}</div>
      <Trouble error={error} />
      <div className={`split ${page !== null ? "two" : ""}`}>
        <Suspense fallback={null}><BlocksEditor project={o.info.id} lane={o.lane.id} name={f.name} readOnly={readOnly} onState={onState} onText={setText} /></Suspense>
        {page !== null && <Room page={page} title={f.name} onPhoto={onPhoto} />}
      </div>
    </>
  );
}

function NewFile({ id, lane, files, onClose, onMade }: { id: string; lane: string; files: FileInfo[]; onClose: () => void; onMade: (n: string) => void }) {
  const { t } = useT(), [name, setName] = useState(""), { press, busy, error } = usePress();
  const other = /\.([^.]+)$/.exec(files.find((f) => f.kind === "text")?.name ?? "")?.[1] ?? "txt";
  const make = () => press(async () => {
    let n = name.trim();
    if (!/\.\w+$/.test(n)) n += `.${other}`;
    if (files.some((f) => f.name.toLowerCase() === n.toLowerCase())) throw new Error("There is already a file with that name");
    const r = await call<{ name?: string }>("PUT", `p/${id}/file?lane=${lane}&name=${encodeURIComponent(n)}`, new Uint8Array());
    changed(`p/${id}`);
    onMade(r.name ?? n);
    onClose();
  });
  return <Dialog title={t("addFile")} onClose={onClose} foot={<Button look="main" type="submit" form="file" disabled={busy || !name.trim()}>{t("ok")}</Button>}><form id="file" onSubmit={(e) => { e.preventDefault(); if (name.trim()) make(); }}><Field label={t("fileName")} value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={`game.${other}`} /><Trouble error={error} /></form></Dialog>;
}
