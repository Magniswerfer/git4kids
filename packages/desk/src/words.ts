// Puts what happened into words, in English and Danish.
import type { Fact, What } from "@git4kids/core";

export type Lang = "en" | "da";

const THING: Record<Lang, Record<What, [string, string]>> = {
  // [with "a", bare]
  en: {
    file: ["a file", "file"], sprite: ["a sprite", "sprite"], costume: ["a costume", "costume"], backdrop: ["a backdrop", "backdrop"], sound: ["a sound", "sound"],
    variable: ["a variable", "variable"], list: ["a list", "list"], message: ["a message", "message"], script: ["a script", "script"], block: ["a block", "block"],
    function: ["a function", "function"], comment: ["a comment", "comment"],
  },
  da: {
    file: ["en fil", "filen"], sprite: ["en sprite", "spriten"], costume: ["et kostume", "kostumet"], backdrop: ["en baggrund", "baggrunden"], sound: ["en lyd", "lyden"],
    variable: ["en variabel", "variablen"], list: ["en liste", "listen"], message: ["en besked", "beskeden"], script: ["et script", "scriptet"], block: ["en blok", "blokken"],
    function: ["en funktion", "funktionen"], comment: ["en kommentar", "kommentaren"],
  },
};

const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const list = (parts: string[], and: string): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`);

/** One fact as a short sentence without the person: "added the sprite Dog". */
export function sayFact(f: Fact, lang: Lang): string {
  const da = lang === "da";
  const w = (what: What) => THING[lang][what];
  const inside = (where?: string) => (where ? (da ? ` i ${where}` : ` in ${where}`) : "");
  switch (f.k) {
    case "new": return da ? `lavede ${w(f.what)[1]} ${f.name}${inside(f.in)}` : `made the ${w(f.what)[1]} ${f.name}${inside(f.in)}`;
    case "gone": return da ? `fjernede ${w(f.what)[1]} ${f.name}${inside(f.in)}` : `took away the ${w(f.what)[1]} ${f.name}${inside(f.in)}`;
    case "renamed": return da ? `omdøbte ${w(f.what)[1]} ${f.from} til ${f.to}` : `renamed the ${w(f.what)[1]} ${f.from} to ${f.to}`;
    case "redrawn": return f.what === "sound"
      ? (da ? `ændrede lyden ${f.name}${inside(f.in)}` : `changed the sound ${f.name}${inside(f.in)}`)
      : (da ? `tegnede ${w(f.what)[1]} ${f.name} om${inside(f.in)}` : `redrew the ${w(f.what)[1]} ${f.name}${inside(f.in)}`);
    case "value": return da ? `ændrede ${f.from} til ${f.to}${inside(f.in)}` : `changed ${f.from} to ${f.to}${inside(f.in)}`;
    case "blocks": {
      const p = da
        ? [f.added && `satte ${n(f.added, "blok", "blokke")} på`, f.removed && `tog ${n(f.removed, "blok", "blokke")} væk`, f.moved && `rettede på ${n(f.moved, "blok", "blokke")}`]
        : [f.added && `added ${n(f.added, "block", "blocks")}`, f.removed && `took away ${n(f.removed, "block", "blocks")}`, f.moved && `adjusted ${n(f.moved, "block", "blocks")}`];
      return `${list(p.filter(Boolean) as string[], da ? "og" : "and")}${inside(f.in)}`;
    }
    case "lines": {
      const p = da
        ? [f.added && `skrev ${n(f.added, "linje", "linjer")}`, f.removed && `slettede ${n(f.removed, "linje", "linjer")}`, f.changed && `rettede ${n(f.changed, "linje", "linjer")}`]
        : [f.added && `wrote ${n(f.added, "line", "lines")}`, f.removed && `deleted ${n(f.removed, "line", "lines")}`, f.changed && `changed ${n(f.changed, "line", "lines")}`];
      return `${list(p.filter(Boolean) as string[], da ? "og" : "and")}${inside(f.in)}`;
    }
    case "wrote": return da ? `skrev: ${f.text}` : `wrote: ${f.text}`;
    case "did": {
      const d = f.did;
      switch (d.k) {
        case "undo": return da ? "fortrød noget" : "undid something";
        case "redo": return da ? "tog det tilbage igen" : "brought it back again";
        case "back": return da ? "gik tilbage til et tidligere sted" : "went back to an earlier place";
        case "choose": return da ? "traf et valg" : "made a choice";
        case "bring": return da ? "hentede noget fra et forsøg" : "brought something over from a try-out";
        case "keep": return da ? `beholdt forsøget ${d.name}` : `kept the try-out ${d.name}`;
        case "off": return da ? "slukkede for en ændring" : "switched a change off";
        case "on": return da ? "tændte for en ændring igen" : "switched a change back on";
      }
    }
  }
}

/** The few most telling facts of a step, in one line. */
export function sayFacts(facts: Fact[], lang: Lang, most = 3): string {
  const short = facts.filter((f) => f.k !== "wrote" || facts.length === 1);
  const said = (short.length ? short : facts).slice(0, most).map((f) => sayFact(f, lang));
  const more = short.length - said.length;
  const all = list(said, lang === "da" ? "og" : "and");
  return more > 0 ? `${said.join(", ")} ${lang === "da" ? `og ${more} ting mere` : `and ${more} more things`}` : all;
}

export const upper = (s: string): string => s.slice(0, 1).toUpperCase() + s.slice(1);
