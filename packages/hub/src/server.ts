// The hub: a place for classes to work together and show things to each other. It speaks the same
// language as the program on a kid's own computer, which needs none of this.
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { MAIN, goodRecord, offering } from "@git4kids/core";
import type { Files, Lane, Project } from "@git4kids/core";
import { looksLikePile, openPile } from "@git4kids/core/node";
import { Oops, act, card, overview, safeName, story } from "@git4kids/desk";
import { answer, json, readJson } from "@git4kids/desk/http";
import type { Reply } from "@git4kids/desk/http";
import { bodyOf, send, sendPage, sendTrouble } from "@git4kids/desk/serve";
import { chaptersFor, starter } from "@git4kids/desk/starters";
import { diffFor, neededBlobs, newsFor, printOf, takeBlob, takeRecords } from "@git4kids/desk/sync";
import type { Card, Club, ClubAct, Hello, Room, RoomAct } from "@git4kids/desk/types";
import { People, looksPrivate } from "./people.ts";
import type { PersonRow, ProjectRow } from "./people.ts";
import { Piles, newProjectId } from "./piles.ts";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const KINDS = ["scratch", "blocks", "web", "code"];
const COLORS = ["red", "blue", "green", "yellow", "violet", "orange", "teal", "pink"];
const BIGGEST_PILE = 600_000_000;

export interface HubOptions { dir: string; second?: string; port?: number; host?: string; /** Behind something that speaks https and passes on who is calling. */ proxied?: boolean; /** Teachers need this word to start a class. */ invite?: string }
export interface HubRunning { port: number; people: People; piles: Piles; close: () => Promise<void> }

export async function serveHub(o: HubOptions): Promise<HubRunning> {
  const people = new People(path.join(o.dir, "hub.db")), piles = new Piles(o.dir, o.second);
  const listeners = new Map<http.ServerResponse, PersonRow>();

  // ------------------------------------------------------------- who may what

  const teaches = (p: PersonRow, row: ProjectRow): boolean => p.role === "teacher" && !!row.room && people.room(row.room)?.teacher === p.id;
  /** Members work on it, the teacher reads along, and the class sees what has been shown to it. */
  function allowed(p: PersonRow, id: string): { row: ProjectRow; member: boolean; teacher: boolean } {
    const row = /^[\w-]{4,64}$/.test(id) ? people.project(id) : undefined;
    if (row?.erased) throw new Oops("That project has been erased", 410);
    const member = !!row && people.isMember(id, p.id), teacher = !!row && teaches(p, row);
    if (!row || !(member || teacher || (row.shown && row.room === p.room && p.room))) throw new Oops("There is nothing here", 404);
    return { row, member, teacher };
  }
  const tell = (id: string): void => {
    const row = people.project(id);
    for (const [res, p] of listeners) if (row && (people.isMember(id, p.id) || teaches(p, row) || (row.shown && row.room === p.room))) res.write(`data: ${JSON.stringify({ project: id, what: "changed" })}\n\n`);
  };
  const cardOf = (id: string): Card => ({ ...card(piles.get(id)), shown: !!people.project(id)?.shown });
  const cardsOf = (ids: string[]): Card[] => ids.flatMap((id) => { try { return [cardOf(id)]; } catch (e) { console.error(id, e); return []; } }).sort((a, b) => b.last - a.last);

  const hello = (p: PersonRow | null, lang: string | null): Hello => ({ place: "hub", who: p?.name ?? "", people: [], lang: p?.lang ?? (lang === "en" ? "en" : "da"), ...(o.invite ? { invite: true } : {}), ...(p ? { role: p.role, rooms: people.roomsOf(p).map((r) => ({ id: r.id, name: r.name })) } : {}) });

  function begin(p: PersonRow, records: unknown, blobs: Uint8Array[] = []): Project {
    if (!Array.isArray(records) || !records.length || records.some((r) => typeof r !== "string" || !goodRecord(r))) throw new Oops("Something in there is not made by git4kids");
    const infos = (records as string[]).filter((r) => r.startsWith('{"t":"info"')).map((r) => (JSON.parse(r) as { info: { id: string } }).info.id);
    const id = infos[0];
    if (!id || infos.some((x) => x !== id) || !/^[\w-]{4,64}$/.test(id)) throw new Oops("This is not a git4kids project");
    const row = people.project(id);
    if (row?.erased) throw new Oops("That project has been erased", 410);
    if (row && !people.isMember(id, p.id)) throw new Oops("That project belongs to somebody else. Ask them to add you to it.", 403);
    if (row) {
      const got = piles.get(id);
      for (const b of blobs) got.store.add([], [b]);
      came(id, p, takeRecords(got, records));
      return got;
    }
    const made = piles.begin(id, records as string[], blobs);
    people.addProject(id, p);
    came(id, p, records as string[]);
    return made;
  }
  /** Who handed in what: a name inside a record is only what somebody's own computer said. */
  function came(project: string, p: PersonRow, records: string[]): void {
    if (records.length) people.together(() => { for (const r of records) people.run("INSERT INTO arrivals VALUES (?, ?, ?, ?)", project, printOf(r), p.id, Date.now()); });
  }

  // ------------------------------------------------------------------ classes

  function room(p: PersonRow, id: string): Room {
    const r = people.room(id);
    if (!r || (p.role === "teacher" ? r.teacher !== p.id : p.room !== id)) throw new Oops("There is nothing here", 404);
    const shown = cardsOf(people.all<{ id: string }>("SELECT id FROM projects WHERE room = ? AND shown = 1 AND erased = 0", id).map((x) => x.id));
    const out: Room = { id, name: r.name, teacher: people.person(r.teacher)!.name, shown };
    if (p.role !== "teacher") return out;
    const wrote = (pid: string, name: string): number => story(piles.get(pid), MAIN).reduce((m, e) => (e.t === "page" && e.page.kind !== "feedback" && e.page.kind !== "tip" && e.page.who.split(" & ").includes(name) ? Math.max(m, e.when) : m), 0);
    return {
      ...out, code: r.code, open: !!r.open,
      pupils: people.pupils(id).map((k) => { const ids = people.projectsOf(k.id), last = Math.max(0, ...ids.map((x) => wrote(x, k.name))); return { id: k.id, name: k.name, came: k.came, wrote: last || null, projects: cardsOf(ids) }; }),
      reports: people.all<{ id: string; project: string; page: string | null; person: string; why: string; at: number }>("SELECT * FROM reports WHERE room = ? AND done = 0 ORDER BY at", id).flatMap((x) => {
        const row = people.project(x.project);
        if (!row || row.erased) return [];
        const q = piles.get(x.project), page = x.page ? q.pages.get(x.page) : undefined;
        return [{ id: x.id, project: x.project, name: q.info.name, who: people.person(x.person)?.name ?? "?", why: x.why, at: x.at, ...(page ? { page: page.id, text: page.text } : {}) }];
      }),
    };
  }

  function roomAct(p: PersonRow, id: string, a: RoomAct): unknown {
    const r = people.room(id);
    if (!r || r.teacher !== p.id) throw new Oops("Only the teacher can do that", 403);
    if (a.do === "door") { people.run("UPDATE rooms SET open = ? WHERE id = ?", a.open ? 1 : 0, id); return room(p, id); }
    if (a.do === "handled") { people.run("UPDATE reports SET done = 1 WHERE id = ? AND room = ?", a.report, id); return room(p, id); }
    if (people.person(a.person)?.room !== id) throw new Oops("There is nothing here", 404);
    if (a.do === "word") return { word: people.freshWord(a.person, p.lang) };
    // The person goes; what they made with others stays with the others, and the teacher keeps the rest until it is erased.
    people.together(() => {
      for (const x of people.projectsOf(a.person)) if (people.members(x).length === 1) people.run("INSERT OR IGNORE INTO members VALUES (?, ?)", x, p.id);
      people.run("DELETE FROM reports WHERE person = ?", a.person);
      people.run("DELETE FROM people WHERE id = ?", a.person);
    });
    return room(p, id);
  }

  // --------------------------------------------------------- around a project

  function club(p: PersonRow, id: string): Club {
    const { row, member, teacher } = allowed(p, id), q = piles.get(id), who = people.members(id);
    const slim = (x: PersonRow) => ({ id: x.id, name: x.name });
    const from = q.info.from, home = from ? people.project(from.project) : undefined;
    let waiting = 0;
    if (member && from && home && !home.erased && home.room === row.room) {
      const was = piles.get(from.project), have = new Set(was.fingerprints());
      waiting = offering(q, was, { id: offerLane(id), name: "", on: MAIN, who: "", when: 0, is: "open" }).records.filter((r) => r.startsWith('{"t":"change"') && !have.has(printOf(r))).length;
    }
    return {
      shown: !!row.shown, member, teacher, members: who.map(slim),
      others: member && row.room ? people.pupils(row.room).filter((x) => !who.some((w) => w.id === x.id)).map(slim) : [],
      ...(from && home && !home.erased && home.room === row.room ? { from: { id: from.project, name: from.name, who: from.who, waiting } } : {}),
    };
  }
  const offerLane = (copy: string): string => `r${copy.replace(/\W/g, "").slice(0, 16)}`;

  function clubAct(p: PersonRow, id: string, a: ClubAct): unknown {
    const { row, member, teacher } = allowed(p, id), q = piles.get(id);
    const only = (ok: boolean) => { if (!ok) throw new Oops("You can look, but not change anything here", 403); };
    switch (a.do) {
      case "show": only(member); people.run("UPDATE projects SET shown = 1 WHERE id = ?", id); break;
      case "hide": only(member || teacher); tell(id); people.run("UPDATE projects SET shown = 0 WHERE id = ?", id); break;
      case "add": {
        only(member);
        if (!row.room || people.person(a.person)?.room !== row.room) throw new Oops("There is nothing here", 404);
        people.run("INSERT OR IGNORE INTO members VALUES (?, ?)", id, a.person);
        break;
      }
      case "leave":
        only(member);
        if (people.members(id).length === 1) throw new Oops("You are the only one working on it, so it cannot be left alone");
        people.run("DELETE FROM members WHERE project = ? AND person = ?", id, p.id);
        return { ok: true };
      case "remix": {
        const mine = newProjectId(), name = q.info.name, who = people.members(id).map((x) => x.name).join(" & ") || "?";
        const records = q.store.records().filter((r) => !r.startsWith('{"t":"info"'));
        const info = { t: "info", at: q.top + 1, by: `hub:${p.name}`, info: { ...q.info, id: mine, name: `${name} (${p.name})`.slice(0, 80), color: COLORS[(COLORS.indexOf(q.info.color) + 3) % COLORS.length], from: { project: id, who, name } } };
        piles.begin(mine, [JSON.stringify(info), ...records], q.store.blobs().map((h) => q.store.blob(h)!));
        people.addProject(mine, p);
        return { id: mine };
      }
      case "offer": {
        only(member);
        const from = q.info.from, home = from ? people.project(from.project) : undefined;
        if (!from || !home || home.erased || home.room !== row.room) throw new Oops("The first project is not here any more", 404);
        const to = piles.get(from.project), lane = offerLane(id);
        const as: Lane = to.lanes.get(lane) ?? { id: lane, name: people.person(p.id)!.lang === "da" ? `${p.name}${/[sxz]$/i.test(p.name) ? "'" : "s"} udgave` : `${p.name}'s version`, on: MAIN, who: p.name, when: Date.now(), is: "open" };
        const given = offering(q, to, as), records = given.records.filter((r) => !(r.startsWith('{"t":"lane"') && to.lanes.has(lane) && r.includes(`"id":"${lane}"`)));
        for (const b of given.blobs) to.store.add([], [b]);
        const n = to.absorb(records);
        if (n && to.lane(lane).is !== "open") to.reopen(p.name, lane);
        tell(from.project);
        return { ok: true };
      }
      case "say": {
        const text = String(a.text ?? "").trim().slice(0, 2000);
        if (!text) throw new Oops("There is nothing in it yet");
        if (looksPrivate(text)) throw new Oops("That looks like something private, such as a phone number, an address or an email. Leave it out.");
        act(q, p.name, { do: "page", page: { kind: p.role === "teacher" ? "tip" : "feedback", lane: MAIN, text, ...(a.chapter ? { chapter: String(a.chapter).slice(0, 60) } : {}) } });
        break;
      }
      case "report":
        if (row.room) people.run("INSERT INTO reports VALUES (?, ?, ?, ?, ?, ?, ?, 0)", newProjectId(), row.room, id, a.page ? String(a.page).slice(0, 60) : null, p.id, String(a.why ?? "").slice(0, 500), Date.now());
        return { ok: true };
      case "erase":
        if (!teacher) throw new Oops("Only the teacher can do that", 403);
        if (String(a.name ?? "").trim() !== q.info.name.trim()) throw new Oops("The name does not fit");
        people.together(() => { people.run("UPDATE projects SET erased = 1, shown = 0 WHERE id = ?", id); people.run("DELETE FROM members WHERE project = ?", id); people.run("DELETE FROM arrivals WHERE project = ?", id); people.run("DELETE FROM reports WHERE project = ?", id); });
        piles.erase(id);
        return { ok: true };
    }
    tell(id);
    return club(p, id);
  }

  // ------------------------------------------------------------------ asking

  async function api(req: http.IncomingMessage, url: URL, ip: string, key: string | undefined, headers: Record<string, string>): Promise<Reply> {
    const parts = url.pathname.split("/").slice(2).map(decodeURIComponent), method = req.method ?? "GET", q = url.searchParams;
    const p = people.holder(key);
    const secure = o.proxied ? "; Secure" : "";
    const enter = (who: PersonRow): Reply => { headers["set-cookie"] = `g4k=${people.newKey(who.id)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=15552000${secure}`; return json(hello(who, null)); };
    const small = async <T>(): Promise<T> => readJson<T>(await bodyOf(req, p ? undefined : 20_000));
    // What anybody may ask without having come in.
    switch (`${method} ${parts[0]}`) {
      case "GET hello": return json(hello(p, q.get("lang") ?? (/\bda\b/.test(req.headers["accept-language"] ?? "da") ? "da" : "en")));
      case "POST in": return enter(people.signIn(await small(), ip));
      case "POST new": {
        const a = await small<{ code: string; name: string; word: string; mail?: string; room: string; lang?: string; invite?: string }>();
        if (a.mail === undefined) return enter(people.newPupil(a, ip));
        if (o.invite && a.invite?.trim() !== o.invite) throw new Oops("That invitation is not known here", 403);
        return enter(people.newTeacher({ ...a, mail: a.mail }));
      }
      case "POST key": {
        const a = await small<{ code: string; name: string; word: string; fresh?: boolean; lang?: string }>(), who = a.fresh ? people.newPupil(a, ip) : people.signIn(a, ip);
        return json({ key: people.newKey(who.id), name: who.name });
      }
      case "POST out": if (key) people.dropKey(key); headers["set-cookie"] = `g4k=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`; return json({ ok: true });
    }
    if (!p) throw new Oops("You have to come in first", 401);
    const body = method === "GET" ? new Uint8Array() : await bodyOf(req);
    switch (`${method} ${parts[0]}`) {
      case "POST hello": people.setLang(p.id, readJson<{ lang?: string }>(body).lang ?? p.lang); return json(hello(people.person(p.id)!, null));
      case "GET cards": return json(cardsOf(people.projectsOf(p.id)));
      case "GET room": return json(room(p, parts[1]));
      case "POST room": return json(roomAct(p, parts[1], readJson<RoomAct>(body)));
      case "POST rooms": if (p.role !== "teacher") throw new Oops("Only the teacher can do that", 403); return json({ id: people.newRoom(p.id, readJson<{ name: string }>(body).name) });
      case "POST projects": {
        const a = readJson<{ name: string; kind: string; color?: string }>(body), kind = KINDS.includes(a.kind) ? a.kind : "code", id = newProjectId();
        enough(p);
        piles.create(p.name, { id, kind, name: String(a.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "?", color: COLORS.includes(a.color ?? "") ? a.color! : "blue", chapters: chaptersFor(p.lang) }, starter(kind, p.lang, String(a.name ?? "")) as Map<string, Uint8Array>);
        people.addProject(id, p);
        return json({ id });
      }
      case "POST take": {
        const name = safeName(q.get("name") ?? "file");
        enough(p);
        if (looksLikePile(body)) { const { records, blobs } = openPile(body), got = begin(p, records, blobs); tell(got.info.id); return json({ id: got.info.id }); }
        const id = newProjectId(), kind = /\.sb3$/i.test(name) ? "scratch" : /\.(blocks|blockly)$/i.test(name) ? "blocks" : /\.html?$/i.test(name) ? "web" : "code", files: Files = new Map([[name, body]]);
        piles.create(p.name, { id, kind, name: name.replace(/\.[^.]*$/, "").replace(/\s*\(\d+\)$/, "").slice(0, 60), color: COLORS[parseInt(id.slice(0, 2), 16) % COLORS.length], chapters: chaptersFor(p.lang) }, files as Map<string, Uint8Array>);
        people.addProject(id, p);
        return json({ id });
      }
      case "GET sync": case "POST sync": case "PUT sync": return sync(p, method, parts, q, body);
      case "GET p": case "POST p": case "PUT p": {
        const { member } = allowed(p, parts[1]), project = piles.get(parts[1]);
        if (parts[2] === "club") return json(method === "GET" ? club(p, parts[1]) : clubAct(p, parts[1], readJson<ClubAct>(body)));
        if (method === "GET" && parts.length === 2) return json({ ...overview(project, q.get("lane") ?? MAIN, p.name), look: !member });
        const before = project.store.records().length;
        const r = answer(project, p.name, { method, path: parts.slice(2), query: q, body }, { write: member, many: true }, p.lang);
        if (!r) break;
        if (method !== "GET" && project.store.records().length !== before) { came(parts[1], p, project.store.records().slice(before)); tell(parts[1]); }
        return r;
      }
    }
    throw new Oops("There is nothing here", 404);
  }

  const enough = (p: PersonRow): void => { if (people.projectsOf(p.id).length >= 300) throw new Oops("That is a lot of projects. Ask your teacher to tidy up a little first."); };

  /** The program on somebody's own computer, keeping in step. */
  function sync(p: PersonRow, method: string, parts: string[], q: URLSearchParams, body: Uint8Array): Reply {
    const id = parts[1];
    if (method === "POST" && parts[2] === "begin") {
      const a = readJson<{ records: unknown }>(body);
      if (!people.project(id)) enough(p);
      const got = begin(p, a.records);
      if (got.info.id !== id) throw new Oops("That belongs to another project");
      return json({ ok: true });
    }
    const { member } = allowed(p, id);
    if (!member) throw new Oops("You can look, but not change anything here", 403);
    const project = piles.get(id);
    switch (`${method} ${parts[2]}`) {
      case "POST diff": return json(diffFor(project, readJson<{ have: string[] }>(body).have));
      case "GET news": return json(newsFor(project, Number(q.get("after")) || 0, q.get("epoch") ?? ""));
      case "POST need": return json({ need: neededBlobs(project, readJson<{ hashes: unknown }>(body).hashes) });
      case "PUT blob": {
        if (project.store.blobs().length > 20_000 || sizeOf(project) + body.length > BIGGEST_PILE) throw new Oops("The project has become too big for the hub. It is still safe on your own computer.", 413);
        takeBlob(project, parts[3], body);
        return json({ ok: true });
      }
      case "POST records": {
        const fresh = takeRecords(project, readJson<{ records: unknown }>(body).records);
        came(id, p, fresh);
        if (fresh.length) tell(id);
        return json({ ok: true, news: fresh.length });
      }
    }
    throw new Oops("There is nothing here", 404);
  }
  const sizes = new WeakMap<Project, { n: number; size: number }>();
  function sizeOf(p: Project): number {
    const all = p.store.blobs(), known = sizes.get(p) ?? { n: 0, size: 0 };
    for (const h of all.slice(known.n)) known.size += p.store.blob(h)?.length ?? 0;
    known.n = all.length;
    sizes.set(p, known);
    return known.size;
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://hub");
        if (!url.pathname.startsWith("/api/")) { sendPage(res, WEB, url.pathname); return; }
        const site = req.headers["sec-fetch-site"], origin = req.headers.origin;
        if ((site && site !== "same-origin" && site !== "none") || (origin && new URL(origin === "null" ? "http://nowhere.invalid" : origin).host !== req.headers.host) || (req.method !== "GET" && req.headers["x-git4kids"] !== "1")) throw new Oops("Not from here", 403);
        const ip = (o.proxied ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() : "") || req.socket.remoteAddress || "?";
        const key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1] ?? /(?:^|;\s*)g4k=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
        if (url.pathname === "/api/events") {
          const p = people.holder(key);
          if (!p) throw new Oops("You have to come in first", 401);
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" });
          res.write(": hello\n\n");
          listeners.set(res, p);
          req.on("close", () => listeners.delete(res));
          return;
        }
        const headers: Record<string, string> = {}, r = await api(req, url, ip, key, headers);
        for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        send(res, r);
      } catch (e) { sendTrouble(res, e); }
    })();
  });
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(o.port ?? 0, o.host ?? "127.0.0.1", ok); });
  const beat = setInterval(() => { for (const l of listeners.keys()) l.write(": still here\n\n"); }, 25_000);
  // The list of people and classes gets a second copy too, once an hour.
  const copy = () => {
    if (!o.second) return;
    const to = path.join(o.second, "hub.db"), tmp = `${to}.new`;
    fs.rmSync(tmp, { force: true });
    people.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    fs.renameSync(tmp, to);
  };
  copy();
  const hourly = setInterval(() => { try { copy(); } catch (e) { console.error("The second copy of the class lists could not be made", e); } }, 3_600_000);
  return {
    port: (server.address() as { port: number }).port, people, piles,
    close: () => new Promise((done) => { clearInterval(beat); clearInterval(hourly); for (const l of listeners.keys()) l.end(); server.close(() => { try { copy(); } finally { piles.close(); people.close(); done(); } }); server.closeAllConnections(); }),
  };
}
