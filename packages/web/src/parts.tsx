// What is different between two moments, drawn the way kids know it: real blocks, real pictures, real lines.
import { Suspense, lazy } from "react";
import type { Media, Part } from "@git4kids/desk/types";
import { placeName } from "@git4kids/desk/words";
import { blobUrl } from "./api.ts";
import { useT } from "./words.ts";

export const Script = lazy(() => import("./scratch-script.tsx"));
const Drawing = lazy(() => import("./blocks.tsx").then((m) => ({ default: m.BlocksPicture })));

export function Shown({ project, media, name }: { project: string; media: Media; name?: string }) {
  const url = blobUrl(project, media);
  return media.type.startsWith("audio/") ? <audio controls src={url} /> : <img src={url} alt={name ?? ""} />;
}

export function Rows({ rows }: { rows: { m: string; t: string }[] }) {
  const near = new Set<number>();
  rows.forEach((r, i) => { if (r.m !== " ") for (let k = i - 3; k <= i + 3; k++) near.add(k); });
  const all = near.size === 0;
  let gap = false;
  return <pre className="rows">{rows.map((r, i) => {
    if (!all && !near.has(i)) { if (gap) return null; gap = true; return <div key={i} className="gap" />; }
    gap = false;
    return <div key={i} className={r.m === "+" ? "add" : r.m === "-" ? "del" : ""}><i>{r.m === " " ? "" : r.m === "-" ? "−" : r.m}</i>{r.t || " "}</div>;
  })}</pre>;
}

export function Parts({ project, parts }: { project: string; parts: Part[] }) {
  const { t, lang } = useT();
  const tag = (is: string) => (is === "new" ? <em className="tag new">{t("isNew")}</em> : is === "gone" ? <em className="tag gone">{t("isGone")}</em> : null);
  if (!parts.length) return <p className="quiet">{t("nothingToSee")}</p>;
  // Scripts of the same sprite belong together.
  const homes = new Map<string, Part[]>();
  for (const p of parts) { const k = p.k === "sprite" ? p.name : p.in; homes.set(k, [...(homes.get(k) ?? []), p]); }
  return <div className="parts">{[...homes].map(([home, list]) => (
    <section key={home}>
      <h3>{placeName(home, lang)}{list.filter((p) => p.k === "sprite").map((p) => <span key="s">{tag((p as { is: string }).is)}</span>)}</h3>
      <div className="part-list">{list.map((p, i) => {
        switch (p.k) {
          case "sprite": return null;
          case "script": return <figure key={i} className={`part ${p.is}`}><Suspense fallback={null}><Script lang={lang} text={p.is === "new" ? p.after : p.is === "gone" ? p.before : p.both} /></Suspense>{p.is !== "changed" && <figcaption>{tag(p.is)}</figcaption>}</figure>;
          case "picture": case "sound": return <figure key={i} className="part media">
            <div className="pair">
              {p.before && <div>{p.after && <small>{t("before")}</small>}<Shown project={project} media={p.before} name={p.name} /></div>}
              {p.after && <div>{p.before && <small>{t("after")}</small>}<Shown project={project} media={p.after} name={p.name} /></div>}
            </div>
            <figcaption>{p.name} {tag(p.is)}</figcaption></figure>;
          case "code": return <figure key={i} className="part code">{p.is !== "changed" && <figcaption>{tag(p.is)}</figcaption>}<Rows rows={p.is === "changed" ? p.rows : p.rows.map((r) => ({ ...r }))} /></figure>;
          case "blockly": return <figure key={i} className="part media"><div className="pair">{p.before && <div><small>{t("before")}</small><Suspense fallback={null}><Drawing text={p.before} /></Suspense></div>}{p.after && <div><small>{t("after")}</small><Suspense fallback={null}><Drawing text={p.after} /></Suspense></div>}</div></figure>;
          case "file": return <figure key={i} className="part"><figcaption>{p.in} {tag(p.is)}</figcaption></figure>;
        }
      })}</div>
    </section>
  ))}</div>;
}
