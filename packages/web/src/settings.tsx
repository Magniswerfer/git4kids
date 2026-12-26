// Who is here, which language, and where the second copy goes.
import { useState } from "react";
import type { Hello } from "@git4kids/desk/types";
import { changed, post, useData, usePress } from "./api.ts";
import { useHello } from "./hello.ts";
import { HubSettings } from "./hub.tsx";
import { LangPick } from "./shelf.tsx";
import { Button, Dialog, Face, Field, Icon, Trouble } from "./ui.tsx";
import { useT } from "./words.ts";

const setHello = (a: Partial<Hello>) => post("hello", a).then(() => { changed("hello"); changed("p/"); });

export function People({ onClose }: { onClose: () => void }) {
  const { t } = useT(), hello = useHello(), { press, busy, error } = usePress();
  const [on, setOn] = useState(() => hello.who.split(" & ")), [people, setPeople] = useState(() => [...new Set([...hello.people, ...hello.who.split(" & ")])].filter(Boolean)), [more, setMore] = useState("");
  const add = () => { const n = more.trim().replace(/\s*&\s*/g, " "); if (!n) return; setPeople((p) => [...new Set([...p, n])]); setOn((o) => [...new Set([...o, n])]); setMore(""); };
  const done = () => press(async () => {
    const all = more.trim() ? [...on, more.trim().replace(/\s*&\s*/g, " ")] : on;
    await setHello({ who: [...new Set(all)].sort((a, b) => a.localeCompare(b)).join(" & "), people: [...new Set([...people, ...all])] });
    onClose();
  });
  return (
    <Dialog title={t("who")} onClose={onClose} foot={<Button look="main" disabled={busy || (!on.length && !more.trim())} onClick={done}>{t("ok")}</Button>}>
      <p>{t("together")}</p>
      <div className="people">{people.map((p) => <label key={p} className={on.includes(p) ? "on" : ""}><input type="checkbox" checked={on.includes(p)} onChange={() => setOn(on.includes(p) ? on.filter((x) => x !== p) : [...on, p])} /><Face who={p} size={36} /><span>{p}</span></label>)}</div>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); add(); }}><Field label={t("addPerson")} value={more} onChange={(e) => setMore(e.target.value)} maxLength={30} /><Button icon="plus" type="submit" aria-label={t("addPerson")} disabled={!more.trim()} /></form>
      <Trouble error={error} />
    </Dialog>
  );
}

export function Settings({ onClose }: { onClose: () => void }) {
  const { t } = useT(), hello = useHello(), { press, busy, error } = usePress(), [dir, setDir] = useState("");
  const { data: places } = useData<string[]>(hello.place === "here" ? "places" : null);
  const second = (d: string | null) => press(() => setHello({ second: d }));
  return (
    <Dialog title={t("settings")} onClose={onClose}>
      <section><h3>{t("language")}</h3><LangPick value={hello.lang} /></section>
      {hello.place === "here" && <>
        <section><h3>{t("where")}</h3><p className="path"><Icon name="folder" />{hello.folder}</p></section>
        <section>
          <h3>{t("second")}</h3>
          <p>{t("secondWhy")}</p>
          {hello.second ? <><p className="path"><Icon name="folder" />{t("secondOn", { dir: hello.second })}</p>{hello.warnings?.includes("second") && <p className="notice">{t("secondBad")}</p>}<Button disabled={busy} onClick={() => second(null)}>{t("secondOff")}</Button></> : <>
            <div className="row">{places?.map((p) => <Button key={p} icon="folder" disabled={busy} onClick={() => second(p)}>{p.endsWith("com~apple~CloudDocs") ? "iCloud" : p.split(/[/\\]/).filter(Boolean).at(-1)}</Button>)}</div>
            <form className="inline" onSubmit={(e) => { e.preventDefault(); if (dir.trim()) second(dir.trim()); }}><Field label={t("secondPath")} value={dir} onChange={(e) => setDir(e.target.value)} /><Button type="submit" disabled={busy || !dir.trim()}>{t("useThis")}</Button></form>
          </>}
          <Trouble error={error} />
        </section>
        <section><label className="tick"><input type="checkbox" checked={!!hello.downloads} onChange={(e) => press(() => setHello({ downloads: e.target.checked }))} /><span><b>{t("scratchWeb")}</b><br />{t("scratchWebWhy")}</span></label></section>
      </>}
      <HubSettings />
    </Dialog>
  );
}
