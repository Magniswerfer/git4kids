// Two people wanted different things in the same place. The project runs on the newest one meanwhile.
import { placeName, upper } from "@git4kids/desk/words";
import { Suspense } from "react";
import type { ChoiceView, Overview } from "@git4kids/desk/types";
import { act, useData, usePress } from "./api.ts";
import { Rows, Script, Shown } from "./parts.tsx";
import { Button, Dialog, Face, Trouble } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";

export function Choices({ overview: o, onClose }: { overview: Overview; onClose: () => void }) {
  const { t, lang } = useT(), id = o.info.id, lane = o.lane.id, { press, busy, error } = usePress();
  const { data, error: bad } = useData<ChoiceView[]>(`p/${id}/choices?lane=${lane}`);
  const pick = (c: ChoiceView, i: number) => press(() => act(id, { do: "choose", lane, choice: c.id, pick: i }));
  const alone = (c: ChoiceView) => new Set(c.options.map((x) => x.who)).size < 2;
  const big = data?.filter((c) => !c.small) ?? [], small = data?.filter((c) => c.small) ?? [];
  return (
    <Dialog wide title={big.length === 1 ? t("choices1") : big.length ? t("choicesN", { n: big.length }) : t("small")} onClose={onClose}>
      <Trouble error={error ?? bad} />
      {data && !data.length && <p className="found">{t("noChoices")}</p>}
      {big.length > 0 && <p>{t("choicesWhy")}</p>}
      {big.map((c) => (
        <section key={c.id} className="choice">
          <h3>{placeName(c.in, lang)}</h3>
          <div className="options">{c.options.map((x, i) => (
            <figure key={i} className={i === c.now ? "now" : ""}>
              <figcaption><Face who={x.who} size={26} /><b>{x.who}</b>{alone(c) && <small>{upper(sayWhen(lang, x.when))}</small>}{i === c.now && <em className="tag now">{t("usedNow")}</em>}</figcaption>
              <div className="look">{x.script ? <Suspense fallback={null}><Script text={x.script} lang={lang} /></Suspense> : x.rows ? <Rows rows={x.rows} /> : x.media ? <Shown project={id} media={x.media} /> : <p className="value">{x.value}</p>}</div>
              <Button look={i === c.now ? "plain" : "main"} disabled={busy} onClick={() => pick(c, i)}>{alone(c) ? t(i === c.now ? "keepIdea" : "useIdea") : t(i === c.now ? "keepUsing" : "use", { who: x.who })}</Button>
            </figure>
          ))}</div>
        </section>
      ))}
      {small.length > 0 && <section className="smalls">
        {big.length > 0 && <h3>{t("small")}</h3>}
        <p>{t("smallWhy")}</p>
        {small.map((c) => <div key={c.id} className="small"><span>{placeName(c.in, lang)}</span>{c.options.map((x, i) => <button type="button" key={i} disabled={busy} aria-pressed={i === c.now} onClick={() => pick(c, i)}>{x.script ? <Suspense fallback={null}><Script text={x.script} lang={lang} scale={0.5} /></Suspense> : x.rows ? <Rows rows={x.rows} /> : <b>{x.value}</b>}<small>{x.who}</small></button>)}</div>)}
      </section>}
    </Dialog>
  );
}
