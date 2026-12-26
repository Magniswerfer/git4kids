// "It worked yesterday!" Finds the step that broke it by asking a few times whether it worked.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Overview, Step } from "@git4kids/desk/types";
import { sayFacts, upper } from "@git4kids/desk/words";
import { act, ideaFrom, usePress } from "./api.ts";
import { openFolder } from "./book.tsx";
import { useHello } from "./hello.ts";
import { PlayAt, firstPage } from "./players.tsx";
import { Button, Dialog, Trouble } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";

export function Hunt({ overview: o, steps, onClose, onStep }: { overview: Overview; steps: Step[]; onClose: () => void; onStep: (s: Step) => void }) {
  const { t, lang } = useT();
  // Nobody has to say that it is broken now: that is why they are here.
  const list = useMemo(() => steps, []);
  const [good, setGood] = useState(-1), [bad, setBad] = useState(list.length - 1);
  const mid = Math.floor((good + bad) / 2), found = bad - good === 1;
  const s = list[found ? bad : mid];
  const left = Math.max(1, Math.ceil(Math.log2(bad - good)));
  // What runs in another program gets a folder to run from: an idea of its own, put away again afterwards.
  const hello = useHello(), id = o.info.id, lane = o.lane.id, spare = useRef<string>(undefined), { press, busy, error } = usePress();
  const outside = hello.place === "here" && o.info.kind === "code" && !o.look && !firstPage(o.files);
  useEffect(() => () => { if (spare.current) void act(id, { do: "aside", lane: spare.current }).catch(() => {}); }, []);
  const openIt = () => press(async () => { spare.current = await ideaFrom(id, lane, s.after, t("bugHunt"), spare.current); await openFolder(id, spare.current); });
  return (
    <Dialog wide title={t("bugHunt")} onClose={onClose} foot={found
      ? <><small>{t("devBisect")}</small><span className="space" /><Button look="main" onClick={() => onStep(s)}>{t("open")}</Button></>
      : <><span>{t("huntLeft", { n: left })}</span><span className="space" /><Button onClick={() => setBad(mid)}>{t("broken")}</Button><Button look="main" onClick={() => setGood(mid)}>{t("worked")}</Button></>}>
      {found ? <div className="found"><p>{bad === 0 ? t("huntNone") : t("huntFound")}</p><h3>{s.who}: {upper(sayFacts(s.facts, lang))}</h3><p>{upper(sayWhen(lang, s.end))}</p></div> : <>
        <p>{t("huntHow")}</p>
        {outside && <p className="by">{t("runThen")} <Button icon="folder" disabled={busy} onClick={openIt}>{t("openThen")}</Button></p>}
        <Trouble error={error} />
        <p className="by">{upper(sayWhen(lang, s.end))}</p>
        <div className="then"><PlayAt project={o.info.id} lane={o.lane.id} at={s.after} kind={o.info.kind} /></div>
      </>}
    </Dialog>
  );
}
