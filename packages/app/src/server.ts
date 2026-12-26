// The program that runs on a kid's own computer. It only answers this computer, and it
// needs neither an account nor the internet.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { MAIN } from "@git4kids/core";
import type { Files } from "@git4kids/core";
import { looksLikePile } from "@git4kids/core/node";
import { Oops, safeName } from "@git4kids/desk";
import { answer, json, readJson } from "@git4kids/desk/http";
import type { Reply } from "@git4kids/desk/http";
import { bodyOf, send, sendPage, sendTrouble } from "@git4kids/desk/serve";
import { chaptersFor, starter } from "@git4kids/desk/starters";
import type { Hello } from "@git4kids/desk/types";
import { Shelf, colorFor } from "./shelf.ts";
import type { News } from "./shelf.ts";
import { clubOf, fetchFrom, hubEar, hubNews, joinAgain, joinHub, leaveHub, onHub, shareWith, shared, syncAll } from "./hub.ts";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const KINDS = ["scratch", "blocks", "web", "code"];

export interface Running { port: number; close: () => Promise<void> }

export async function serve(shelf: Shelf, port = 0, every = 1000): Promise<Running> {
  const { home } = shelf;
  const listeners = new Set<http.ServerResponse>();
  shelf.tell = (n: News) => { for (const l of listeners) l.write(`data: ${JSON.stringify(n)}\n\n`); };
  hubEar.tell = () => shelf.tell({ project: "", what: "hello" });
  let mine = 0;

  const hello = (): Hello => ({
    place: "here", who: home.settings.who, people: home.settings.people, lang: home.settings.lang,
    folder: home.projects, second: home.settings.second, downloads: home.settings.downloads,
    hub: home.settings.hub ? { url: home.settings.hub.url, name: home.settings.hub.name, code: !!home.settings.hub.code } : null,
    warnings: [...shelf.warnings, ...hubNews()],
  });

  /** A project made out of one file. */
  const ofItsOwn = (name: string, bytes: Uint8Array) => {
    const kind = /\.sb3$/i.test(name) ? "scratch" : /\.(blocks|blockly)$/i.test(name) ? "blocks" : /\.html?$/i.test(name) ? "web" : "code";
    const p = shelf.create(home.settings.who || "?", name.replace(/\.[^.]*$/, "").replace(/\s*\(\d+\)$/, "").slice(0, 60), kind, colorFor(name + shelf.projects.size), new Map([[name, bytes]]), chaptersFor(home.settings.lang));
    shelf.after(p.info.id);
    return p;
  };

  async function api(req: http.IncomingMessage, url: URL): Promise<Reply> {
    const parts = url.pathname.split("/").slice(2).map(decodeURIComponent), method = req.method ?? "GET";
    const body = method === "GET" ? new Uint8Array() : await bodyOf(req);
    const who = home.settings.who || "?";
    switch (`${method} ${parts[0]}`) {
      case "GET hello": return json(hello());
      case "POST hello": {
        const a = readJson<Partial<Hello>>(body);
        const was = home.settings.second;
        if (a.second && !existsSync(path.resolve(a.second))) throw new Oops("There is no such folder");
        const name = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 40);
        home.set({
          ...(a.who !== undefined ? { who: name(a.who), people: [...new Set([...(a.people ?? home.settings.people), name(a.who)])].map(name).filter((x) => x && !x.includes(" & ")).slice(0, 40) } : a.people ? { people: a.people.map(name).filter(Boolean) } : {}),
          ...(a.lang === "da" || a.lang === "en" ? { lang: a.lang } : {}),
          ...(a.second !== undefined ? { second: a.second ? path.resolve(a.second) : null } : {}),
          ...(a.downloads !== undefined ? { downloads: !!a.downloads } : {}),
        });
        if (home.settings.second !== was) {
          shelf.tend();
          if (home.settings.second && shelf.warnings.has("second")) {
            home.set({ second: was });
            shelf.tend();
            throw new Oops("Nothing could be written in that place");
          }
        }
        return json(hello());
      }
      case "GET places": return json(home.goodPlaces());
      case "GET cards": return json(shelf.cards());
      case "POST projects": {
        const a = readJson<{ name: string; kind: string; color?: string; empty?: boolean; files?: { name: string; data: string }[] }>(body);
        const kind = KINDS.includes(a.kind) ? a.kind : "code", lang = home.settings.lang;
        const name = a.name.replace(/\s+/g, " ").trim().slice(0, 60) || (lang === "da" ? "Mit projekt" : "My project");
        const files: Files = a.files?.length ? new Map(a.files.map((f) => [safeName(f.name), new Uint8Array(Buffer.from(f.data, "base64"))])) : a.empty ? new Map() : starter(kind, lang, name);
        const p = shelf.create(who, name, kind, a.color ?? colorFor(name + shelf.projects.size), files, chaptersFor(lang));
        shelf.after(p.info.id);
        return json({ id: p.info.id });
      }
      case "POST take": {
        // One door for anything a kid drops on the shelf: a friend's pile, or a Scratch file.
        const name = safeName(url.searchParams.get("name") ?? "file");
        if (looksLikePile(body)) { const r = shelf.take(body); return json({ id: r.project.info.id, news: r.news }); }
        const hit = shelf.belongsTo(name, body);
        if (hit?.sure) {
          const r = hit.project.save(hit.lane, new Map([[hit.name, body]]), { who });
          shelf.after(hit.project.info.id);
          return json({ id: hit.project.info.id, is: r.is, moment: r.moment, lane: hit.lane, name: hit.name });
        }
        return json({ id: ofItsOwn(name, body).info.id });
      }
      case "GET found": return json(shelf.found());
      case "POST found": {
        const a = readJson<{ id: string; what: "here" | "own" | "leave" }>(body);
        return json({ id: shelf.settle(a.id, a.what, ofItsOwn) });
      }
      case "POST shelf": {
        const { id, away } = readJson<{ id: string; away: boolean }>(body);
        shelf.putAway(id, away);
        return json({ ok: true });
      }
      case "POST adopt": {
        const { dir } = readJson<{ dir: string }>(body);
        return json({ id: shelf.adopt(who, dir).info.id });
      }
      case "POST hub": {
        const a = readJson<{ do: "join"; url: string; code: string; name: string; word: string; fresh?: boolean } | { do: "again"; word: string; code?: string } | { do: "leave" } | { do: "fetch"; id: string }>(body);
        if (a.do === "join") await joinHub(home, a.url, a.code, a.name, a.word, a.fresh, home.settings.lang);
        else if (a.do === "again") { await joinAgain(home, a.word, a.code); await syncAll(shelf); }
        else if (a.do === "fetch") await fetchFrom(shelf, a.id);
        else leaveHub(home);
        return json(hello());
      }
      case "GET hub": return json({ here: shared(home), there: await onHub(home).catch(() => []) });
      case "GET p": case "POST p": case "PUT p": {
        const p = shelf.get(parts[1]);
        if (!p) throw new Oops("That project is not on this computer", 404);
        if (method === "POST" && parts[2] === "folder") {
          const f = shelf.folderOf(parts[1], url.searchParams.get("lane") ?? MAIN);
          if (!f) throw new Oops("There is no folder for that", 404);
          openWith(f.dir);
          return json({ dir: f.dir });
        }
        if (method === "POST" && parts[2] === "look") { shelf.takeIn(p.info.id, true); return json({ ok: true }); }
        if (method === "GET" && parts[2] === "where") {
          const f = shelf.folderOf(parts[1], url.searchParams.get("lane") ?? MAIN);
          return json({ dir: f?.dir ?? null, trouble: f?.trouble ?? null, used: f?.inUse ?? false });
        }
        if (parts[2] === "club") return json(await clubOf(home, p, method, method === "GET" ? undefined : readJson(body)));
        if (method === "POST" && parts[2] === "share") { await shareWith(home, p); return json({ ok: true }); }
        // Anything saved from outside comes first, so it can never be overtaken by what happens here.
        // Before an idea is finished, what was saved in its folder a moment ago has to be in it.
        if (method !== "GET") shelf.takeIn(p.info.id, parts[2] === "act" && ["keep", "aside"].includes(readJson<{ do: string }>(body).do));
        const r = answer(p, who, { method, path: parts.slice(2), query: url.searchParams, body }, { write: true }, home.settings.lang);
        if (r) { if (method !== "GET") shelf.after(p.info.id); return r; }
      }
    }
    throw new Oops("There is nothing here", 404);
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        // Only this computer, and only our own pages: another website must not be able to reach in.
        const host = req.headers.host ?? "";
        if (host !== `127.0.0.1:${mine}` && host !== `localhost:${mine}`) { res.writeHead(421).end(); return; }
        const url = new URL(req.url ?? "/", `http://${host}`);
        if (!url.pathname.startsWith("/api/")) { sendPage(res, WEB, url.pathname); return; }
        const from = req.headers["sec-fetch-site"], origin = req.headers.origin;
        if ((from && from !== "same-origin" && from !== "none") || (origin && origin !== `http://${host}`) || (req.method !== "GET" && req.headers["x-git4kids"] !== "1")) throw new Oops("Not from here", 403);
        if (url.pathname === "/api/events") {
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" });
          res.write(": hello\n\n");
          listeners.add(res);
          req.on("close", () => listeners.delete(res));
          return;
        }
        send(res, await api(req, url));
      } catch (e) { sendTrouble(res, e); }
    })();
  });
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(port, "127.0.0.1", ok); });
  mine = (server.address() as { port: number }).port;

  let resting = false;
  const beat = setInterval(() => { if (!resting) { resting = true; try { shelf.tick(); } finally { resting = false; } } }, every);
  let syncing = false;
  const sync = setInterval(() => { if (!syncing && home.settings.hub) { syncing = true; void syncAll(shelf).finally(() => { syncing = false; }); } }, 5000);
  shelf.tick();
  return {
    port: mine,
    close: () => new Promise((done) => { clearInterval(beat); clearInterval(sync); for (const l of listeners) l.end(); shelf.tick(); shelf.close(); server.close(() => done()); server.closeAllConnections(); }),
  };
}

/** Opens a folder or an address the way the computer usually does. */
export function openWith(what: string): void {
  const [cmd, ...args] = process.platform === "darwin" ? ["open", what] : process.platform === "win32" ? (what.startsWith("http") ? ["rundll32", "url.dll,FileProtocolHandler", what] : ["explorer", what]) : ["xdg-open", what];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* then they open it themselves */ }
}
