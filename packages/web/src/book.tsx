// One project, as an open exercise book: the project on the left page, the logbook on the right,
// and the try-outs as tabs sticking out of the top.
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import type { LaneInfo, Overview, Part } from "@git4kids/desk/types";
import { act, call, changed, download, post, useData, usePress } from "./api.ts";
import { Choices } from "./choices.tsx";
import { useHello } from "./hello.ts";
import { HubPanel, LookOnly } from "./hub.tsx";
import type { Keeping } from "./keeping.ts";
import { Logbook } from "./logbook.tsx";
import { Parts } from "./parts.tsx";
import { People } from "./settings.tsx";
import { CoverPick, FoundNote, takeFiles } from "./shelf.tsx";
import { Stage } from "./stage.tsx";
import { Button, Dialog, DropZone, Face, Field, Trouble, tell } from "./ui.tsx";
import { useT } from "./words.ts";

type Open = "try" | "keep" | "aside" | "drawer" | "choices" | "take" | "cover" | "hub" | "who" | "different" | null;

export function Book({ id, lane }: { id: string; lane: string }) {
  const { t, oops } = useT(), hello = useHello(), [, go] = useLocation();
  const { data: o, error } = useData<Overview>(`p/${id}?lane=${lane}`);
  const [open, setOpen] = useState<Open>(null), [side, setSide] = useState<"project" | "logbook">("project"), [keeping, setKeeping] = useState<Keeping>("saved"), [hand, setHand] = useState<Blob | null>(null);
  const { press, busy, error: bad } = usePress();
  const toLane = (l: string) => go(l === "main" ? `/p/${id}` : `/p/${id}/${l}`);
  useEffect(() => { if (o) document.title = o.info.name; }, [o?.info.name]);
  if (error && !o) return <div className="lost"><Trouble error={error} /><Button onClick={() => go("/")}>{t("back")}</Button></div>;
  if (!o) return null;
  const readOnly = o.look === true, trying = lane !== "main";
  const shown = o.lanes.filter((l) => l.id === "main" || l.is === "open" || l.id === lane), old = o.lanes.filter((l) => l.id !== "main" && l.is !== "open");

  const drop = (files: File[]) => void (async () => {
    for (const f of files) {
      if (/\.g4k$/i.test(f.name) && hello.place === "here") { await takeFiles([f], () => {}, t); continue; }
      const r = await call<{ is: string; moment: Record<string, number>; name: string }>("PUT", `p/${id}/drop?lane=${lane}&name=${encodeURIComponent(f.name)}`, f);
      changed(`p/${id}`);
      if (r.is === "old") tell(t("oldCopy"), { label: t("oldGo"), go: () => void act(id, { do: "back", lane, moment: r.moment }) });
      else tell(t(r.is === "same" ? "oldCopy" : "tookIn"));
    }
  })().catch((e) => tell(oops(e), undefined, true));

  return (
    <DropZone say={readOnly ? "" : t("putFile")} onFiles={(f) => { if (!readOnly) drop(f); }}>
      <div className={`desk ${o.info.color} side-${side}`}>
        <header className="top">
          <Button look="quiet" icon="back" aria-label={t("back")} title={t("back")} onClick={() => go("/")} />
          <h1><button type="button" disabled={readOnly} title={readOnly ? undefined : t("renameProject")} onClick={() => setOpen("cover")}>{o.info.name}</button></h1>
          <span className="space" />
          {o.info.from && <span className="from">{t("remixOf", { name: o.info.from.name, who: o.info.from.who })}</span>}
          {(hello.place === "hub" || hello.hub) && <Button className="slim" icon="show" aria-label={t("share")} onClick={() => setOpen("hub")}>{t("share")}</Button>}
          <Button className="slim" icon="file" aria-label={t("take")} onClick={() => setOpen("take")}>{t("take")}</Button>
          {hello.place === "here" && <button type="button" className="me" onClick={() => setOpen("who")}><Face who={hello.who} /><span>{hello.who}</span></button>}
        </header>
        <nav className="tabs" aria-label={t("oldTries")}>
          {shown.map((l) => <button type="button" key={l.id} className={l.id === "main" ? "main" : "try"} aria-current={l.id === lane ? "page" : undefined} onClick={() => toLane(l.id)}>{l.id === "main" ? t("project") : l.name}</button>)}
          {!readOnly && <button type="button" className="new" onClick={() => setOpen("try")}>{t("tryIdea")}</button>}
          {old.length > 0 && <button type="button" className="drawer" onClick={() => setOpen("drawer")}>{t("oldTries")} ({old.length})</button>}
        </nav>
        <div className="book">
          <section className="page project" aria-label={t("project")}>
            {trying && <Trying lane={o.lane} readOnly={readOnly} onKeep={() => setOpen("keep")} onAside={() => setOpen("aside")} onLook={() => setOpen("different")} onReopen={() => press(() => act(id, { do: "reopen", lane }))} />}
            {readOnly && <LookOnly id={id} />}
            <FoundNote project={id} />
            {(o.choices > 0 || o.small > 0) && !readOnly && (
              <p className={o.choices ? "notice choice-note" : "notice small-note"}><span>{o.choices ? <><b>{o.choices === 1 ? t("choices1") : t("choicesN", { n: o.choices })}.</b> {t("choicesWhy")}</> : t("smallNote")}</span><Button onClick={() => setOpen("choices")}>{t("choicesLook")}</Button></p>
            )}
            {!readOnly && <div className="acts">
              <Button icon="undo" disabled={!o.canUndo || busy || keeping === "saving"} onClick={() => press(() => act(id, { do: "undo", lane }))}>{t("undo")}</Button>
              <Button icon="redo" disabled={!o.canRedo || busy || keeping === "saving"} onClick={() => press(() => act(id, { do: "redo", lane }))}>{t("redo")}</Button>
              <span className="space" />
              <span className={`kept ${keeping}`} role="status">{t(keeping === "away" ? "keptHere" : keeping === "saving" ? "saving" : "saved")}</span>
            </div>}
            <Trouble error={bad} />
            <Stage key={lane} overview={o} readOnly={readOnly} onState={setKeeping} onPhoto={readOnly ? undefined : (b) => { setHand(b); setSide("logbook"); }} onFiles={drop} />
          </section>
          <Logbook overview={o} readOnly={readOnly} hand={hand} taken={() => setHand(null)} onLane={toLane} />
        </div>
        <nav className="sides"><button type="button" aria-pressed={side === "project"} onClick={() => setSide("project")}>{t("project")}</button><button type="button" aria-pressed={side === "logbook"} onClick={() => setSide("logbook")}>{t("logbook")}</button></nav>
      </div>
      {open === "try" && <Try id={id} lane="main" onClose={() => setOpen(null)} onMade={toLane} />}
      {(open === "keep" || open === "aside") && <Decide id={id} lane={o.lane} keep={open === "keep"} onClose={() => setOpen(null)} onDone={toLane} />}
      {open === "drawer" && <Dialog title={t("oldTries")} onClose={() => setOpen(null)}><ul className="old">{old.map((l) => <li key={l.id}><button type="button" onClick={() => { toLane(l.id); setOpen(null); }}><b>{l.name}</b><span>{t(l.is === "kept" ? "keptOne" : "asideOne")}, {l.who}</span></button></li>)}</ul></Dialog>}
      {open === "choices" && <Choices overview={o} onClose={() => setOpen(null)} />}
      {open === "take" && <Take overview={o} onClose={() => setOpen(null)} />}
      {open === "cover" && <CoverDialog overview={o} onClose={() => setOpen(null)} />}
      {open === "hub" && <HubPanel overview={o} onClose={() => setOpen(null)} />}
      {open === "different" && <Different overview={o} onClose={() => setOpen(null)} />}
      {open === "who" && <People onClose={() => setOpen(null)} />}
    </DropZone>
  );
}

/** Everything the try-out would change, before anybody decides. */
function Different({ overview: o, onClose }: { overview: Overview; onClose: () => void }) {
  const { t } = useT(), { data: parts, error } = useData<Part[]>(`p/${o.info.id}/compare?lane=${o.lane.id}&from=project`);
  return <Dialog wide title={t("offerLook")} onClose={onClose}><Trouble error={error} />{parts ? <Parts project={o.info.id} parts={parts} /> : !error && <p className="quiet">{t("loading")}</p>}</Dialog>;
}

function Trying({ lane, readOnly, onKeep, onAside, onReopen, onLook }: { lane: LaneInfo; readOnly: boolean; onKeep: () => void; onAside: () => void; onReopen: () => void; onLook: () => void }) {
  const { t } = useT(), offered = /^r/.test(lane.id);
  return (
    <div className="trying">
      <p>{lane.is === "open" ? offered ? <><b>{t("offers", { who: lane.who })}.</b> {t("offerOn")}</> : t("tryOn") : t(lane.is === "kept" ? "keptNow" : "asideNow", { name: lane.name })}</p>
      {lane.is === "open" && lane.extra > 0 && <Button onClick={onLook}>{t("offerLook")}</Button>}
      {!readOnly && (lane.is === "open" ? <><Button look="main" disabled={!lane.extra} onClick={onKeep}>{t(offered ? "offerYes" : "keepIt")}</Button><Button onClick={onAside}>{t(offered ? "offerNo" : "putAway")}</Button></> : <Button onClick={onReopen}>{t("pickUp")}</Button>)}
    </div>
  );
}

function Try({ id, lane, onClose, onMade }: { id: string; lane: string; onClose: () => void; onMade: (l: string) => void }) {
  const { t } = useT(), [name, setName] = useState(""), { press, busy, error } = usePress();
  return (
    <Dialog title={t("tryIdea")} onClose={onClose} foot={<><small>{t("devBranch")}</small><span className="space" /><Button look="main" type="submit" form="try" disabled={busy || !name.trim()}>{t("tryStart")}</Button></>}>
      <form id="try" onSubmit={(e) => { e.preventDefault(); if (name.trim()) press(async () => { const r = await act(id, { do: "try", lane, name }); onClose(); onMade(r.lane!); }); }}>
        <Field label={t("tryName")} placeholder={t("tryNameHint")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
        <p>{t("tryWhy")} {t("tryNews")}</p>
        <Trouble error={error} />
      </form>
    </Dialog>
  );
}

function Decide({ id, lane, keep, onClose, onDone }: { id: string; lane: LaneInfo; keep: boolean; onClose: () => void; onDone: (l: string) => void }) {
  const { t } = useT(), [why, setWhy] = useState(""), [like, setLike] = useState(false), { press, busy, error } = usePress();
  const without = keep ? lane.without ?? 0 : 0;
  const go = () => press(async () => {
    const r = await act(id, { do: keep ? "keep" : "aside", lane: lane.id, why, ...(like && without ? { like } : {}) });
    tell(t(keep ? "keptNow" : "asideNow", { name: lane.name }));
    onClose();
    onDone(r.lane ?? "main");
  });
  return (
    <Dialog title={keep ? t("keepIt") : t("putAway")} onClose={onClose} foot={<>{keep && <small>{t("devMerge")}</small>}<span className="space" /><Button look="main" type="submit" form="decide" disabled={busy}>{keep ? t("keepIt") : t("putAwayGo")}</Button></>}>
      <form id="decide" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <label className="field"><b>{t(keep ? "keepWhy" : "putAwayWhy")}</b><textarea rows={2} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(); } }} /></label>
        {without > 0 && <><p>{t("sinceStay")}</p><label className="tick"><input type="checkbox" checked={like} onChange={(e) => setLike(e.target.checked)} /><span>{without === 1 ? t("likeIdea1") : t("likeIdeaN", { n: without })}</span></label></>}
        <Trouble error={error} />
      </form>
    </Dialog>
  );
}

function Take({ overview: o, onClose }: { overview: Overview; onClose: () => void }) {
  const { t } = useT(), get = (as: string, end: string) => { download(`/api/p/${o.info.id}/export?lane=${o.lane.id}&as=${as}`); tell(t("inDownloads", { file: `${o.info.name}${end}` })); onClose(); };
  return (
    <Dialog title={t("take")} onClose={onClose}>
      <ul className="old">
        <li><button type="button" onClick={() => get("pile", ".g4k")}><b>{t("packFriend")}</b><span>{t("packFriendWhy")}</span></button></li>
        <li><button type="button" onClick={() => get("zip", ".zip")}><b>{t("packZip")}</b></button></li>
        <li><button type="button" onClick={() => get("git", " (git).zip")}><b>{t("packGit")}</b><span>{t("packGitWhy")}</span></button></li>
      </ul>
    </Dialog>
  );
}

function CoverDialog({ overview: o, onClose }: { overview: Overview; onClose: () => void }) {
  const { t } = useT(), hello = useHello(), [, go] = useLocation(), [name, setName] = useState(o.info.name), [color, setColor] = useState(o.info.color), { press, busy, error } = usePress();
  return (
    <Dialog title={t("renameProject")} onClose={onClose} foot={<>{hello.place === "here" && <Button disabled={busy} onClick={() => press(async () => { await post("shelf", { id: o.info.id, away: true }); changed("cards"); tell(t("bookAwayNow", { name: o.info.name })); onClose(); go("/"); })}>{t("bookAway")}</Button>}<span className="space" /><Button look="main" type="submit" form="cover" disabled={busy || !name.trim()}>{t("ok")}</Button></>}>
      <form id="cover" onSubmit={(e) => { e.preventDefault(); press(async () => { await act(o.info.id, { do: "info", info: { name, color } }); onClose(); }); }}>
        <Field label={t("nameIt")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <CoverPick value={color} onChange={setColor} />
        <Trouble error={error} />
      </form>
    </Dialog>
  );
}

export const openFolder = (id: string, lane: string): Promise<unknown> => post(`p/${id}/folder?lane=${lane}`);
