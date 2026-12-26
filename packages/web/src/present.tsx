// Showing the project to others, and the logbook on paper.
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import type { Entry, Overview, Page, Seen } from "@git4kids/desk/types";
import { sayFacts } from "@git4kids/desk/words";
import { useData } from "./api.ts";
import { PageMedia } from "./composer.tsx";
import { withChapters } from "./logbook.tsx";
import { PlayAt } from "./players.tsx";
import { Button, Icon } from "./ui.tsx";
import { useT } from "./words.ts";

type Slide = { k: "title" } | { k: "page"; page: Page; chapter?: string } | { k: "star"; name: string; at: Seen; who: string } | { k: "play" };

export function Present({ id }: { id: string }) {
  const { t } = useT(), [, go] = useLocation(), [n, setN] = useState(0);
  const { data: o } = useData<Overview>(`p/${id}?lane=main`), { data: story } = useData<Entry[]>(`p/${id}/story?lane=main`);
  const slides = useMemo<Slide[]>(() => {
    const all = withChapters(story ?? []), name = (c?: string) => o?.info.chapters.find((x) => x.id === c)?.name;
    return [{ k: "title" }, ...all.flatMap((e): Slide[] => (e.t === "page" && e.page.kind !== "tip" ? [{ k: "page", page: e.page, chapter: name(e.chapter) }] : e.t === "star" ? [{ k: "star", name: e.star.name, at: e.star.moment, who: e.star.who }] : [])), { k: "play" }];
  }, [story, o]);
  const move = (d: number) => setN((x) => Math.max(0, Math.min(slides.length - 1, x + d)));
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (["ArrowRight", "PageDown", " "].includes(e.key) && !(e.target as HTMLElement).closest("button,audio,video")) { e.preventDefault(); move(1); } else if (["ArrowLeft", "PageUp"].includes(e.key)) move(-1); else if (e.key === "Escape") go(`/p/${id}`); };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [slides.length]);
  if (!o || !story) return null;
  const s = slides[Math.min(n, slides.length - 1)], people = Object.keys(o.people).join(", ");
  return (
    <main className={`present ${o.info.color}`}>
      <section className="slide">
        {s.k === "title" && <div className="label"><h1>{o.info.name}</h1><p>{people}</p></div>}
        {s.k === "page" && <article className="squared">{s.chapter && <p className="where">{s.chapter}</p>}{s.page.ask && <h2>{s.page.ask}</h2>}<PageMedia project={id} page={s.page} />{s.page.text && <p className={s.page.text.length < 160 ? "big" : ""}>{s.page.text}</p>}<footer>{s.page.who}</footer></article>}
        {s.k === "star" && <article><h2><Icon name="star" fill size={34} /> {s.name}</h2><PlayAt project={id} lane="main" at={s.at} kind={o.info.kind} /></article>}
        {s.k === "play" && <article><h2>{o.info.name}</h2><PlayAt project={id} lane="main" at={o.moment} kind={o.info.kind} /></article>}
      </section>
      <nav><Button icon="close" onClick={() => go(`/p/${id}`)}>{t("close")}</Button><Button onClick={() => go(`/p/${id}/print`)}>{t("print")}</Button><span className="space" /><span>{n + 1} / {slides.length}</span><Button icon="back" aria-label={t("prev")} disabled={n === 0} onClick={() => move(-1)} /><Button look="main" icon="next" aria-label={t("next")} disabled={n === slides.length - 1} onClick={() => move(1)} /></nav>
    </main>
  );
}

export function PrintLog({ id }: { id: string }) {
  const { t, lang } = useT(), [, go] = useLocation();
  const { data: o } = useData<Overview>(`p/${id}?lane=main`), { data: story } = useData<Entry[]>(`p/${id}/story?lane=main`);
  if (!o || !story) return null;
  const all = withChapters(story);
  let chapter: string | undefined = "?";
  const label = (p: Page) => (p.about ? t(p.about.chose === "kept" ? "keptAbout" : "asideAbout") : p.kind === "tip" ? t("tip") : p.kind === "feedback" ? t("feedback") : p.kind === "sound" ? t("wasSound") : p.kind === "video" ? t("wasFilm") : null);
  return (
    <main className="print">
      <nav><Button icon="back" onClick={() => go(`/p/${id}`)}>{t("prev")}</Button><Button look="main" onClick={() => print()}>{t("print")}</Button></nav>
      <h1>{o.info.name}</h1>
      <p>{Object.keys(o.people).join(", ")}</p>
      {all.map((e, i) => {
        const head = e.chapter !== chapter && o.info.chapters.find((c) => c.id === e.chapter);
        chapter = e.chapter;
        return <div key={i}>{head && <h2>{head.name}</h2>}
          {e.t === "step" ? <p className="done"><time>{new Date(e.when).toLocaleString(lang === "da" ? "da-DK" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time> {e.step.who} {sayFacts(e.step.facts, lang)}</p>
            : e.t === "star" ? <p className="done"><b>★ {e.star.name}</b></p>
            : <article>{label(e.page) && <p className="done"><b>{label(e.page)}</b></p>}{e.page.ask && <h3>{e.page.ask}</h3>}{e.page.kind !== "sound" && e.page.kind !== "video" && <PageMedia project={id} page={e.page} />}{e.page.text && <p>{e.page.text}</p>}<footer>{e.page.who}, {new Date(e.when).toLocaleDateString(lang === "da" ? "da-DK" : "en-GB", { day: "numeric", month: "long", year: "numeric" })}</footer></article>}
        </div>;
      })}
    </main>
  );
}
