// The questions a screen can ask about one project, and the answers.
import type { Project, Seen } from "@git4kids/core";
import { MAIN, findAnywhere, formatKind, likeness, makersOf, sameSeen } from "@git4kids/core";
import { packPile } from "@git4kids/core/node";
import { toGit, zipped } from "@git4kids/core/togit";
import { Oops, act, choices, filesOf, overview, parts, safeName, save, story } from "./desk.ts";
import type { Act } from "./types.ts";
import type { Lang } from "./words.ts";
import { sayFacts, upper } from "./words.ts";

export interface Ask {
  method: string;
  /** What comes after the project in the address. */
  path: string[];
  query: URLSearchParams;
  body: Uint8Array;
}
export interface Reply { status: number; type: string; body: Uint8Array | string; name?: string; keep?: boolean }

export const json = (v: unknown, status = 200): Reply => ({ status, type: "application/json", body: JSON.stringify(v) });
const bytes = (body: Uint8Array, type: string, more: Partial<Reply> = {}): Reply => ({ status: 200, type, body, ...more });

export function readSeen(s: string | null | undefined): Seen | undefined {
  if (!s) return undefined;
  let v: unknown;
  try { v = JSON.parse(s); } catch { v = null; }
  if (!v || typeof v !== "object" || Array.isArray(v) || Object.values(v).some((n) => !Number.isInteger(n) || n < 0)) throw new Oops("That moment does not make sense");
  return v as Seen;
}
export const readJson = <T>(b: Uint8Array): T => {
  try { return JSON.parse(new TextDecoder().decode(b)) as T; } catch { throw new Oops("That could not be read"); }
};

const TYPES: Record<string, string> = { sb3: "application/x.scratch.sb3", html: "text/plain; charset=utf-8", txt: "text/plain; charset=utf-8", py: "text/plain; charset=utf-8", js: "text/plain; charset=utf-8", css: "text/plain; charset=utf-8", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", gif: "image/gif" };
const typeOf = (name: string): string => TYPES[/\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ""] ?? "application/octet-stream";
const plainName = (s: string): string => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").trim().slice(0, 80) || "project";

/** "Game (3).sb3", "Game kopi.sb3", "Game FINAL.sb3": which of the project's files is this? */
export function whichFile(p: Project, lane: string, name: string, data: Uint8Array): string {
  const files = p.filesAt(lane);
  if (files.has(name)) return name;
  const bare = (s: string) => s.toLowerCase().replace(/\.[^.]*$/, "").replace(/\(\d+\)|\b(copy|kopi|final|ny|new|v?\d+)\b|[-_\s]+/g, "");
  const ext = (s: string) => /\.([^.]+)$/.exec(s)?.[1].toLowerCase() ?? "";
  let best = "", most = 0.3;
  for (const [n, b] of files) {
    if (ext(n) !== ext(name)) continue;
    const like = likeness(b, data, formatKind(n, b)) + (bare(n) === bare(name) ? 0.35 : 0);
    if (like > most) { best = n; most = like; }
  }
  return best || name;
}

/** Answers, or null when the question is not about the project itself. */
export function answer(p: Project, who: string, ask: Ask, can: { write: boolean; many?: boolean }, lang: Lang = "en"): Reply | null {
  // `many`: people come here from computers of their own, each with their own files.
  const { method, path, query: q } = ask;
  const lane = q.get("lane") ?? MAIN;
  if (!p.lanes.has(lane)) throw new Oops("That idea is not here", 404);
  const need = (k: string): string => { const v = q.get(k); if (v === null) throw new Oops(`Something is missing: ${k}`); return v; };
  if (method !== "GET" && !can.write) throw new Oops("You can look, but not change anything here", 403);
  const what = `${method} ${path[0] ?? ""}`;
  switch (what) {
    case "GET ": return json(overview(p, lane, who));
    case "GET files": return json(filesOf(p.shownAt(lane, readSeen(q.get("at")) ?? p.view(lane).seen)));
    case "GET story": return json(story(p, lane));
    case "GET file": {
      const name = need("name"), at = readSeen(q.get("at")), b = (!at || sameSeen(at, p.view(lane).seen) ? p.handOut(lane) : p.filesAt(lane, at)).get(name);
      if (!b) throw new Oops("That file is not there", 404);
      return bytes(b, typeOf(name), q.has("download") ? { name } : {});
    }
    case "PUT file": return json(save(p, lane, new Map([[safeName(need("name")), ask.body]]), who, readSeen(q.get("base")), Date.now(), q.has("again")));
    case "PUT drop": {
      const name = whichFile(p, lane, safeName(need("name")), ask.body);
      return json({ ...save(p, lane, new Map([[name, ask.body]]), who, undefined, Date.now(), false, can.many), name });
    }
    case "POST act": return json(act(p, who, readJson<Act>(ask.body)));
    case "GET compare": return json(parts(p, lane, need("from") === "project" ? p.view(p.lane(lane).on ?? MAIN).seen : readSeen(need("from"))!, readSeen(q.get("to")) ?? p.view(lane).seen, q.get("locale") ?? lang));
    case "GET choices": return json(choices(p, lane, q.get("locale") ?? lang));
    case "GET find": return json(findAnywhere(p, lane, need("q").slice(0, 200)));
    case "GET makers": return json(makersOf(p, lane, need("name")));
    case "GET blob": {
      const b = /^[0-9a-f]{64}$/.test(path[1] ?? "") ? p.store.blob(path[1]) : undefined;
      if (!b) throw new Oops("That picture or sound is not here yet", 404);
      const type = q.get("type") ?? "";
      return bytes(b, /^(image|audio|video)\/[\w.+-]+$/.test(type) ? type : "application/octet-stream", { keep: true });
    }
    case "GET export": return exported(p, lane, need("as"), lang);
  }
  return null;
}

function exported(p: Project, lane: string, as: string, lang: Lang): Reply {
  const name = plainName(p.info.name);
  if (as === "zip") return bytes(zipped(p.handOut(lane), name), "application/zip", { name: `${name}.zip` });
  if (as === "pile") return bytes(packPile(p.store.records(), p.store.blobs().map((h) => p.store.blob(h)!)), "application/octet-stream", { name: `${name}.g4k` });
  if (as === "git") {
    const files = toGit(p, { step: (s) => upper(sayFacts(s.facts, lang)), joined: (n) => (lang === "da" ? `Beholdt idéen ${n}` : `Kept the idea ${n}`), along: lang === "da" ? "Tog det nyeste fra projektet med" : "Brought along what is new in the project" });
    return bytes(zipped(files, name), "application/zip", { name: `${name} (git).zip` });
  }
  throw new Oops("That kind of file cannot be made");
}
