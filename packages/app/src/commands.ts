// The terminal side, for when a kid is ready for it. It answers to its own plain words, and to
// the words grown-up developers use, so that what is learned here still works later on.
import * as fs from "node:fs";
import * as path from "node:path";
import type { Seen } from "@git4kids/core";
import type { Act, ChoiceView, Entry, Hit, LaneInfo, Maker, Overview, Part, Step } from "@git4kids/desk/types";
import { sayFacts, upper } from "@git4kids/desk/words";
import type { Home } from "./home.ts";

const HELP = {
  en: `git4kids

  g4k                     open git4kids in the browser
  g4k start               make this folder a project
  g4k status              what is going on here
  g4k log                 what has happened, newest first
  g4k note "..."          write something in the logbook
  g4k undo, g4k redo      take back your latest change, or bring it back
  g4k show 12             what happened in step 12
  g4k off 12, g4k on 12   switch just step 12 off, or on again
  g4k back 12             go back to how it was after step 12
  g4k try "flying cat"    try an idea (it gets a folder of its own)
  g4k keep, g4k aside     keep an idea, or put it away
  g4k tries               all ideas
  g4k bring 3 --from "flying cat"   bring one step over from an idea
  g4k who game.py         who wrote each line
  g4k find gravity        look through everything there has ever been
  g4k star "It works"     give this moment a name
  g4k choices             where two people wanted different things
  g4k pack                one file with everything in it, for a friend or a USB stick
  g4k take game.g4k       put such a file together with yours
  g4k git                 turn the project into a Git repository

The words from Git work too: init, commit -m, branch, switch, merge, revert, reset,
cherry-pick, stash, tag, blame, diff, clone.`,
  da: `git4kids

  g4k                     åbn git4kids i browseren
  g4k start               gør denne mappe til et projekt
  g4k status              hvad sker der her
  g4k log                 hvad er der sket, nyeste først
  g4k note "..."          skriv noget i logbogen
  g4k undo, g4k redo      fortryd din seneste ændring, eller tag den tilbage
  g4k show 12             hvad skete der i trin 12
  g4k off 12, g4k on 12   sluk kun for trin 12, eller tænd igen
  g4k back 12             gå tilbage til sådan som det var efter trin 12
  g4k try "flyvende kat"  prøv en idé (den får sin egen mappe)
  g4k keep, g4k aside     behold en idé, eller læg den væk
  g4k tries               alle idéer
  g4k bring 3 --from "flyvende kat"   hent et enkelt trin fra en idé
  g4k who spil.py         hvem har skrevet hver linje
  g4k find tyngdekraft    søg i alt hvad der nogensinde har været
  g4k star "Det virker"   giv dette øjeblik et navn
  g4k choices             steder hvor to ville noget forskelligt
  g4k pack                én fil med det hele, til en ven eller et USB-stik
  g4k take spil.g4k       sæt sådan en fil sammen med din
  g4k git                 lav projektet om til et Git-repository

Ordene fra Git virker også: init, commit -m, branch, switch, merge, revert, reset,
cherry-pick, stash, tag, blame, diff, clone.`,
};

/** What Git calls it, and what it is here. */
const GIT: Record<string, string> = { init: "start", commit: "save", st: "status", merge: "keep", revert: "off", reset: "back", restore: "back", "cherry-pick": "bring", tag: "star", blame: "who", annotate: "who", diff: "show", clone: "take", pull: "take", grep: "find", bundle: "pack", export: "pack", branch: "tries", branches: "tries", add: "saved", stash: "saved", push: "saved", fetch: "saved", rebase: "saved", "--help": "help", "-h": "help" };

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (n: number, s: string) => (color ? `\u001b[${n}m${s}\u001b[0m` : s);

class Say extends Error {}

export async function command(argv: string[], at: string, home: Home): Promise<number> {
  const da = home.settings.lang === "da";
  const t = (en: string, dk: string) => (da ? dk : en);
  const ask = async <T>(method: string, url: string, body?: unknown): Promise<T> => {
    const raw = body instanceof Uint8Array;
    const r = await fetch(`${at}/api/${url}`, { method, headers: { "x-git4kids": "1" }, ...(body === undefined ? {} : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) });
    if (!r.ok) throw new Say(((await r.json().catch(() => ({}))) as { oops?: string }).oops ?? `${r.status}`);
    return (r.headers.get("content-type")?.startsWith("application/json") ? await r.json() : new Uint8Array(await r.arrayBuffer())) as T;
  };
  const words = argv.slice(1).filter((a, i, all) => !a.startsWith("-") && !/^--?(from|m|message)$/.test(all[i - 1] ?? ""));
  const flag = (...names: string[]) => { const i = argv.findIndex((a) => names.includes(a)); return i < 0 ? undefined : argv[i + 1] ?? ""; };

  let word = argv[0].toLowerCase();
  // `git switch -c name` and `git checkout -b name` begin something new; so does `git branch name`.
  if (["switch", "checkout"].includes(word)) word = flag("-b", "-c") !== undefined ? "try" : "go";
  else if (word === "branch" && words.length) word = "try";
  else word = GIT[word] ?? word;

  try {
    if (word === "help") { console.log(HELP[da ? "da" : "en"]); return 0; }
    if (word === "start") {
      const dir = path.resolve(words[0] ?? ".");
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      await ask("POST", "adopt", { dir });
      console.log(t(`${path.basename(dir)} is a project now. Everything you save in it is kept, by itself.`, `${path.basename(dir)} er et projekt nu. Alt hvad du gemmer i mappen, bliver husket helt af sig selv.`));
      return 0;
    }
    if (word === "take" && words[0]) {
      const r = await ask<{ id: string; news?: number }>("POST", `take?name=${encodeURIComponent(path.basename(words[0]))}`, new Uint8Array(fs.readFileSync(words[0])));
      const { dir } = await ask<{ dir: string }>("GET", `p/${r.id}/where`);
      console.log(t(`It is in ${dir} now.`, `Det ligger i ${dir} nu.`));
      return 0;
    }

    // Everything else is about the project this folder belongs to.
    let here: { id: string; lane: string } | null = null, deep = 0;
    const cwd = fs.realpathSync(process.cwd());
    for (const [id, lanes] of Object.entries(home.folders())) for (const [lane, f] of Object.entries(lanes)) {
      let dir = f.dir;
      try { dir = fs.realpathSync(f.dir); } catch { continue; }
      if ((cwd === dir || cwd.startsWith(dir + path.sep)) && dir.length > deep) { here = { id, lane }; deep = dir.length; }
    }
    if (!here) throw new Say(t("This folder is not a project yet. Write g4k start to make it one.", "Denne mappe er ikke et projekt endnu. Skriv g4k start for at gøre den til et."));
    const { id, lane } = here;
    const p = `p/${id}`, q = `lane=${encodeURIComponent(lane)}`;
    const act = (a: Act) => ask<{ lane?: string }>("POST", `${p}/act?${q}`, a);
    // The first thing any command does is keep what is in the folder.
    const view = async () => ask<Overview>("GET", `${p}?${q}`);
    await ask("POST", `${p}/look`);
    const story = await ask<Entry[]>("GET", `${p}/story?${q}`);
    const steps = story.flatMap((e) => (e.t === "step" ? [e.step] : []));
    const step = (w: string | undefined): Step => {
      const n = w === undefined || w === "HEAD" ? steps.length : /^HEAD~(\d+)$/.test(w) ? steps.length - Number(w.slice(5)) : Number(w);
      const s = steps[n - 1];
      if (!s) throw new Say(t(`There is no step ${w ?? ""}. Write g4k log to see them.`, `Der er ikke noget trin ${w ?? ""}. Skriv g4k log for at se dem.`));
      return s;
    };
    const laneBy = async (name: string | undefined): Promise<LaneInfo> => {
      const o = await view();
      const l = name ? o.lanes.find((x) => x.name.toLowerCase() === name.toLowerCase()) : lane !== "main" ? o.lane : o.lanes.filter((x) => x.id !== "main" && x.is === "open").length === 1 ? o.lanes.find((x) => x.id !== "main" && x.is === "open") : undefined;
      if (!l || l.id === "main") throw new Say(t("Which idea? Write g4k tries to see them.", "Hvilken idé? Skriv g4k tries for at se dem."));
      return l;
    };
    const time = (ms: number) => new Date(ms).toLocaleString(da ? "da-DK" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const line = (s: Step, n: number) => `${paint(33, String(n).padStart(4))}  ${s.off === "all" ? paint(2, `(${t("off", "slukket")}) `) : ""}${s.who} ${sayFacts(s.facts, da ? "da" : "en")}  ${paint(2, time(s.end))}`;
    const done = t("Done.", "Færdig.");

    switch (word) {
      case "status": {
        const o = await view();
        console.log(`${paint(1, o.info.name)}${lane === "main" ? "" : ` · ${t("idea", "idé")}: ${o.lane.name}`}`);
        console.log(t("Everything here is saved.", "Alt her er gemt."));
        if (steps.length) console.log(line(steps.at(-1)!, steps.length));
        const open = o.lanes.filter((l) => l.id !== "main" && l.is === "open");
        if (open.length) console.log(`${t("Ideas going on", "Idéer i gang")}: ${open.map((l) => l.name).join(", ")}`);
        if (o.choices) console.log(paint(33, t(`${o.choices} place(s) where two people wanted different things: g4k choices`, `${o.choices} sted(er) hvor to ville noget forskelligt: g4k choices`)));
        return 0;
      }
      case "log": {
        const rows: string[] = [];
        let n = 0;
        for (const e of story) {
          if (e.t === "step") rows.push(line(e.step, ++n));
          else if (e.t === "star") rows.push(paint(33, `   ★  ${e.star.name}`));
          else rows.push(paint(36, `   ✎  ${e.page.who}: ${(e.page.text ?? `(${e.page.kind})`).split("\n")[0]}`));
        }
        console.log(rows.reverse().join("\n") || t("Nothing has happened yet.", "Der er ikke sket noget endnu."));
        return 0;
      }
      case "save": case "saved": {
        const say = flag("-m", "--message", "-am");
        if (say) await act({ do: "page", page: { kind: "note", lane, text: say } });
        console.log(say ? t("Written in the logbook. Your work was saved already.", "Skrevet i logbogen. Dit arbejde var allerede gemt.") : t("Everything is saved already. It happens by itself.", "Alt er allerede gemt. Det sker helt af sig selv."));
        return 0;
      }
      case "note": if (!words.length) throw new Say('g4k note "..."'); await act({ do: "page", page: { kind: "note", lane, text: words.join(" ") } }); console.log(done); return 0;
      case "undo": case "redo": await act({ do: word, lane }); console.log(done); return 0;
      case "back": { const s = step(words[0]); await act({ do: "back", lane, moment: s.after }); console.log(t("Everything after that is switched off. It is still in the log.", "Alt derefter er slukket. Det står stadig i loggen.")); return 0; }
      case "off": case "on": { const s = step(words[0]); await act({ do: word, lane, changes: s.changes }); console.log(done); return 0; }
      case "show": {
        const s = step(words[0]);
        console.log(line(s, steps.indexOf(s) + 1));
        show(await ask<Part[]>("GET", `${p}/compare?${q}&from=${enc(s.before)}&to=${enc(s.after)}`));
        return 0;
      }
      case "try": {
        const name = flag("-b", "-c") ?? words.join(" ");
        if (!name) throw new Say('g4k try "..."');
        const r = await act({ do: "try", lane, name });
        const { dir } = await ask<{ dir: string }>("GET", `${p}/where?lane=${r.lane}`);
        console.log(t(`Try "${name}" in its own folder:\n  cd "${dir}"`, `Prøv "${name}" i sin egen mappe:\n  cd "${dir}"`));
        return 0;
      }
      case "go": {
        const o = await view();
        const l = o.lanes.find((x) => x.name.toLowerCase() === words.join(" ").toLowerCase());
        if (!l) throw new Say(t("Write g4k tries to see the ideas.", "Skriv g4k tries for at se idéerne."));
        const { dir } = await ask<{ dir: string | null }>("GET", `${p}/where?lane=${l.id}`);
        console.log(t(`Every idea has its own folder, so nothing needs switching:\n  cd "${dir}"`, `Hver idé har sin egen mappe, så du skal ikke skifte noget:\n  cd "${dir}"`));
        return 0;
      }
      case "tries": {
        const o = await view();
        for (const l of o.lanes) if (l.id !== "main") console.log(`  ${l.id === lane ? "*" : " "} ${l.name}  ${paint(2, `${{ open: t("going on", "i gang"), kept: t("kept", "beholdt"), aside: t("put away", "lagt væk") }[l.is]}`)}`);
        if (o.lanes.length === 1) console.log(t('No ideas yet. Try one with g4k try "..."', 'Ingen idéer endnu. Prøv en med g4k try "..."'));
        return 0;
      }
      case "keep": { const l = await laneBy(words.join(" ") || undefined); const like = argv.includes("--like");
        await act({ do: "keep", lane: l.id, like });
        console.log(t(`"${l.name}" is part of the project now.`, `"${l.name}" er en del af projektet nu.`));
        if (l.without && !like) console.log(t("What was made in the project since the idea began is still there. Undo, and write g4k keep --like, if the project should be just like the idea.", "Det der er lavet i projektet, siden ideen begyndte, er der stadig. Fortryd, og skriv g4k keep --like, hvis projektet skal være helt som ideen."));
        return 0; }
      case "aside": { const l = await laneBy(words.join(" ") || undefined); await act({ do: "aside", lane: l.id, why: flag("-m", "--message") }); console.log(t(`"${l.name}" is put away. It can always be picked up again.`, `"${l.name}" er lagt væk. Det kan altid tages frem igen.`)); return 0; }
      case "bring": {
        const from = await laneBy(flag("--from"));
        const theirs = (await ask<Entry[]>("GET", `${p}/story?lane=${from.id}`)).flatMap((e) => (e.t === "step" ? [e.step] : []));
        const s = theirs[Number(words[0]) - 1];
        if (!s) throw new Say(t("There is no such step in that idea.", "Det trin findes ikke i den idé."));
        await act({ do: "bring", from: from.id, into: lane, changes: s.changes });
        console.log(done);
        return 0;
      }
      case "who": {
        const o = await view(), name = words[0] ?? o.files.find((f) => f.kind === "text")?.name ?? "";
        const makers = await ask<Maker[]>("GET", `${p}/makers?${q}&name=${encodeURIComponent(name)}`);
        const text = new TextDecoder().decode(await ask<Uint8Array>("GET", `${p}/file?${q}&name=${encodeURIComponent(name)}`)).split(/\r?\n/);
        const wide = Math.max(...makers.map((m) => m.who.length), 1);
        makers.forEach((m, i) => console.log(`${paint(36, m.who.padEnd(wide))}  ${paint(2, time(m.when))}  ${text[i] ?? ""}`));
        return 0;
      }
      case "find": {
        const hits = await ask<Hit[]>("GET", `${p}/find?${q}&q=${encodeURIComponent(words.join(" "))}`);
        const view0 = await view();
        for (const h of hits) { const n = h.lane ? 0 : steps.findIndex((s) => s.id === h.step) + 1; console.log(`${paint(33, n ? String(n).padStart(4) : "   ✎")}  ${h.who}  ${h.text}${h.lane ? paint(2, ` (${h.lane === "main" ? t("in the project", "i projektet") : `${t("in the idea", "i ideen")} ${view0.lanes.find((l) => l.id === h.lane)?.name}`})`) : ""}${h.still ? "" : paint(2, ` (${t("taken away since", "fjernet siden")})`)}`); }
        if (!hits.length) console.log(t("Nothing like that has ever been here.", "Sådan noget har aldrig været her."));
        return 0;
      }
      case "star": await act({ do: "star", lane, name: words.join(" ") || "★" }); console.log(done); return 0;
      case "choices": {
        const list = await ask<ChoiceView[]>("GET", `${p}/choices?${q}`);
        const pick = /^\d+$/.test(words[0] ?? "") ? [Number(words[0]), Number(words[1])] : null;
        if (pick) {
          const c = list[pick[0] - 1];
          if (!c?.options[pick[1] - 1]) throw new Say("g4k choices 1 2");
          await act({ do: "choose", lane, choice: c.id, pick: pick[1] - 1 });
          console.log(done);
          return 0;
        }
        list.forEach((c, i) => {
          console.log(paint(1, `${i + 1}. ${c.in}`));
          c.options.forEach((o, k) => console.log(`   ${k + 1}) ${o.who}${k === c.now ? ` (${t("used now", "bruges nu")})` : ""}\n${(o.rows ? o.rows.map((r) => `${r.m} ${r.t}`).join("\n") : o.script ?? o.value ?? "").replace(/^/gm, "        ")}`));
        });
        console.log(list.length ? t("Pick with g4k choices 1 2 (choice 1, option 2). The project works either way.", "Vælg med g4k choices 1 2 (valg 1, mulighed 2). Projektet virker uanset hvad.") : t("Nothing to choose.", "Der er ikke noget at vælge."));
        return 0;
      }
      case "pack": case "git": {
        const o = await view(), name = o.info.name.replace(/[<>:"/\\|?*]/g, "");
        const data = await ask<Uint8Array>("GET", `${p}/export?${q}&as=${word === "pack" ? "pile" : "git"}`);
        const file = path.resolve(home.projects, word === "pack" ? `${name}.g4k` : `${name} (git).zip`);
        fs.writeFileSync(file, data);
        console.log(file);
        return 0;
      }
    }
    throw new Say(t(`I do not know "${argv[0]}". Write g4k help.`, `Jeg kender ikke "${argv[0]}". Skriv g4k help.`));
  } catch (e) {
    if (!(e instanceof Say)) throw e;
    console.error(upper(e.message));
    return 1;
  }
}

const enc = (s: Seen): string => encodeURIComponent(JSON.stringify(s));

function show(parts: Part[]): void {
  const mark = (m: string, s: string) => (m === "+" ? paint(32, `+ ${s}`) : m === "-" ? paint(31, `- ${s}`) : `  ${s}`);
  for (const p of parts) {
    if (p.k === "code") {
      console.log(paint(1, p.in));
      const near = new Set<number>();
      p.rows.forEach((r, i) => { if (r.m !== " ") for (let k = i - 2; k <= i + 2; k++) near.add(k); });
      let gap = false;
      p.rows.forEach((r, i) => { if (near.has(i)) { console.log(mark(r.m, r.t)); gap = false; } else if (!gap) { console.log(paint(2, "  …")); gap = true; } });
    } else if (p.k === "script") {
      console.log(paint(1, p.in));
      for (const l of p.both.split("\n")) { const m = /^(\s*)([+-]) (.*)$/.exec(l); console.log(m ? mark(m[2], m[1] + m[3]) : mark(p.is === "new" ? "+" : p.is === "gone" ? "-" : " ", l)); }
    } else console.log(paint(1, `${"in" in p ? `${p.in} ` : ""}${"name" in p ? p.name : ""}`), "is" in p ? p.is : "");
  }
}
