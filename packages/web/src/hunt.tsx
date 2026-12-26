// "It worked yesterday!" Finds the step that broke it by asking a few times whether it worked.
import { useMemo, useState } from "react";
import type { Overview, Step } from "@git4kids/desk/types";
import { sayFacts, upper } from "@git4kids/desk/words";
import { PlayAt } from "./players.tsx";
import { Button, Dialog } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";

export function Hunt({ overview: o, steps, onClose, onStep }: { overview: Overview; steps: Step[]; onClose: () => void; onStep: (s: Step) => void }) {
  const { t, lang } = useT();
  // Nobody has to say that it is broken now: that is why they are here.
  const list = useMemo(() => steps, []);
  const [good, setGood] = useState(-1), [bad, setBad] = useState(list.length - 1);
  const mid = Math.floor((good + bad) / 2), found = bad - good === 1;
  const s = list[found ? bad : mid];
  const left = Math.max(1, Math.ceil(Math.log2(bad - good)));
  return (
    <Dialog wide title={t("bugHunt")} onClose={onClose} foot={found
      ? <><small>{t("devBisect")}</small><span className="space" /><Button look="main" onClick={() => onStep(s)}>{t("open")}</Button></>
      : <><span>{t("huntLeft", { n: left })}</span><span className="space" /><Button onClick={() => setBad(mid)}>{t("broken")}</Button><Button look="main" onClick={() => setGood(mid)}>{t("worked")}</Button></>}>
      {found ? <div className="found"><p>{bad === 0 ? t("huntNone") : t("huntFound")}</p><h3>{s.who}: {upper(sayFacts(s.facts, lang))}</h3><p>{sayWhen(lang, s.end)}</p></div> : <>
        <p>{t("huntHow")}</p>
        <p className="by">{sayWhen(lang, s.end)}</p>
        <div className="then"><PlayAt project={o.info.id} lane={o.lane.id} at={s.after} kind={o.info.kind} /></div>
      </>}
    </Dialog>
  );
}
