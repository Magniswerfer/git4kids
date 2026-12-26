// The shelf of exercise books, and the first time somebody opens it.
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import type { Card, Found, Hello } from "@git4kids/desk/types";
import { upper } from "@git4kids/desk/words";
import { act, bytesOf, call, changed, post, toBase64, useData, useNews, usePress } from "./api.ts";
import { useHello } from "./hello.ts";
import { HubShelf } from "./hub.tsx";
import { People, Settings } from "./settings.tsx";
import { Button, Dialog, DropZone, Face, Field, Icon, Trouble, pickFile, tell } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";
import type { Word } from "./words.ts";

export const COLORS = ["red", "blue", "green", "yellow", "violet", "orange", "teal", "pink"];

/** Accents and spaces are fine in a first name. Two names are written "Ada & Bo". */
export function FirstTime({ hello }: { hello: Hello }) {
  const { t, lang } = useT(), [who, setWho] = useState(""), { press, busy, error } = usePress();
  const go = (e: React.FormEvent) => { e.preventDefault(); if (who.trim()) press(async () => { await post("hello", { who, lang }); changed("hello"); }); };
  return (
    <main className="first">
      <form className="cover blue big" onSubmit={go}>
        <div className="label">
          <h1>{t("helloTitle")}</h1>
          <Field label={t("helloName")} value={who} onChange={(e) => setWho(e.target.value)} maxLength={30} autoFocus autoComplete="given-name" hint={t("helloWhy")} />
          <Trouble error={error} />
          <Button look="main" type="submit" disabled={busy || !who.trim()}>{t("helloGo")}</Button>
          <LangPick value={hello.lang} />
        </div>
      </form>
    </main>
  );
}

export function LangPick({ value }: { value: string }) {
  const set = (lang: string) => void post("hello", { lang }).then(() => { changed("hello"); changed("p/"); });
  return <div className="pick" role="group">{(["da", "en"] as const).map((l) => <button type="button" key={l} aria-pressed={value === l} onClick={() => set(l)}>{l === "da" ? "Dansk" : "English"}</button>)}</div>;
}

export function Cover({ card, onClick, by }: { card: Card; onClick: () => void; by?: string }) {
  const { t, lang } = useT();
  return (
    <button type="button" className={`cover ${card.color}`} onClick={onClick}>
      <span className="label">
        <b>{card.name}</b>
        <span>{by ?? (card.people.join(", ") || t("never"))}</span>
        <span>{card.last ? upper(sayWhen(lang, card.last)) : t("never")}</span>
      </span>
      {card.choices > 0 && <span className="flagged">{card.choices === 1 ? t("choices1") : t("choicesN", { n: card.choices })}</span>}
    </button>
  );
}

export async function takeFiles(files: File[], go: (at: string) => void, t: ReturnType<typeof useT>["t"]): Promise<void> {
  for (const f of files) {
    const r = await call<{ id: string; is?: string; moment?: unknown; lane?: string }>("POST", `take?name=${encodeURIComponent(f.name)}`, f);
    changed("cards");
    changed(`p/${r.id}`);
    tell(r.is === "old" || r.is === "same" ? t("oldCopy") : t("tookIn"));
    if (files.length === 1) go(`/p/${r.id}`);
  }
}

/** What the program finds in Downloads is told wherever somebody happens to be. */
export function Heard() {
  const { t } = useT();
  useNews((n) => { if (n.what === "downloads") tell(t("gotDownload", { name: n.text ?? "" })); if (n.what === "found") changed("found");
    if (n.what === "in") tell(t("wentIn", { name: n.text ?? "" }));
    if (n.what === "awake") tell(t("awake", { name: n.text ?? "" }));
    // A program saved a file without what was new in it. Most likely somebody deleted it, but it is easy to get back.
    if (n.what === "less" && n.change) tell(t("savedWithout", { file: n.text ?? "" }), { label: t("getBack"), go: () => void act(n.project, { do: "bring-back", lane: n.lane ?? "main", change: n.change! }) });
  });
  return null;
}

/** A file in Downloads that could be this project, or a friend's that began the same way. It can wait. */
export function FoundNote({ project }: { project?: string }) {
  const { t } = useT(), hello = useHello(), [, go] = useLocation(), { press, busy, error } = usePress();
  const { data } = useData<Found[]>(hello.place === "here" && hello.downloads ? "found" : null);
  const say = (f: Found, what: "here" | "own" | "leave") => press(async () => {
    const r = await post<{ id: string | null }>("found", { id: f.id, what });
    for (const at of ["found", "cards", `p/${f.project}`]) changed(at);
    if (what !== "leave") tell(t("tookIn"));
    if (what === "own" && r.id) go(`/p/${r.id}`);
  });
  return <>{data?.filter((f) => !project || f.project === project).map((f) => (
    <div key={f.id} className="notice"><span>{t("foundOne", { file: f.file, name: f.name })}</span>
      <Button disabled={busy} onClick={() => say(f, "here")}>{t("foundHere", { name: f.name })}</Button><Button disabled={busy} onClick={() => say(f, "own")}>{t("foundOwn")}</Button><Button look="quiet" disabled={busy} onClick={() => say(f, "leave")}>{t("foundLeave")}</Button></div>
  ))}<Trouble error={error} /></>;
}

export function Shelf() {
  const { t, oops, lang } = useT(), hello = useHello(), [, go] = useLocation();
  const { data: all, error } = useData<Card[]>("cards");
  const [open, setOpen] = useState<"new" | "settings" | "who" | "away" | null>(null);
  const cards = all?.filter((c) => !c.away), away = all?.filter((c) => c.away) ?? [];
  useEffect(() => { document.title = "git4kids"; }, []);
  const take = (files: File[]) => void takeFiles(files, go, t).catch((e) => tell(oops(e), undefined, true));
  return (
    <DropZone say={t("dropHere")} onFiles={take}>
      <header className="top">
        <h1>{t("shelf")}</h1>
        <span className="space" />
        {hello.place === "here" && <button type="button" className="me" onClick={() => setOpen("who")}><Face who={hello.who} /><span>{hello.who}</span></button>}
        {hello.place === "hub" && <span className="me"><Face who={hello.who} /><span>{hello.who}</span></span>}
        <Button look="quiet" icon="gear" aria-label={t("settings")} title={t("settings")} onClick={() => setOpen("settings")} />
      </header>
      <main className="shelf">
        <Trouble error={error} />
        {hello.warnings?.includes("second") && <p className="notice">{t("secondBad")}</p>}
        <FoundNote />
        <div className="boards">
          {cards?.map((c) => <Cover key={c.id} card={c} onClick={() => go(`/p/${c.id}`)} />)}
          {cards && <button type="button" className="cover blank" onClick={() => setOpen("new")}><Icon name="plus" size={34} /><b>{t("newProject")}</b></button>}
        </div>
        {cards && <p className="under-shelf">{cards.length ? t("dropHere") : t("emptyShelf")} <Button icon="folder" onClick={() => pickFile("", take, { multiple: true })}>{t("pickFile")}</Button>{away.length > 0 && <Button onClick={() => setOpen("away")}>{t("drawer")} ({away.length})</Button>}</p>}
        <HubShelf />
      </main>
      {open === "new" && <NewProject onClose={() => setOpen(null)} onMade={(id) => go(`/p/${id}`)} count={cards?.length ?? 0} />}
      {open === "away" && <Dialog title={t("drawer")} onClose={() => setOpen(null)}><p>{t("bookBack")}</p><ul className="old">{away.map((c) => <li key={c.id}><button type="button" onClick={() => void post("shelf", { id: c.id, away: false }).then(() => { changed("cards"); go(`/p/${c.id}`); }, (e: Error) => tell(oops(e), undefined, true))}><b>{c.name}</b><span>{[c.people.join(", "), sayWhen(lang, c.last)].filter(Boolean).join(", ")}</span></button></li>)}</ul></Dialog>}
      {open === "settings" && <Settings onClose={() => setOpen(null)} />}
      {open === "who" && <People onClose={() => setOpen(null)} />}
    </DropZone>
  );
}

const KINDS: [string, Word, Word][] = [["scratch", "kScratch", "kScratchWhy"], ["blocks", "kBlocks", "kBlocksWhy"], ["web", "kWeb", "kWebWhy"], ["code", "kCode", "kCodeWhy"]];

function NewProject({ onClose, onMade, count }: { onClose: () => void; onMade: (id: string) => void; count: number }) {
  const { t } = useT(), { press, busy, error } = usePress();
  const [kind, setKind] = useState("scratch"), [name, setName] = useState(""), [color, setColor] = useState(COLORS[count % COLORS.length]);
  const make = () => press(async () => { const { id } = await post<{ id: string }>("projects", { name, kind, color }); changed("cards"); onMade(id); });
  return (
    <Dialog title={t("whatKind")} onClose={onClose} foot={<Button look="main" type="submit" form="new" disabled={busy || !name.trim()}>{t("makeIt")}</Button>}>
      <form id="new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) make(); }}>
        <div className="kinds" role="radiogroup" aria-label={t("whatKind")}>
          {KINDS.map(([k, w, why]) => <label key={k} className={kind === k ? "on" : ""}><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} /><b>{t(w)}</b><span>{t(why)}</span></label>)}
        </div>
        <Field label={t("nameIt")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
        <CoverPick value={color} onChange={setColor} />
        <Trouble error={error} />
      </form>
    </Dialog>
  );
}

export function CoverPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { t } = useT();
  return <fieldset className="covers"><legend>{t("cover")}</legend>{COLORS.map((c) => <label key={c} className={`swatch ${c}`}><input type="radio" name="cover" aria-label={c} checked={value === c} onChange={() => onChange(c)} /><i /></label>)}</fieldset>;
}

export const asData = async (f: Blob): Promise<string> => toBase64(await bytesOf(f));
