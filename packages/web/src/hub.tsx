// Everything that has to do with a hub: coming in, the class, sharing, feedback and offers.
// Without a hub, none of this is ever on the screen.
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import type { Card, Club, ClubAct, Hello, Overview, Room, RoomAct } from "@git4kids/desk/types";
import { changed, post, useData, usePress } from "./api.ts";
import { useHello } from "./hello.ts";
import { Cover, LangPick } from "./shelf.tsx";
import { Button, Dialog, Face, Field, Icon, Trouble, tell } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";

const LAST = "g4k-class";
const club = async (id: string, a: ClubAct): Promise<unknown> => { const r = await post(`p/${id}/club`, a); changed(`p/${id}`); changed("cards"); changed("room/"); return r; };

// ---------------------------------------------------------------- coming in

type Door = "in" | "new" | "teacher" | "teacher-new";

export function HubDoor({ hello }: { hello: Hello }) {
  const { t, lang } = useT(), { press, busy, error, clear } = usePress();
  const [door, setDoor] = useState<Door>("in");
  const [a, setA] = useState(() => ({ code: new URLSearchParams(location.search).get("code") ?? localStorage.getItem(LAST) ?? "", name: "", word: "", mail: "", room: "", invite: "" }));
  const field = (k: keyof typeof a) => ({ value: a[k], required: true, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setA({ ...a, [k]: e.target.value }) });
  const to = (d: Door) => { clear(); setDoor(d); setA({ ...a, word: "" }); };
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    press(async () => {
      if (door === "in") await post("in", { code: a.code, name: a.name, word: a.word });
      else if (door === "teacher") await post("in", { mail: a.mail, word: a.word });
      else if (door === "new") await post("new", { code: a.code, name: a.name, word: a.word, lang });
      else await post("new", { mail: a.mail, name: a.name, word: a.word, room: a.room, invite: a.invite, lang });
      if (door === "in" || door === "new") localStorage.setItem(LAST, a.code.trim().toUpperCase());
      changed("hello");
    });
  };
  const pupil = door === "in" || door === "new";
  return (
    <main className="first">
      <form className={`cover big ${pupil ? "blue" : "green"}`} onSubmit={go}>
        <div className="label">
          <h1>{t(door === "in" ? "signInTitle" : door === "new" ? "newTitle" : door === "teacher" ? "teacherTitle" : "teacherNewTitle")}</h1>
          {pupil && <Field label={t("classCode")} {...field("code")} className="code-field" maxLength={12} autoCapitalize="characters" spellCheck={false} />}
          {!pupil && <Field label={t("teacherMail")} {...field("mail")} type="email" autoComplete="username" />}
          {door === "teacher-new" && <Field label={t("yourName")} {...field("name")} maxLength={30} />}
          {door === "teacher-new" && <Field label={t("className")} {...field("room")} placeholder="5.b" maxLength={30} />}
          {pupil && <Field label={t("helloName")} {...field("name")} maxLength={30} hint={door === "new" ? t("pickName") : undefined} />}
          {door === "in" && <Field label={t("hubWord")} {...field("word")} type="password" autoComplete="current-password" />}
          {door === "new" && <Field label={t("pickWord")} {...field("word")} minLength={6} hint={t("wordHint")} autoComplete="new-password" />}
          {door === "teacher" && <Field label={t("password")} {...field("word")} type="password" autoComplete="current-password" />}
          {door === "teacher-new" && <Field label={t("teacherWord")} {...field("word")} type="password" minLength={10} autoComplete="new-password" />}
          {door === "teacher-new" && hello.invite && <Field label={t("invite")} {...field("invite")} />}
          <Trouble error={error} />
          <Button look="main" type="submit" disabled={busy}>{t(door === "teacher-new" ? "startClass" : "signIn")}</Button>
          {pupil && <small>{t("doorKeeps")}</small>}
          <div className="other-doors">
            {door === "in" && <Button onClick={() => to("new")}>{t("newHere")}</Button>}
            {door === "new" && <Button onClick={() => to("in")}>{t("haveOne")}</Button>}
            {door === "teacher" && <Button onClick={() => to("teacher-new")}>{t("teacherNew")}</Button>}
            {door === "teacher-new" && <Button onClick={() => to("teacher")}>{t("haveOne")}</Button>}
            <Button look="quiet" onClick={() => to(pupil ? "teacher" : "in")}>{t(pupil ? "teacherIn" : "pupilIn")}</Button>
          </div>
          <LangHere />
        </div>
      </form>
    </main>
  );
}
/** Nobody has come in yet, so there is nobody to remember the language for. It is asked for in the address. */
function LangHere() {
  const { lang } = useT();
  return <div className="pick" role="group">{(["da", "en"] as const).map((l) => <button type="button" key={l} aria-pressed={lang === l} onClick={() => { const u = new URL(location.href); u.searchParams.set("lang", l); location.href = u.href; }}>{l === "da" ? "Dansk" : "English"}</button>)}</div>;
}

// ---------------------------------------------------------------- the shelf

/** Below your own books: the class's, or what is waiting on the hub. */
export function HubShelf() {
  const hello = useHello();
  if (hello.place === "hub") return <>{hello.rooms?.map((r) => <ClassWall key={r.id} id={r.id} />)}{hello.role === "teacher" && <NewClass />}</>;
  return hello.hub ? <><JoinAgain /><OnTheHub /></> : null;
}

function ClassWall({ id }: { id: string }) {
  const { t } = useT(), hello = useHello(), { data: room } = useData<Room>(`room/${id}`), [, go] = useLocation();
  if (!room) return null;
  const n = room.reports?.length ?? 0;
  return (
    <section className="wall">
      <header><h2>{room.name}</h2>{hello.role === "teacher" && <Button look="main" onClick={() => go(`/class/${id}`)}>{t("toClass")}</Button>}{n > 0 && <span className="flag-note">{t("waiting")}: {n}</span>}</header>
      <Wall cards={room.shown} />
    </section>
  );
}
function Wall({ cards }: { cards: Card[] }) {
  const { t } = useT(), [, go] = useLocation();
  return cards.length ? <div className="boards">{cards.map((c) => <Cover key={c.id} card={c} onClick={() => go(`/p/${c.id}`)} />)}</div> : <p className="quiet none">{t("noShow")}</p>;
}
function NewClass() {
  const { t } = useT(), [open, setOpen] = useState(false), [name, setName] = useState(""), { press, busy, error } = usePress(), [, go] = useLocation();
  return (
    <p className="under-shelf"><Button icon="plus" onClick={() => setOpen(true)}>{t("newClass")}</Button>
      {open && <Dialog title={t("newClass")} onClose={() => setOpen(false)} foot={<Button look="main" type="submit" form="class" disabled={busy || !name.trim()}>{t("startClass")}</Button>}>
        <form id="class" onSubmit={(e) => { e.preventDefault(); press(async () => { const r = await post<{ id: string }>("rooms", { name }); changed("hello"); go(`/class/${r.id}`); }); }}><Field label={t("className")} value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoFocus /><Trouble error={error} /></form>
      </Dialog>}
    </p>
  );
}

const troubleOf = (hello: Hello): string | undefined => hello.warnings?.find((w) => w.startsWith("hub:"))?.slice(4);

/** The teacher has made a new secret word. Until it is written here, nothing goes to the hub or comes from it. */
function JoinAgain() {
  const { t } = useT(), hello = useHello(), [word, setWord] = useState(""), [code, setCode] = useState(""), { press, busy, error } = usePress();
  if (!hello.hub || troubleOf(hello) !== "key") return null;
  return (
    <form className="notice again" onSubmit={(e) => { e.preventDefault(); press(async () => { await post("hub", { do: "again", word, ...(hello.hub?.code ? {} : { code }) }); setWord(""); changed("hello"); changed("hub"); changed("p/"); tell(t("hubBack")); }); }}>
      <p>{t("hubKey", { name: hello.hub.name })}</p>
      {!hello.hub.code && <Field label={t("classCode")} value={code} onChange={(e) => setCode(e.target.value)} required />}
      <Field label={t("hubWord")} type="password" value={word} onChange={(e) => setWord(e.target.value)} required />
      <Button look="main" type="submit" disabled={busy || !word.trim()}>{t("hubAgain")}</Button>
      <Trouble error={error} />
    </form>
  );
}

function OnTheHub() {
  const { t } = useT(), { data } = useData<{ here: string[]; there: Card[] }>("hub"), { press, busy, error } = usePress(), [, go] = useLocation();
  const { data: cards } = useData<Card[]>("cards");
  const more = (data?.there ?? []).filter((c) => !cards?.some((x) => x.id === c.id));
  if (!more.length) return null;
  return (
    <section className="wall">
      <header><h2>{t("hubThere")}</h2></header>
      <Trouble error={error} />
      <ul className="old">{more.map((c) => <li key={c.id}><button type="button" disabled={busy} onClick={() => press(async () => { await post("hub", { do: "fetch", id: c.id }); changed("cards"); changed("hub"); go(`/p/${c.id}`); })}><b>{c.name}</b><span>{t("hubFetch")}</span></button></li>)}</ul>
    </section>
  );
}

// ---------------------------------------------------------------- the class, for its teacher

export function ClassPage({ id }: { id: string }) {
  const { t, lang } = useT(), { data: r, error } = useData<Room>(`room/${id}`), [, go] = useLocation(), { press, busy, error: bad } = usePress();
  const [word, setWord] = useState<{ who: string; word: string } | null>(null), [out, setOut] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => { if (r) document.title = r.name; }, [r?.name]);
  const act = async (a: RoomAct) => { const x = await post<{ word?: string }>(`room/${id}`, a); changed("room/"); return x; };
  if (!r) return error ? <div className="lost"><Trouble error={error} /><Button onClick={() => go("/")}>{t("back")}</Button></div> : null;
  return (
    <>
      <header className="top"><Button look="quiet" icon="back" aria-label={t("back")} title={t("back")} onClick={() => go("/")} /><h1>{r.name}</h1></header>
      <main className="shelf class">
        <Trouble error={bad} />
        {r.reports?.map((x) => (
          <div key={x.id} className="notice report"><span><b>{t("told", { who: x.who })}.</b> {x.why}{x.text && <q>{x.text}</q>}</span><Button onClick={() => go(`/p/${x.project}`)}>{x.name}</Button><Button disabled={busy} onClick={() => press(() => act({ do: "handled", report: x.id }))}>{t("handled")}</Button></div>
        ))}
        {r.code && <section className="class-code">
          <div><h2>{t("classCodeIs")}</h2><p className="big-code">{r.code}</p></div>
          <div><p>{t("classCodeWhy")}</p><label className="tick"><input type="checkbox" checked={!!r.open} disabled={busy} onChange={(e) => { const open = e.target.checked; press(() => act({ do: "door", open })); }} /><span>{t("doorOpen")}</span></label></div>
        </section>}
        {r.pupils && <section>
          <h2>{t("logbooks")}</h2>
          {r.pupils.length ? <ul className="pupils">{r.pupils.map((p) => (
            <li key={p.id}>
              <span className="who"><Face who={p.name} size={34} /><span><b>{p.name}</b><small>{p.wrote ? `${t("lastWrote")} ${sayWhen(lang, p.wrote)}` : t("noWrite")}</small></span></span>
              <span className="books">{p.projects.length ? p.projects.map((c) => <button key={c.id} type="button" className={`spine ${c.color}`} onClick={() => go(`/p/${c.id}`)}>{c.name}</button>) : <small>{t("noProjects")}</small>}</span>
              <span className="tools"><Button look="quiet" disabled={busy} onClick={() => press(async () => { const x = await act({ do: "word", person: p.id }); setWord({ who: p.name, word: x.word! }); })}>{t("newWord")}</Button><Button look="quiet" icon="close" aria-label={`${t("removePupil")}: ${p.name}`} title={t("removePupil")} onClick={() => setOut(p)} /></span>
            </li>
          ))}</ul> : <p className="quiet">{t("noPupils")}</p>}
        </section>}
        <section className="wall"><header><h2>{t("classWall")}</h2></header><Wall cards={r.shown} /></section>
      </main>
      {word && <Dialog title={t("newWordIs", { who: word.who })} onClose={() => setWord(null)} foot={<Button look="main" onClick={() => setWord(null)}>{t("ok")}</Button>}><p className="big-code lower">{word.word}</p><p>{t("newWordWhy")}</p></Dialog>}
      {out && <Dialog title={t("removePupil")} onClose={() => setOut(null)} foot={<><Button onClick={() => setOut(null)}>{t("cancel")}</Button><Button look="main" disabled={busy} onClick={() => press(async () => { await act({ do: "remove", person: out.id }); setOut(null); })}>{t("removePupil")}</Button></>}><p>{t("removeWhy", { who: out.name })}</p></Dialog>}
    </>
  );
}

// ---------------------------------------------------------------- one project

/** Somebody else's project: look, play, write feedback, or make your own version. */
export function LookOnly({ id }: { id: string }) {
  const { t } = useT(), hello = useHello(), { data: c } = useData<Club>(hello.place === "hub" ? `p/${id}/club` : null), { press, busy, error } = usePress(), [, go] = useLocation();
  const remix = () => press(async () => { const r = await club(id, { do: "remix" }) as { id: string }; go(`/p/${r.id}`); });
  return (
    <>
      <div className="notice"><span>{t(hello.role === "teacher" ? "lookTeacher" : "lookOnly")}</span>{c && !c.teacher && <Button look="main" title={t("remixWhy")} disabled={busy} onClick={remix}>{t("remix")}</Button>}</div>
      <Trouble error={error} />
    </>
  );
}

export function SayIt({ project }: { project: string }) {
  const { t } = useT(), hello = useHello(), teacher = hello.role === "teacher", [text, setText] = useState(""), [report, setReport] = useState(false), { press, busy, error } = usePress();
  const go = (e: React.FormEvent) => { e.preventDefault(); if (text.trim()) press(async () => { await club(project, { do: "say", text }); setText(""); }); };
  return (
    <form className="composer say" onSubmit={go}>
      <label className="field"><b>{t(teacher ? "giveTip" : "feedback")}</b><textarea rows={2} value={text} maxLength={2000} placeholder={teacher ? "" : t("sayNice")} onChange={(e) => setText(e.target.value)} /></label>
      <Trouble error={error} />
      <div className="row">{!teacher && <Button look="quiet" onClick={() => setReport(true)}>{t("report")}</Button>}<span className="space" /><Button look="main" type="submit" disabled={busy || !text.trim()}>{t("send")}</Button></div>
      {report && <Report project={project} onClose={() => setReport(false)} />}
    </form>
  );
}
function Report({ project, onClose }: { project: string; onClose: () => void }) {
  const { t } = useT(), [why, setWhy] = useState(""), { press, busy, error } = usePress();
  return (
    <Dialog title={t("report")} onClose={onClose} foot={<Button look="main" disabled={busy || !why.trim()} onClick={() => press(async () => { await club(project, { do: "report", why }); tell(t("reported")); onClose(); })}>{t("send")}</Button>}>
      <label className="field"><b>{t("whyTell")}</b><textarea rows={3} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} /></label><Trouble error={error} />
    </Dialog>
  );
}

/** Who is in on it, who may see it, and offering changes back. */
export function HubPanel({ overview: o, onClose }: { overview: Overview; onClose: () => void }) {
  const { t } = useT(), hello = useHello(), id = o.info.id, here = hello.place === "here", [, go] = useLocation();
  const { data: c, error } = useData<Club | null>(`p/${id}/club`), { press, busy, error: bad } = usePress();
  const [add, setAdd] = useState(false), [name, setName] = useState(""), [report, setReport] = useState(false);
  const run = (a: ClubAct, then?: () => void) => press(async () => { await club(id, a); then?.(); });
  return (
    <Dialog title={t("share")} onClose={onClose}>
      {troubleOf(hello) === "key" ? <JoinAgain /> : <Trouble error={bad ?? error} />}
      {here && c === null && <section><p>{t("onlyUs")}</p><Button look="main" disabled={busy} onClick={() => press(async () => { await post(`p/${id}/share`, {}); changed(`p/${id}`); changed("hub"); })}>{t("hubShare")}</Button></section>}
      {c && <>
        {c.from && c.member && <section>
          <h3>{t("remixOf", { name: c.from.name, who: c.from.who })}</h3>
          {c.from.waiting > 0 ? <><p>{t("askJoinWhy", { who: c.from.who })}</p><div className="row"><Button look="main" disabled={busy} onClick={() => run({ do: "offer" }, () => tell(t("offered", { who: c.from!.who })))}>{t("askJoin")}</Button><small>{t("devPull")}</small></div></> : <p>{t("offerNone", { who: c.from.who })}</p>}
          {!here && <Button onClick={() => { onClose(); go(`/p/${c.from!.id}`); }}>{t("firstOne")}</Button>}
        </section>}
        <section>
          <h3>{t("members")}</h3>
          <div className="people">{c.members.map((m) => <span key={m.id} className="person"><Face who={m.name} size={32} />{m.name}</span>)}</div>
          {c.member && c.others.length > 0 && (add ? <div className="people">{c.others.map((m) => <button key={m.id} type="button" className="person" disabled={busy} onClick={() => run({ do: "add", person: m.id })}><Icon name="plus" size={18} />{m.name}</button>)}</div> : <Button icon="plus" onClick={() => setAdd(true)}>{t("addMember")}</Button>)}
        </section>
        <section>
          <h3>{t("whoSees")}</h3>
          <p>{t(c.shown ? "classSees" : "onlyUs")}</p>
          {c.shown ? (c.member || c.teacher) && <Button disabled={busy} onClick={() => run({ do: "hide" })}>{t("hideClass")}</Button> : c.member && <Button look="main" disabled={busy} onClick={() => run({ do: "show" })}>{t("showClass")}</Button>}
        </section>
        <section>
          {c.member && c.members.length > 1 && !here && <Button look="quiet" disabled={busy} onClick={() => run({ do: "leave" }, () => go("/"))}>{t("leaveIt")}</Button>}
          {!c.teacher && <Button look="quiet" onClick={() => setReport(true)}>{t("report")}</Button>}
          {c.teacher && <form onSubmit={(e) => { e.preventDefault(); run({ do: "erase", name }, () => go("/")); }}><h3>{t("eraseAll")}</h3><Field label={t("eraseWhy")} value={name} placeholder={o.info.name} onChange={(e) => setName(e.target.value)} /><Button type="submit" className="danger" disabled={busy || name.trim() !== o.info.name.trim()}>{t("eraseAll")}</Button></form>}
        </section>
      </>}
      {report && <Report project={id} onClose={() => setReport(false)} />}
    </Dialog>
  );
}

// ---------------------------------------------------------------- settings

export function HubSettings() {
  const { t, oops } = useT(), hello = useHello(), { press, busy, error } = usePress();
  const [a, setA] = useState({ url: "", code: "", name: hello.who.split(" & ")[0], word: "" }), [fresh, setFresh] = useState(true);
  // The teacher may have given a link with the code in it.
  const field = (k: keyof typeof a) => ({ value: a[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => { const v = e.target.value, code = k === "url" && /[?&]code=(\w+)/.exec(v)?.[1]; setA({ ...a, [k]: v, ...(code ? { code } : {}) }); } });
  if (hello.place === "hub") return <section><h3>{hello.who}</h3><Button disabled={busy} onClick={() => press(async () => { await post("out", {}); location.href = "/"; })}>{t("signOut")}</Button><Trouble error={error} /></section>;
  const trouble = troubleOf(hello);
  return (
    <section>
      <h3>{t("hub")}</h3>
      {hello.hub ? <><p>{t("onHubAs", { name: hello.hub.name, url: new URL(hello.hub.url).host })}. {t("hubPrivate")}</p>{trouble === "key" ? <JoinAgain /> : trouble && <p className="notice">{trouble === "offline" ? t("hubOffline") : oops(new Error(trouble))}</p>}<Button disabled={busy} onClick={() => press(async () => { await post("hub", { do: "leave" }); changed("hello"); changed("hub"); })}>{t("hubLeave")}</Button></>
        : <><p>{t("hubWhy")}</p><details><summary>{t("hubJoin")}</summary><form onSubmit={(e) => { e.preventDefault(); press(async () => { await post("hub", { do: "join", ...a, fresh }); changed("hello"); changed("hub"); }); }}>
          <div className="pick" role="group"><button type="button" aria-pressed={fresh} onClick={() => setFresh(true)}>{t("newHere")}</button><button type="button" aria-pressed={!fresh} onClick={() => setFresh(false)}>{t("haveOne")}</button></div>
          <Field label={t("hubAddress")} {...field("url")} required /><Field label={t("classCode")} {...field("code")} required /><Field label={t("hubName")} {...field("name")} required />{fresh ? <Field label={t("pickWord")} {...field("word")} minLength={6} hint={t("wordHint")} required /> : <Field label={t("hubWord")} {...field("word")} type="password" required />}
          <Trouble error={error} />
          <Button look="main" type="submit" disabled={busy}>{t("hubJoin")}</Button></form></details></>}
      {hello.hub && <Trouble error={error} />}
    </section>
  );
}
