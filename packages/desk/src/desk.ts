// One project, as the screens see it. Nothing in here knows whether it runs on a
// kid's own computer or on a hub: that is decided by whoever calls it.
import { MAIN, ROOT, findIn, hashOf, laneOf, makersOf, momentAfter, sharesOf, stepsOf, storyOf } from "@git4kids/core";
import type { Files, OpenChoice, Project, Seen, Shown } from "@git4kids/core";
import { compare, scriptsAsText } from "@git4kids/core/compare";
import type { Act, Card, ChoiceOptionView, ChoiceView, FileInfo, LaneInfo, Overview, SaveReply } from "./types.ts";

/** Something the person can do something about, said plainly. */
export class Oops extends Error {
  status: number;
  constructor(say: string, status = 400) { super(say); this.status = status; }
}

const cached = <T>(p: Project, store: WeakMap<Project, Map<string, { key: string; val: T }>>, name: string, key: string, make: () => T): T => {
  let m = store.get(p);
  if (!m) store.set(p, (m = new Map()));
  const old = m.get(name);
  if (old?.key === key) return old.val;
  const val = make();
  m.set(name, { key, val });
  return val;
};
const stories = new WeakMap<Project, Map<string, { key: string; val: ReturnType<typeof storyOf> }>>();
const momentKey = (s: Seen): string => Object.keys(s).sort().map((k) => `${k}:${s[k]}`).join();

export function filesOf(shown: Shown): FileInfo[] {
  return (shown.things.get(ROOT)?.kids.files ?? []).map((id) => {
    const f = shown.things.get(id)!;
    return { name: String(f.props.name), kind: f.kind, size: f.kids.lines?.length ?? f.kids.targets?.length ?? f.kids.scripts?.length ?? 0 };
  });
}

export function laneInfo(p: Project, id: string): LaneInfo {
  const l = p.lane(id);
  if (id === MAIN) return { ...l, extra: 0 };
  let extra = 0;
  const off = p.view(id).off;
  for (const c of p.view(id).changes) if (laneOf(c.stream) === id && !off.has(c.id)) extra++;
  const { steps } = p.wentWithout(id), gone = new Set(steps.map((c) => c.id));
  const without = gone.size ? story(p, l.on ?? MAIN).filter((e) => e.t === "step" && e.step.changes.some((c) => gone.has(c))).length : 0;
  return { ...l, extra, ...(without ? { without } : {}) };
}

export function overview(p: Project, lane: string, who: string): Overview {
  if (!p.lanes.has(lane)) throw new Oops("That idea is not here", 404);
  const shown = p.shown(lane), view = p.view(lane), last = view.changes.at(-1);
  return {
    info: p.info,
    lane: laneInfo(p, lane),
    lanes: [...p.lanes.keys()].map((l) => laneInfo(p, l)).sort((a, b) => (a.id === MAIN ? -1 : b.id === MAIN ? 1 : a.when - b.when)),
    moment: view.seen,
    files: filesOf(shown),
    canUndo: p.canUndo(lane, who),
    canRedo: !!p.undone(lane, who),
    choices: ownChoices(p, lane).filter((c) => !c.small).length,
    small: ownChoices(p, lane).filter((c) => c.small).length,
    people: sharesOf(p, lane),
    last: last ? { who: last.who, when: last.when } : null,
    steps: story(p, lane).filter((e) => e.t === "step").length,
    problems: p.problems.slice(-20),
  };
}

export function card(p: Project): Card {
  const view = p.view(MAIN);
  const pages = [...p.pages.values()].filter((x) => !x.removed);
  return {
    id: p.info.id, name: p.info.name, kind: p.info.kind, color: p.info.color,
    last: Math.max(view.changes.at(-1)?.when ?? 0, ...pages.map((x) => x.when)),
    people: [...new Set([...Object.keys(sharesOf(p)), ...pages.map((x) => x.who)])].filter(Boolean).slice(0, 8),
    choices: p.choices(MAIN).filter((c) => !c.small).length,
    steps: story(p, MAIN).filter((e) => e.t === "step").length,
  };
}

export function story(p: Project, lane: string): ReturnType<typeof storyOf> {
  const key = `${momentKey(p.view(lane).seen)}|${p.pagesRev}`;
  return cached(p, stories, lane, key, () => storyOf(p, lane));
}

export const parts = (p: Project, lane: string, from: Seen, to: Seen, locale: string) => compare(p.shownAt(lane, from), p.shownAt(lane, to), locale);

// -------------------------------------------------------------------- choices

/** A try-out does not bother anybody with choices that belong to the project it was built on. */
function ownChoices(p: Project, lane: string): OpenChoice[] {
  const on = p.lane(lane).on, all = p.shown(lane).choices;
  if (lane === MAIN || !on) return all;
  const below = new Set(p.shown(on).choices.map((c) => c.id));
  return all.filter((c) => !below.has(c.id));
}

/** Each choice with its options drawn out: not "a or b?" but what each would really give. */
export function choices(p: Project, lane: string, locale: string): ChoiceView[] {
  const shown = p.shown(lane);
  return ownChoices(p, lane).map((c) => ({
    id: c.id, kind: c.kind, small: !!c.small, key: c.key, now: c.now,
    in: homeName(shown, c.thing),
    options: c.options.map((o, i) => ({ who: o.who, when: o.when, ...picture(p, lane, shown, c, i, locale) })),
  }));
}

function homeName(shown: Shown, id: string): string {
  for (let n = shown.state.nodes.get(id), hops = 0; n && hops < 5000; hops++, n = shown.state.nodes.get(n.parent)) {
    if (n.kind === "sprite" || n.kind === "stage" || n.parent === ROOT) return String(n.now.get("name")?.at(-1)?.val ?? "");
  }
  return "";
}

function picture(p: Project, lane: string, shown: Shown, c: OpenChoice, i: number, locale: string): Omit<ChoiceOptionView, "who" | "when"> {
  const o = c.options[i];
  if (c.kind === "picture") {
    const pic = o.value as { blob?: string; dataFormat?: string } | null;
    const type = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", wav: "audio/wav", mp3: "audio/mpeg" }[pic?.dataFormat ?? ""] ?? "application/octet-stream";
    return pic?.blob ? { media: { blob: pic.blob, type } } : {};
  }
  const then = p.imagine(lane, c.picks[i]);
  const node = shown.state.nodes.get(c.thing);
  let script: string | undefined, file: string | undefined;
  for (let n = node, hops = 0; n && hops < 5000; hops++, n = shown.state.nodes.get(n.parent)) {
    if (n.kind === "script") script = n.id;
    if (n.parent === ROOT) file = n.id;
  }
  const f = file ? then.things.get(file) : undefined;
  if (f?.kind === "scratch" && script) {
    // A tidied script may live under another name; fall back to the one that holds the block.
    const texts = scriptsAsText(f, then.things, locale);
    const t = texts.get(script)?.text;
    if (t) return { script: t };
  }
  if (f?.kind === "text") {
    const lines = (f.kids.lines ?? []).map((id) => then.things.get(id)!);
    const mine = new Set(c.picks.flat().flatMap((op) => (op.o === "del" || op.o === "back" ? op.ids : op.o === "set" ? [op.id] : [])));
    const hit = lines.map((l, k) => (mine.has(l.id) ? k : -1)).filter((k) => k >= 0);
    const anchor = hit.length ? hit : [Math.max(0, neighbour(shown, c.thing, lines.map((l) => l.id)))];
    const from = Math.max(0, anchor[0] - 2), to = Math.min(lines.length, anchor.at(-1)! + 3);
    return { rows: lines.slice(from, to).map((l) => ({ m: mine.has(l.id) ? "+" : " ", t: `${l.props.i}${l.props.t}` })) };
  }
  const v = o.value;
  return { value: typeof v === "string" || typeof v === "number" ? String(v) : JSON.stringify(v) };
}

/** Where a line that is not on show would have been. */
function neighbour(shown: Shown, id: string, on: string[]): number {
  const node = shown.state.nodes.get(id), list = node && shown.state.listOf(node);
  if (!list) return 0;
  for (let i = list.indexOf(id) - 1; i >= 0; i--) { const k = on.indexOf(list[i]); if (k >= 0) return k; }
  return 0;
}

// --------------------------------------------------------------------- saving

/** `again`: an editor hands something over without knowing whether an earlier save of it got here.
 *  Then it may have grown from any of that person's own saves since, and the closest one is used. */
export function save(p: Project, lane: string, files: Files, who: string, base: Seen | undefined, when?: number, again = false, mine = false): SaveReply {
  const since = base && again ? p.view(lane).changes.filter((c) => c.who === who && c.file && laneOf(c.stream) === lane && (base[c.stream] ?? 0) < c.n).slice(-60).map(momentAfter) : [];
  const r = p.save(lane, files, { who, base: since.length ? [base!, ...since] : base, when, mine });
  // New work in an idea that had been kept or put away: then it is not finished after all.
  if (r.is === "saved") p.wake(who, lane);
  return { is: r.is, moment: r.moment, woven: r.is === "saved" ? r.woven : base !== undefined && momentKey(base) !== momentKey(p.view(lane).seen) };
}

const clean = (s: string, most = 80): string => s.replace(/\s+/g, " ").trim().slice(0, most);

/** Names of files that would be trouble on somebody's computer are turned into ones that are not. */
export function safeName(name: string): string {
  const parts = name.replace(/\\/g, "/").split("/").map((x) => x.replace(/[<>:"|?*\u0000-\u001f]/g, "").replace(/[. ]+$/g, "").trim()).filter((x) => x && x !== "." && x !== ".." && x.toLowerCase() !== ".git");
  return parts.map((x) => (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x) ? `_${x}` : x)).join("/").slice(0, 200) || "file";
}

export function act(p: Project, who: string, a: Act, when = Date.now()): { lane?: string; page?: string; star?: string } {
  const lane = a.do === "bring" ? a.into : a.do !== "keep" && a.do !== "aside" && "lane" in a && a.lane !== MAIN ? a.lane : null;
  if (!lane || !p.lanes.has(lane)) return carryOut(p, who, a, when);
  const before = p.view(lane).seen, r = carryOut(p, who, a, when);
  if (momentKey(before) !== momentKey(p.view(lane).seen)) p.wake(who, lane);
  return r;
}

function carryOut(p: Project, who: string, a: Act, when: number): { lane?: string; page?: string; star?: string } {
  switch (a.do) {
    case "undo": case "redo": case "back": case "off": case "on": {
      const before = p.keptIn(a.lane);
      if (a.do === "undo") p.undo(a.lane, who, when);
      else if (a.do === "redo") p.redo(a.lane, who, when);
      else if (a.do === "back") p.goBack(a.lane, who, a.moment, when);
      else if ("changes" in a) (a.do === "off" ? p.switchOff(a.lane, who, a.changes, when) : p.switchOn(a.lane, who, a.changes, when));
      p.followSwitches(who, a.lane, before);
      return {};
    }
    case "try": return { lane: p.tryOut(who, clean(a.name) || "?", a.lane, when).id };
    case "keep": case "aside": {
      const l = p.lane(a.lane);
      if (a.do === "keep") p.keepTryOut(who, a.lane, when, a.like); else p.setAside(who, a.lane);
      if (a.why?.trim()) p.addPage({ kind: "decision", who, lane: l.on ?? MAIN, ask: l.name, text: a.why.trim(), about: { lane: a.lane, chose: a.do === "keep" ? "kept" : "aside" }, when });
      return { lane: l.on ?? MAIN };
    }
    case "reopen": p.reopen(who, a.lane); return { lane: a.lane };
    case "name-lane": p.renameLane(who, a.lane, clean(a.name) || "?"); return {};
    case "bring": p.bring(who, a.into, a.from, a.changes, when); return { lane: a.into };
    case "choose": if (!p.choose(a.lane, who, a.choice, a.pick, when)) throw new Oops("That choice has already been made", 409); return {};
    case "star": return { star: p.addStar({ name: clean(a.name) || "★", lane: a.lane, moment: a.moment ?? p.view(a.lane).seen, who, when }).id };
    case "unstar": { const s = p.stars.get(a.star); if (s) p.addStar({ ...s, removed: true }); return {}; }
    case "page": {
      const old = a.page.id ? p.pages.get(a.page.id) : undefined;
      const data = a.data ? new Uint8Array(Buffer.from(a.data, "base64")) : undefined;
      if (data && data.length > 60_000_000) throw new Oops("That is too big for a page", 413);
      // Whoever wrote a page keeps being the one who wrote it, and nobody puts words in a teacher's or a friend's mouth.
      if (old && (old.kind === "tip" || old.kind === "feedback") && old.who !== who && a.page.text !== undefined && a.page.text !== old.text) throw new Oops("Only the one who wrote it can change it", 403);
      const page = p.addPage({ ...old, ...a.page, who: old?.who ?? who, when: old?.when ?? when, moment: old ? old.moment : a.page.moment ?? p.view(a.page.lane).seen }, data, who);
      return { page: page.id };
    }
    case "page-gone": p.removePage(who, a.page); return {};
    case "page-back": {
      const now = p.pages.get(a.page), then = p.versions.get(a.page)?.find((v) => v.at === a.at);
      if (!now || !then) throw new Oops("That page is not here", 404);
      if ((now.kind === "tip" || now.kind === "feedback") && now.who !== who && then.page.text !== now.text) throw new Oops("Only the one who wrote it can change it", 403);
      p.pageAgain(who, a.page, a.at);
      return { page: a.page };
    }
    case "bring-back": p.bringBack(a.lane, who, a.change, when); return {};
    case "again": p.again(a.lane, who, a.change, a.thing, when); return {};
    case "info": p.setInfo(who, { ...p.info, ...a.info, name: a.info.name === undefined ? p.info.name : clean(a.info.name) || p.info.name }); return {};
    case "file-gone": { p.save(a.lane, without(p.filesAt(a.lane), a.name), { who, base: p.view(a.lane).seen, whole: true, when }); return {}; }
    case "file-name": {
      // "my game" means "my game.py": without its ending no program knows what it is any more.
      const files = p.filesAt(a.lane), end = /\.[^.\/]+$/.exec(a.name)?.[0] ?? "", to = safeName(/\.[a-z0-9]{1,8}$/i.test(a.to.trim()) ? a.to : `${a.to.trim()}${end}`);
      if (files.has(to)) throw new Oops("There is already a file with that name", 409);
      p.save(a.lane, new Map([...files].map(([n, b]) => [n === a.name ? to : n, b])), { who, base: p.view(a.lane).seen, whole: true, when });
      return {};
    }
  }
}
const without = (f: Files, name: string): Files => new Map([...f].filter(([n]) => n !== name));

export { MAIN, findIn, hashOf, makersOf, stepsOf };
