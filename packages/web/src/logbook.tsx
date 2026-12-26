// The logbook. The project writes down what happened, people write down what they thought,
// and every step has a switch: off takes just that one step out of the project.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Chapter, Entry, Hit, LaneInfo, Overview, Page, Star, Step } from "@git4kids/desk/types";
import { placeName, sayFacts, upper } from "@git4kids/desk/words";
import { act, useData, usePress } from "./api.ts";
import { Composer, PageMedia } from "./composer.tsx";
import { useHello } from "./hello.ts";
import { SayIt } from "./hub.tsx";
import { Hunt } from "./hunt.tsx";
import { StepView } from "./step.tsx";
import { Button, Dialog, Face, Field, Icon, Switch, Trouble, tell } from "./ui.tsx";
import { sayDay, useT } from "./words.ts";

/** Steps have no chapter of their own; they belong to the one people were writing in at the time. */
export function withChapters(story: Entry[]): (Entry & { chapter?: string })[] {
  let now: string | undefined;
  return story.map((e) => { if (e.t === "page" && e.page.chapter) now = e.page.chapter; return { ...e, chapter: e.t === "page" ? e.page.chapter ?? now : now }; });
}

export function Logbook({ overview: o, readOnly, hand, taken, onLane }: { overview: Overview; readOnly?: boolean; hand: Blob | null; taken: () => void; onLane: (l: string) => void }) {
  const { t, lang } = useT(), id = o.info.id, lane = o.lane.id, [, go] = useLocation(), hello = useHello();
  const { data: story, error } = useData<Entry[]>(`p/${id}/story?lane=${lane}`);
  const all = useMemo(() => withChapters(story ?? []), [story]);
  const [only, setOnly] = useState<string | null>(null), [writing, setWriting] = useState<string | undefined>(undefined), [step, setStep] = useState<Step | null>(null);
  const [open, setOpen] = useState<"star" | "find" | "hunt" | "chapters" | null>(null);
  const chapter = only ?? writing ?? [...all].reverse().find((e) => e.chapter)?.chapter ?? o.info.chapters[0]?.id;
  const list = only ? all.filter((e) => e.chapter === only) : all;
  const end = useRef<HTMLDivElement>(null), paper = useRef<HTMLDivElement>(null), atEnd = useRef(true);
  const count = list.length;
  useEffect(() => { if (atEnd.current && paper.current) paper.current.scrollTop = paper.current.scrollHeight; }, [count, only, lane]);

  const steps = all.flatMap((e) => (e.t === "step" ? [e.step] : []));
  const lastPage = all.findLastIndex((e) => e.t === "page");
  const silent = all.slice(lastPage + 1).filter((e) => e.t === "step").length;
  const now = step && (steps.find((s) => s.id === step.id) ?? step);

  let day = "";
  return (
    <section className="page squared" aria-label={t("logbook")}>
      <header className="log-head">
        <h2>{t("logbook")}</h2>
        <span className="space" />
        {!readOnly && <Button look="quiet" className="slim" icon="star" aria-label={t("star")} onClick={() => setOpen("star")}>{t("star")}</Button>}
      </header>
      <div className="log-tools">
        <Button look="quiet" icon="find" aria-label={t("find")} onClick={() => setOpen("find")}>{t("find")}</Button>
        {steps.length > 2 && <Button look="quiet" icon="bug" aria-label={t("bugHunt")} onClick={() => setOpen("hunt")}>{t("bugHunt")}</Button>}
        <Button look="quiet" icon="show" aria-label={t("present")} onClick={() => go(`/p/${id}/show`)}>{t("present")}</Button>
      </div>
      <nav className="chapters" aria-label={t("chaptersEdit")}>
        <button type="button" aria-pressed={!only} onClick={() => setOnly(null)}>{t("allChapters")}</button>
        {o.info.chapters.map((c) => <button type="button" key={c.id} aria-pressed={only === c.id} onClick={() => { setOnly(only === c.id ? null : c.id); setWriting(c.id); }}>{c.name}</button>)}
        {!readOnly && <button type="button" className="edit" aria-label={t("chaptersEdit")} title={t("chaptersEdit")} onClick={() => setOpen("chapters")}><Icon name="draw" size={16} /></button>}
      </nav>
      <div className="paper" ref={paper} onScroll={(e) => { const p = e.currentTarget; atEnd.current = p.scrollHeight - p.scrollTop - p.clientHeight < 60; }}>
        <Trouble error={error} />
        {story && !list.length && <p className="empty">{t(only ? "emptyChapter" : "emptyLog")}</p>}
        <ol className="log">
          {list.map((e) => {
            const d = sayDay(lang, e.when), head = d !== day ? <li key={`d${e.when}`} className="day">{upper(d)}</li> : null;
            day = d;
            return [head, e.t === "step" ? <StepLine key={e.step.id} step={e.step} steps={steps} project={id} lane={lane} readOnly={readOnly} onOpen={() => setStep(e.step)} />
              : e.t === "star" ? <StarLine key={e.star.id} star={e.star} project={id} readOnly={readOnly} />
              : <PageLine key={e.page.id} page={e.page} project={id} readOnly={readOnly} />];
          })}
        </ol>
        {!readOnly && !only && silent >= 6 && <p className="nudge">{t("nudge")}</p>}
        <div ref={end} />
      </div>
      {readOnly && hello.place === "hub" && <SayIt project={id} />}
      {!readOnly && <>
        <Composer project={id} lane={lane} chapter={chapter} hand={hand} taken={taken} />
      </>}
      {now && <StepView overview={o} step={now} steps={steps} readOnly={readOnly} onClose={() => setStep(null)} onLane={onLane} />}
      {open === "star" && <StarDialog project={id} lane={lane} onClose={() => setOpen(null)} />}
      {open === "find" && <Find project={id} lane={lane} lanes={o.lanes} onLane={(l) => { setOpen(null); onLane(l); }} readOnly={readOnly} steps={steps} onClose={() => setOpen(null)} onStep={(s) => { setOpen(null); setStep(s); }} />}
      {open === "hunt" && <Hunt overview={o} steps={steps} onClose={() => setOpen(null)} onStep={(s) => { setOpen(null); setStep(s); }} />}
      {open === "chapters" && <Chapters project={id} chapters={o.info.chapters} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Who switched it off is only worth a word when it was somebody else. */
export const offWord = (s: Step, t: ReturnType<typeof useT>["t"]): string => (s.off === "some" ? t("partlyOff") : s.offBy && s.offBy !== s.who ? t("offByWho", { who: s.offBy }) : t("switchedOff"));

/** What goes out of sight together with a step, because it was built on it. */
export const goesWith = (s: Step, steps: Step[]): Step[] => (s.holds ?? []).flatMap((id) => steps.find((x) => x.id === id && x.off !== "all") ?? []);

/** Turns the switch of a step, and says so if more than the step itself went out of sight. */
export function useFlip(project: string, lane: string, s: Step, steps: Step[]): () => Promise<void> {
  const { t } = useT(), turn = (to: "on" | "off") => act(project, { do: to, lane, changes: s.changes });
  return async () => {
    const off = s.off !== "all", more = goesWith(s, steps).length;
    await turn(off ? "off" : "on");
    if (off && more) tell(more === 1 ? t("alsoHid1") : t("alsoHidN", { n: more }), { label: t("undo"), go: () => void turn("on") });
  };
}

const clock = (lang: string, ms: number) => new Date(ms).toLocaleTimeString(lang === "da" ? "da-DK" : "en-GB", { hour: "2-digit", minute: "2-digit" });

function StepLine({ step: s, steps, project, lane, readOnly, onOpen }: { step: Step; steps: Step[]; project: string; lane: string; readOnly?: boolean; onOpen: () => void }) {
  const { t, lang } = useT(), { press, busy, error } = usePress();
  const flip = useFlip(project, lane, s, steps), over = s.under && !s.off ? steps.find((x) => x.id === s.under) : undefined;
  return (
    <li className={`step ${s.off === "all" ? "off" : over ? "under" : ""}`}>
      <Switch on={s.off !== "all"} half={s.off === "some"} disabled={busy || readOnly} label={s.off === "all" ? t("turnOn") : t("turnOff")} onChange={() => press(flip)} />
      <button type="button" className="line" onClick={onOpen}>
        <span><b>{s.who}</b> {sayFacts(s.facts, lang)}{s.off && <em> ({offWord(s, t)})</em>}{over && <em> ({t("hidUnder", { step: `${over.who} ${sayFacts(over.facts, lang, 1)}` })})</em>}</span>
        <time>{clock(lang, s.end)}</time>
      </button>
      <Trouble error={error} />
    </li>
  );
}

function StarLine({ star, project, readOnly }: { star: Star; project: string; readOnly?: boolean }) {
  const { t } = useT();
  return <li className="starred"><Icon name="star" fill size={26} /><b>{star.name}</b>{!readOnly && <Button look="quiet" icon="close" aria-label={t("remove")} onClick={() => void act(project, { do: "unstar", star: star.id }).then(() => tell(t("takenOut"), { label: t("undo"), go: () => void act(project, { do: "star", lane: star.lane, name: star.name, moment: star.moment }) }))} />}</li>;
}

export function PageLine({ page: p, project, readOnly }: { page: Page; project: string; readOnly?: boolean }) {
  const { t, lang } = useT(), [text, setText] = useState<string | null>(null), { press, busy, error } = usePress(), hello = useHello(), theirs = (p.kind === "tip" || p.kind === "feedback") && p.who !== hello.who;
  const label = p.kind === "tip" ? t("tip") : p.kind === "feedback" ? t("feedback") : p.about ? t(p.about.chose === "kept" ? "keptAbout" : "asideAbout") : null;
  return (
    <li className={`entry ${p.kind}`}>
      {label && <strong className="kind">{label}</strong>}
      {p.ask && <p className="q">{p.ask}</p>}
      <PageMedia project={project} page={p} />
      {text === null ? p.text && <p className="words">{p.text}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); press(async () => { await act(project, { do: "page", page: { id: p.id, kind: p.kind, lane: p.lane, text } }); setText(null); }); }}>
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3} />
          <Button look="main" type="submit" disabled={busy}>{t("ok")}</Button> <Button look="quiet" onClick={() => setText(null)}>{t("cancel")}</Button>
        </form>
      )}
      <footer><Face who={p.who} size={22} /><span>{p.who}</span><time>{clock(lang, p.when)}</time>
        {!readOnly && text === null && <>{!theirs && <Button look="quiet" icon="draw" aria-label={t("edit")} title={t("edit")} onClick={() => setText(p.text ?? "")} />}<Button look="quiet" icon="close" aria-label={t("remove")} title={t("remove")} disabled={busy} onClick={() => press(async () => { await act(project, { do: "page-gone", page: p.id }); tell(t("takenOut"), { label: t("undo"), go: () => void act(project, { do: "page", page: { id: p.id, kind: p.kind, lane: p.lane, removed: false } }) }); })} /></>}
      </footer>
      <Trouble error={error} />
    </li>
  );
}

function StarDialog({ project, lane, onClose }: { project: string; lane: string; onClose: () => void }) {
  const { t } = useT(), [name, setName] = useState(""), { press, busy, error } = usePress();
  return (
    <Dialog title={t("star")} onClose={onClose} foot={<Button look="main" type="submit" form="star" disabled={busy}>{t("ok")}</Button>}>
      <form id="star" onSubmit={(e) => { e.preventDefault(); press(async () => { await act(project, { do: "star", lane, name: name.trim() || t("starHint") }); onClose(); }); }}>
        <Field label={t("starName")} placeholder={t("starHint")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        <Trouble error={error} />
      </form>
    </Dialog>
  );
}

function Find({ project, lane, lanes, steps, readOnly, onClose, onStep, onLane }: { project: string; lane: string; lanes: LaneInfo[]; onLane: (l: string) => void; steps: Step[]; readOnly?: boolean; onClose: () => void; onStep: (s: Step) => void }) {
  const { t, lang } = useT(), [q, setQ] = useState(""), [slow, setSlow] = useState("");
  useEffect(() => { const x = setTimeout(() => setSlow(q.trim()), 250); return () => clearTimeout(x); }, [q]);
  const { press, busy, error: bad } = usePress();
  const back = (h: Hit) => press(async () => {
    await act(project, h.page ? { do: "page-back", page: h.page, at: h.at! } : { do: "again", lane, change: h.change!, thing: h.thing! });
    tell(t("gotBack"), { label: t("undo"), go: () => void act(project, { do: "undo", lane }) });
    onClose();
  });
  const { data, error } = useData<Hit[]>(slow ? `p/${project}/find?lane=${lane}&q=${encodeURIComponent(slow)}` : null);
  return (
    <Dialog title={t("find")} onClose={onClose}>
      <Field label={t("findHint")} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <Trouble error={error ?? bad} />
      {slow && data && (data.length ? <ul className="hits">{data.slice(0, 80).map((h, i) => {
        const s = h.lane ? undefined : steps.find((x) => x.id === h.step), where = h.lane && lanes.find((l) => l.id === h.lane), can = !readOnly && !h.still && !h.lane && (h.page ? h.at !== undefined : !!h.change && !!h.thing);
        const say = <><b className={h.page ? "said-so" : ""}>{h.text}</b><span>{h.who}, {sayDay(lang, h.when)}{h.in ? `, ${placeName(h.in, lang)}` : ""}{where ? `, ${where.id === "main" ? t("inProject") : t("inIdea", { name: where.name })}` : ""}{h.still ? "" : ` (${t("gone")})`}</span></>;
        return <li key={i}>{s ? <button type="button" className="hit" onClick={() => onStep(s)}>{say}</button> : where ? <button type="button" className="hit" onClick={() => onLane(where.id)}>{say}</button> : <div className="hit">{say}</div>}{can && <Button icon="undo" disabled={busy} onClick={() => back(h)}>{t("getBack")}</Button>}</li>;
      })}</ul> : <p className="quiet">{t("findNone")}</p>)}
    </Dialog>
  );
}

function Chapters({ project, chapters, onClose }: { project: string; chapters: Chapter[]; onClose: () => void }) {
  const { t } = useT(), [list, setList] = useState(chapters), { press, busy, error } = usePress();
  return (
    <Dialog title={t("chaptersEdit")} onClose={onClose} foot={<Button look="main" disabled={busy} onClick={() => press(async () => { await act(project, { do: "info", info: { chapters: list.filter((c) => c.name.trim()).map((c) => ({ ...c, name: c.name.trim() })) } }); onClose(); })}>{t("ok")}</Button>}>
      <div className="chapter-list">{list.map((c, i) => <div key={c.id} className="inline"><input aria-label={`${i + 1}`} value={c.name} maxLength={40} onChange={(e) => setList(list.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} /><Button look="quiet" icon="close" aria-label={t("remove")} onClick={() => setList(list.filter((x) => x.id !== c.id))} /></div>)}</div>
      <Button icon="plus" onClick={() => setList([...list, { id: `c${Math.random().toString(36).slice(2, 8)}`, name: "" }])}>{t("chapterAdd")}</Button>
      <Trouble error={error} />
    </Dialog>
  );
}
