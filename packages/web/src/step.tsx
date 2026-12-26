// One step, close up: what is different, and everything you can do with it.
import { useState } from "react";
import type { Overview, Part, Step } from "@git4kids/desk/types";
import { sayFacts, upper } from "@git4kids/desk/words";
import { act, ideaFrom, seenArg, useData, usePress } from "./api.ts";
import { goesWith, offWord, useFlip } from "./logbook.tsx";
import { Parts } from "./parts.tsx";
import { PlayAt } from "./players.tsx";
import { Button, Dialog, Face, Switch, Trouble, tell } from "./ui.tsx";
import { sayWhen, useT } from "./words.ts";

export function StepView({ overview: o, step: s, steps, readOnly, onClose, onLane }: { overview: Overview; step: Step; steps: Step[]; readOnly?: boolean; onClose: () => void; onLane: (l: string) => void }) {
  const { t, lang } = useT(), id = o.info.id, lane = o.lane.id, { press, busy, error } = usePress(), [play, setPlay] = useState(false);
  const { data: parts, error: bad } = useData<Part[]>(`p/${id}/compare?lane=${lane}&from=${seenArg(s.before)}&to=${seenArg(s.after)}`);
  const flip = useFlip(id, lane, s, steps), more = goesWith(s, steps), over = s.under && !s.off ? steps.find((x) => x.id === s.under) : undefined;
  const undo = { label: t("undo"), go: () => void act(id, { do: "undo", lane }) };
  return (
    <Dialog wide title={upper(sayFacts(s.facts, lang, 2))} onClose={onClose}
      foot={!readOnly && <>
        <div className="switch-row"><Switch on={s.off !== "all"} half={s.off === "some"} disabled={busy} label={s.off === "all" ? t("turnOn") : t("turnOff")} onChange={() => press(flip)} /><span><b>{s.off === "all" ? t("turnOn") : t("turnOff")}</b>{!more.length && <small>{t("onlyMe")}</small>}</span></div>
        <span className="space" />
        {lane !== "main" && <Button disabled={busy} onClick={() => press(async () => { await act(id, { do: "bring", from: lane, into: "main", changes: s.changes }); tell(t("brought")); onLane("main"); onClose(); })}>{t("bringOver")}</Button>}
        <Button icon="undo" title={t("goBackWhy")} disabled={busy} onClick={() => press(async () => { await act(id, { do: "back", lane, moment: s.after }); tell(t("backNow"), undo); onClose(); })}>{t("goBackHere")}</Button>
      </>}>
      <p className="by"><Face who={s.who} size={26} />{s.who}, {sayWhen(lang, s.end)}{s.off && <em>{offWord(s, t)}</em>}{over && <em>{t("hidUnder", { step: `${over.who} ${sayFacts(over.facts, lang, 1)}` })}</em>}<span className="space" />{!readOnly && <Button disabled={busy} onClick={() => press(async () => { const l = await ideaFrom(id, lane, s.after, t("asItWas", { when: new Date(s.end).toLocaleString(lang === "da" ? "da-DK" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) })); tell(t("ideaHereNow")); onClose(); onLane(l); })}>{t("ideaHere")}</Button>}<Button aria-pressed={play} onClick={() => setPlay(!play)}>{play ? t("open") : t(o.info.kind === "code" ? "seeThen" : "playThen")}</Button></p>
      {more.length > 0 && <div className="with-it"><p>{s.off === "all" ? more.length === 1 ? t("alsoHid1") : t("alsoHidN", { n: more.length }) : more.length === 1 ? t("alsoHides1") : t("alsoHidesN", { n: more.length })}</p><ul>{more.slice(0, 6).map((x) => <li key={x.id}>{x.who} {sayFacts(x.facts, lang, 2)}</li>)}</ul></div>}
      <Trouble error={error ?? bad} />
      {play ? <div className="then"><PlayAt project={id} lane={lane} at={s.after} kind={o.info.kind} /></div> : parts ? <Parts project={id} parts={parts} /> : !bad && <p className="quiet">{t("loading")}</p>}
    </Dialog>
  );
}
