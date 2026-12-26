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

/** Several of the same kind, with "the": "the files a, b and c". */
const MANY: Record<Lang, Record<What, string>> = {
  en: { file: "files", sprite: "sprites", costume: "costumes", backdrop: "backdrops", sound: "sounds", variable: "variables", list: "lists", message: "messages", script: "scripts", block: "blocks", function: "functions", comment: "comments" },
  da: { file: "filerne", sprite: "spritene", costume: "kostumerne", backdrop: "baggrundene", sound: "lydene", variable: "variablerne", list: "listerne", message: "beskederne", script: "scriptene", block: "blokkene", function: "funktionerne", comment: "kommentarerne" },
};

/** Scratch calls the stage "Stage" in every language. */
export const placeName = (name: string, lang: Lang): string => (name === "Stage" && lang === "da" ? "Scenen" : name);
const inPlace = (name: string, lang: Lang): string => (name === "Stage" ? (lang === "da" ? "på scenen" : "on the stage") : `${lang === "da" ? "i" : "in"} ${name}`);

/** Several words in a row need marks around them, or nobody can see where they stop. */
const q = (words: string): string => (/\s/.test(words) ? `“${words}”` : words);
const n = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
const list = (parts: string[], and: string): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`);

/** One fact as a short sentence without the person: "added the sprite Dog". */
export function sayFact(f: Fact, lang: Lang): string {
  const da = lang === "da";
  const w = (what: What) => THING[lang][what];
  const inside = (where?: string) => (where ? ` ${inPlace(where, lang)}` : "");
  switch (f.k) {
    case "new": if (f.back) return da ? `fik ${w(f.what)[1]} ${f.name}${inside(f.in)} tilbage` : `got the ${w(f.what)[1]} ${f.name}${inside(f.in)} back`;
      return da ? `lavede ${w(f.what)[1]} ${f.name}${inside(f.in)}` : `made the ${w(f.what)[1]} ${f.name}${inside(f.in)}`;
    case "gone": return da ? `fjernede ${w(f.what)[1]} ${f.name}${inside(f.in)}` : `took away the ${w(f.what)[1]} ${f.name}${inside(f.in)}`;
    case "renamed": return da ? `omdøbte ${w(f.what)[1]} ${f.from} til ${f.to}` : `renamed the ${w(f.what)[1]} ${f.from} to ${f.to}`;
    case "redrawn": return f.what === "sound"
      ? (da ? `ændrede lyden ${f.name}${inside(f.in)}` : `changed the sound ${f.name}${inside(f.in)}`)
      : (da ? `tegnede ${w(f.what)[1]} ${f.name} om${inside(f.in)}` : `redrew the ${w(f.what)[1]} ${f.name}${inside(f.in)}`);
    case "value": return da ? `ændrede ${q(f.from)} til ${q(f.to)}${inside(f.in)}` : `changed ${q(f.from)} to ${q(f.to)}${inside(f.in)}`;
    case "blocks": {
      const p = da
        ? [f.added && (f.back ? `fik ${n(f.added, "blok", "blokke")} tilbage` : `tilføjede ${n(f.added, "blok", "blokke")}`), f.removed && `fjernede ${n(f.removed, "blok", "blokke")}`, f.moved && `rettede på ${n(f.moved, "blok", "blokke")}`]
        : [f.added && (f.back ? `got ${n(f.added, "block", "blocks")} back` : `added ${n(f.added, "block", "blocks")}`), f.removed && `took away ${n(f.removed, "block", "blocks")}`, f.moved && `adjusted ${n(f.moved, "block", "blocks")}`];
      return `${list(p.filter(Boolean) as string[], da ? "og" : "and")}${inside(f.in)}`;
    }
    case "lines": {
      if (f.text && f.back && !f.changed) return da ? `fik ${q(f.text)} tilbage${inside(f.in)}` : `got ${q(f.text)} back${inside(f.in)}`;
      if (f.text && !f.changed) return `${f.added ? (da ? "skrev" : "wrote") : da ? "slettede" : "deleted"} ${q(f.text)}${inside(f.in)}`;
      const p = da
        ? [f.added && (f.back ? `fik ${n(f.added, "linje", "linjer")} tilbage` : `skrev ${n(f.added, "linje", "linjer")}`), f.removed && `slettede ${n(f.removed, "linje", "linjer")}`, f.changed && `rettede ${n(f.changed, "linje", "linjer")}`]
        : [f.added && (f.back ? `got ${n(f.added, "line", "lines")} back` : `wrote ${n(f.added, "line", "lines")}`), f.removed && `deleted ${n(f.removed, "line", "lines")}`, f.changed && `changed ${n(f.changed, "line", "lines")}`];
      return `${list(p.filter(Boolean) as string[], da ? "og" : "and")}${inside(f.in)}`;
    }
    case "stayed": return `${sayFact(f.of, lang)}, ${da ? `men ${f.who || "nogen"} var i gang der, så det er der stadig` : `but ${f.who || "somebody"} was working there, so it is still there`}`;
    case "did": {
      const d = f.did;
      switch (d.k) {
        case "undo": return da ? "fortrød noget" : "undid something";
        case "redo": return da ? "tog det tilbage igen" : "brought it back again";
        case "back": return da ? "gik tilbage til et tidligere sted" : "went back to an earlier place";
        case "choose": return da ? "traf et valg" : "made a choice";
        case "room": return da ? "gav plads til begge idéer" : "made room for both ideas";
        case "bring": return da ? "hentede noget fra en idé" : "brought something over from an idea";
        case "again": return da ? "fik noget tilbage" : "got something back";
        case "keep": return da ? `beholdt idéen ${q(d.name)}` : `kept the idea ${q(d.name)}`;
        case "off": return da ? "slukkede for en ændring" : "switched a change off";
        case "on": return da ? "tændte for en ændring igen" : "switched a change back on";
      }
    }
  }
}

/** The few most telling facts of a step, in one line. */
export function sayFacts(facts: Fact[], lang: Lang, most = 3): string {
  const da = lang === "da", and = da ? "og" : "and";
  // Undoing as you go is part of making something; it only needs saying when nothing else happened.
  const telling = facts.filter((f) => !(f.k === "did" && (f.did.k === "undo" || f.did.k === "redo")));
  const short = telling.length ? telling : facts.slice(0, 1);
  // Where it was is said once, after the last thing in the same place: "changed 15 to 25 and -15 to -25 in Crab".
  const said: { words: string; at?: string; value?: boolean }[] = [];
  let told = 0;
  for (let i = 0; i < short.length && said.length < most; i++) {
    const f = short[i];
    const same = f.k === "new" || f.k === "gone" ? short.filter((g) => g.k === f.k && g.what === f.what && g.in === f.in && !g.back === !f.back) : [f];
    if (same[0] !== f) continue;
    told += same.length;
    if ((f.k === "new" || f.k === "gone") && same.length > 1) {
      const names = same.slice(0, 4).map((g) => (g as { name: string }).name), rest = same.length - names.length;
      const which = rest ? `${names.join(", ")} ${and} ${rest} ${da ? "mere" : "more"}` : list(names, and);
      const back = f.k === "new" && f.back;
      said.push({ words: `${back ? (da ? "fik" : "got the") : f.k === "new" ? (da ? "lavede" : "made the") : da ? "fjernede" : "took away the"} ${MANY[lang][f.what]} ${which}${back ? (da ? " tilbage" : " back") : ""}`, at: f.in });
    } else if (f.k === "did" || f.k === "renamed" || f.k === "stayed") said.push({ words: sayFact(f, lang) });
    else {
      const words = sayFact({ ...f, in: "" }, lang), last = said.at(-1), value = f.k === "value";
      said.push({ words: value && last?.value && last.at === f.in ? words.slice(words.indexOf(" ") + 1) : words, at: f.in, value });
    }
  }
  const whole = said.map((s, i) => (s.at && said[i + 1]?.at !== s.at ? `${s.words} ${inPlace(s.at, lang)}` : s.words));
  const more = short.length - told;
  return more > 0 ? `${whole.join(", ")} ${da ? `og ${more} ting mere` : `and ${more} more ${more === 1 ? "thing" : "things"}`}` : list(whole, and);
}

export const upper = (s: string): string => s.slice(0, 1).toUpperCase() + s.slice(1);
