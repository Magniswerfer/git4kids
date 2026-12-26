// A whole small class: a teacher, three kids, their own computers and somebody from another school.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, test } from "node:test";
import { MAIN, utf8 } from "@git4kids/core";
import { save } from "@git4kids/desk";
import type { Card, Club, Entry, Hello, Overview, Room } from "@git4kids/desk/types";
import { Home } from "../../app/src/home.ts";
import { clubOf, fetchFrom, hubEar, hubNews, joinAgain, joinHub, shareWith, shared, syncAll } from "../../app/src/hub.ts";
import { Shelf } from "../../app/src/shelf.ts";
import { looksPrivate } from "../src/people.ts";
import { serveHub } from "../src/server.ts";
import type { HubRunning } from "../src/server.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-hub-"));
let hub: HubRunning, at = "";
before(async () => { hub = await serveHub({ dir: path.join(root, "hub"), second: path.join(root, "second") }); at = `http://127.0.0.1:${hub.port}`; });
after(async () => { await hub.close(); fs.rmSync(root, { recursive: true, force: true }); });

class Kid {
  cookie = "";
  async ask<T>(method: string, to: string, body?: unknown, more: Record<string, string> = {}): Promise<{ status: number; data: T }> {
    const raw = body instanceof Uint8Array;
    const r = await fetch(`${at}/api/${to}`, { method, headers: { "x-git4kids": "1", ...(this.cookie ? { cookie: this.cookie } : {}), ...more }, ...(body === undefined ? {} : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }) });
    const c = r.headers.get("set-cookie");
    if (c) this.cookie = c.split(";")[0];
    const b = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, data: (r.headers.get("content-type")?.startsWith("application/json") ? JSON.parse(new TextDecoder().decode(b)) : b) as T };
  }
  async good<T>(method: string, to: string, body?: unknown): Promise<T> { const r = await this.ask<T>(method, to, body); assert.equal(r.status, 200, `${method} ${to}: ${JSON.stringify(r.data)}`); return r.data; }
}
const mette = new Kid(), ada = new Kid(), bo = new Kid(), cem = new Kid(), stranger = new Kid();
let room = "", code = "", game = "", adas = "fuglekonge";

test("a teacher starts a class and kids come in without an email", async () => {
  const h = await mette.good<Hello>("POST", "new", { mail: "mette@skole.example", name: "Mette", word: "langt og godt ord", room: "5.b", lang: "da" });
  assert.equal(h.role, "teacher");
  room = h.rooms![0].id;
  code = (await mette.good<Room>("GET", `room/${room}`)).code!;
  assert.match(code, /^[A-Z2-9]{6}$/);
  for (const [k, name] of [[ada, "Ada"], [bo, "Bo"], [cem, "Cem"]] as const) assert.equal((await k.good<Hello>("POST", "new", { code: code.toLowerCase(), name, word: "Fuglekonge" })).who, name);
  assert.equal((await new Kid().ask("POST", "new", { code, name: "ADA", word: "noget andet" })).status, 409);
  assert.equal((await new Kid().ask("POST", "new", { code, name: "mette", word: "noget andet" })).status, 409, "nobody can pretend to be the teacher");
  assert.equal((await new Kid().ask("POST", "new", { code, name: "Dan", word: "kort" })).status, 400);
  await stranger.good("POST", "new", { mail: "x@other.example", name: "Xi", word: "et helt andet ord", room: "Another school" });
  assert.equal((await new Kid().good<Hello>("POST", "in", { code, name: "ada", word: "fuglekonge " })).who, "Ada", "capitals and a stray space do not matter");
  await mette.good("POST", `room/${room}`, { do: "door", open: false });
  assert.equal((await new Kid().ask("POST", "new", { code, name: "Dan", word: "noget andet" })).status, 404, "the door can be closed");
});

test("a project is private until it is shown, and then only the class sees it", async () => {
  game = (await ada.good<{ id: string }>("POST", "projects", { name: "Krabbespil", kind: "scratch", color: "red" })).id;
  for (const k of [bo, stranger, new Kid()]) assert.ok([401, 404].includes((await k.ask("GET", `p/${game}`)).status));
  assert.equal((await mette.good<Overview>("GET", `p/${game}`)).look, true, "the teacher can read along");
  assert.equal((await bo.ask("POST", `p/${game}/club`, { do: "show" })).status, 404);
  await ada.good("POST", `p/${game}/club`, { do: "show" });
  assert.equal((await bo.good<Overview>("GET", `p/${game}`)).look, true);
  assert.deepEqual((await bo.good<Room>("GET", `room/${room}`)).shown.map((c) => c.name), ["Krabbespil"]);
  assert.equal((await bo.good<Room>("GET", `room/${room}`)).pupils, undefined, "who has done what is for the teacher");
  for (const to of [`p/${game}`, `p/${game}/story`, `p/${game}/export?as=pile`, `p/${game}/club`, `room/${room}`]) assert.equal((await stranger.ask("GET", to)).status, 404, to);
  assert.equal((await bo.ask("POST", `p/${game}/act`, { do: "undo", lane: MAIN })).status, 403);
  assert.equal((await mette.ask("PUT", `p/${game}/file?name=x.py`, utf8("x"))).status, 403, "not even the teacher changes a kid's work");
  assert.equal((await stranger.ask("POST", `room/${room}`, { do: "door", open: true })).status, 403);
});

test("feedback and tips go in the logbook, and private things stay out", async () => {
  await bo.good("POST", `p/${game}/club`, { do: "say", text: "Krabben er sjov. Hvad hvis skallerne faldt hurtigere?" });
  await mette.good("POST", `p/${game}/club`, { do: "say", text: "Prøv at skrive hvorfor I valgte en krabbe." });
  assert.equal((await bo.ask("POST", `p/${game}/club`, { do: "say", text: "ring på 12 34 56 78" })).status, 400);
  const story = await ada.good<Entry[]>("GET", `p/${game}/story`);
  assert.deepEqual(story.flatMap((e) => (e.t === "page" ? [[e.page.kind, e.page.who]] : [])), [["feedback", "Bo"], ["tip", "Mette"]]);
  await cem.good("POST", `p/${game}/club`, { do: "report", why: "ikke sødt" });
  const r = await mette.good<Room>("GET", `room/${room}`);
  assert.deepEqual(r.reports!.map((x) => [x.who, x.name]), [["Cem", "Krabbespil"]]);
  for (const s of ["skriv til a@b.dk", "+45 12345678", "jeg bor Skolevej 12", "www.noget.dk", "min snap: bosej"]) assert.ok(looksPrivate(s), s);
  for (const s of ["score 1000 point", "x skal være -240 til 240", "spil 2 er bedre end 1", "100 200 300"]) assert.ok(!looksPrivate(s), s);
});

test("own version, offered back, arrives as a try-out in the first project", async () => {
  const { id } = await bo.good<{ id: string }>("POST", `p/${game}/club`, { do: "remix" });
  assert.equal((await bo.good<Overview>("GET", `p/${id}`)).info.from!.who, "Ada");
  assert.equal((await bo.good<Club>("GET", `p/${id}/club`)).from!.waiting, 0);
  await bo.good("PUT", `p/${id}/file?name=notes.txt`, utf8("faster shells\n"));
  assert.equal((await bo.good<Club>("GET", `p/${id}/club`)).from!.waiting, 1);
  await bo.good("POST", `p/${id}/club`, { do: "offer" });
  const o = await ada.good<Overview>("GET", `p/${game}`);
  assert.equal(o.files.length, 1, "nothing has changed yet");
  const lane = o.lanes.find((l) => l.who === "Bo")!;
  assert.equal(lane.is, "open");
  await ada.good("POST", `p/${game}/act`, { do: "keep", lane: lane.id });
  assert.equal((await ada.good<Overview>("GET", `p/${game}`)).files.length, 2);
});

test("two computers at home keep in step through the hub, also after being offline", async () => {
  const computer = async (who: string) => {
    const home = new Home(path.join(root, who, "data"), path.join(root, who, "projects"));
    home.set({ who, lang: "da", downloads: false });
    await joinHub(home, at, code, who, "fuglekonge");
    return new Shelf(home);
  };
  const a = await computer("Ada"), b = await computer("Bo");
  const p = a.create("Ada", "Gæt", "code", "green", new Map([["a.py", utf8("one\ntwo\nthree\n")]])), id = p.info.id;
  a.after(id);
  await shareWith(a.home, p);
  await assert.rejects(fetchFrom(b, id), /nothing here/i, "not before Ada says so");
  await ada.good("POST", `p/${id}/club`, { do: "add", person: hub.people.pupils(room).find((x) => x.name === "Bo")!.id });
  await fetchFrom(b, id);
  const q = b.get(id)!, edit = (s: Shelf, who: string, t: string) => save(s.get(id)!, MAIN, new Map([["a.py", utf8(t)]]), who, s.get(id)!.view(MAIN).seen);
  edit(a, "Ada", "ADA\none\ntwo\nthree\n");
  edit(b, "Bo", "one\ntwo\nthree\nBO\n");
  for (const s of [a, b, a]) await syncAll(s);
  const text = (s: Shelf) => new TextDecoder().decode(s.get(id)!.filesAt(MAIN).get("a.py"));
  assert.equal(text(a), "ADA\none\ntwo\nthree\nBO\n");
  assert.equal(text(b), text(a));
  assert.match(fs.readFileSync(path.join(b.home.projects, "Gæt", "a.py"), "utf8"), /^ADA/, "it is in Bo's folder too");
  // And from the hub's own page.
  await ada.good("PUT", `p/${id}/file?name=a.py&base=${encodeURIComponent(JSON.stringify((await ada.good<Overview>("GET", `p/${id}`)).moment))}`, utf8("ADA\none\nTWO\nthree\nBO\n"));
  await syncAll(b);
  assert.equal(text(b), "ADA\none\nTWO\nthree\nBO\n");
  assert.equal(q.problems.length, 0);
  // Somebody who is not in on it cannot take over a project by knowing its number.
  const c = await computer("Cem"), records = p.store.records();
  c.take(new Uint8Array(fs.readFileSync(path.join(a.home.piles, `${id}.g4k`))));
  await assert.rejects(shareWith(c.home, c.get(id)!), /belongs to somebody else/);
  assert.equal((await cem.ask("POST", `sync/${id}/records`, { records })).status, 404);
  for (const bad of [["{}"], ['{"t":"change","c":{}}'], [records[0].replace(id, "0000000000000000")], [5]]) assert.equal((await ada.ask("POST", `sync/${id}/records`, { records: bad })).status, 400);
  for (const s of [a, b, c]) s.close();
});

test("the hub is shut for a while, a friend asks you in, and the teacher makes a new secret word", async () => {
  const home = new Home(path.join(root, "Ada3", "data"), path.join(root, "Ada3", "projects")), heard: string[][] = [];
  home.set({ who: "Ada", lang: "da", downloads: false });
  await joinHub(home, at, code, "Ada", "fuglekonge");
  hubEar.tell = () => heard.push(hubNews());
  const s = new Shelf(home), p = s.create("Ada", "Sky", "code", "red", new Map([["a.py", utf8("one\n")]])), id = p.info.id;
  await shareWith(home, p);
  const { hub: known } = home.settings;
  // Nobody answers at that address.
  home.set({ hub: { ...known!, url: "http://127.0.0.1:9" } });
  await assert.rejects(clubOf(home, p, "GET"), /cannot be reached/);
  await syncAll(s);
  assert.deepEqual(hubNews(), ["hub:offline"]);
  home.set({ hub: known });
  await syncAll(s);
  assert.deepEqual(hubNews(), []);
  assert.ok(heard.length >= 2, "the screens hear of it both times");

  const me = hub.people.pupils(room).find((x) => x.name === "Ada")!.id, { word } = await mette.good<{ word: string }>("POST", `room/${room}`, { do: "word", person: me });
  save(p, MAIN, new Map([["a.py", utf8("one\ntwo\n")]]), "Ada", p.view(MAIN).seen);
  await syncAll(s);
  assert.deepEqual(hubNews(), ["hub:key"]);
  await assert.rejects(clubOf(home, p, "GET"), /Join again/);
  await assert.rejects(joinAgain(home, "not it"));
  assert.deepEqual(shared(home), [id], "it is still a project that goes to the hub");
  await joinAgain(home, word);
  await syncAll(s);
  assert.deepEqual(hubNews(), []);
  adas = word;
  await ada.good("POST", "in", { code, name: "Ada", word });
  assert.equal(new TextDecoder().decode(await ada.good<Uint8Array>("GET", `p/${id}/file?name=a.py`)), "one\ntwo\n");
  hubEar.tell = () => {};
  s.close();
});

test("a project erased on the hub stays on the kid's own computer", async () => {
  const home = new Home(path.join(root, "Ada2", "data"), path.join(root, "Ada2", "projects"));
  home.set({ who: "Ada", lang: "da", downloads: false });
  await joinHub(home, at, code, "Ada", adas);
  const s = new Shelf(home), p = s.create("Ada", "Mit", "code", "red", new Map([["a.py", utf8("mine\n")]])), id = p.info.id;
  await shareWith(home, p);
  assert.deepEqual(shared(home), [id]);
  await mette.good("POST", `p/${id}/club`, { do: "erase", name: "Mit" });
  await syncAll(s);
  assert.deepEqual(shared(home), []);
  assert.deepEqual(hubNews(), []);
  assert.equal(new TextDecoder().decode(p.filesAt(MAIN).get("a.py")), "mine\n");
  await assert.rejects(shareWith(home, p), /erased/, "and does not come back by itself");
  s.close();
});

test("guessing is slow, other web sites are kept out, and a new secret word closes the old one", async () => {
  const g = new Kid();
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await g.ask("POST", "in", { code, name: "Cem", word: `guess${i}` })).status;
  assert.equal(last, 429);
  assert.equal((await ada.ask("GET", "cards", undefined, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await ada.ask("POST", "out", {}, { origin: "https://evil.example" })).status, 403);
  assert.equal((await fetch(`${at}/api/out`, { method: "POST", headers: { cookie: ada.cookie } })).status, 403);
  const { word } = await mette.good<{ word: string }>("POST", `room/${room}`, { do: "word", person: hub.people.pupils(room).find((x) => x.name === "Cem")!.id });
  assert.equal((await cem.ask("GET", "cards")).status, 401);
  assert.equal((await cem.good<Hello>("POST", "in", { code, name: "Cem", word })).who, "Cem");
  assert.equal((await stranger.ask("POST", `room/${room}`, { do: "word", person: "x" })).status, 403);
});

test("only a teacher can erase, it needs the name, and then it is really gone, in both places", async () => {
  assert.equal((await ada.ask("POST", `p/${game}/club`, { do: "erase", name: "Krabbespil" })).status, 403);
  assert.equal((await mette.ask("POST", `p/${game}/club`, { do: "erase", name: "krabbe" })).status, 400);
  const where = [path.join(root, "hub", "piles", game.slice(0, 2), `${game}.g4k`), path.join(root, "second", "piles", game.slice(0, 2), `${game}.g4k`)];
  assert.ok(where.every((f) => fs.existsSync(f)));
  await mette.good("POST", `p/${game}/club`, { do: "erase", name: "Krabbespil" });
  assert.ok(where.every((f) => !fs.existsSync(f)));
  assert.equal((await ada.ask("GET", `p/${game}`)).status, 410);
  assert.ok((await ada.good<Card[]>("GET", "cards")).every((c) => c.id !== game));
  // Removing a pupil removes the pupil, not what the others were making with them.
  const cemId = hub.people.pupils(room).find((x) => x.name === "Cem")!.id;
  const { id } = await cem.good<{ id: string }>("POST", "projects", { name: "Alene", kind: "web" });
  await mette.good("POST", `room/${room}`, { do: "remove", person: cemId });
  assert.equal((await cem.ask("GET", "cards")).status, 401);
  assert.equal((await mette.good<Overview>("GET", `p/${id}`)).info.name, "Alene");
});
