// Keeping projects in step with a hub. Only for projects somebody has chosen to share, and
// only when there is a hub at all. Everything works the same without one.
import * as path from "node:path";
import { goodRecord } from "@git4kids/core";
import type { Project } from "@git4kids/core";
import { Oops } from "@git4kids/desk";
import { printOf } from "@git4kids/desk/sync";
import type { Diff, News } from "@git4kids/desk/sync";
import type { Home, Settings } from "./home.ts";
import { readJsonFile, writeWhole } from "./home.ts";
import type { Shelf } from "./shelf.ts";

interface Link { next: number; epoch: string; sent: number; blobs: Set<string> }
const links = new Map<string, Link>();
const linkOf = (home: Home, id: string): string => `${home.data}|${home.settings.hub?.url}|${id}`;
let trouble: string | null = null;
export const hubNews = (): string[] => (trouble ? [`hub:${trouble}`] : []);
/** Set by whoever wants to know that something is different between us and the hub. */
export const hubEar = { tell: (): void => {} };
const nowTrouble = (t: string | null): void => { if (t !== trouble) { trouble = t; hubEar.tell(); } };
const NO_ANSWER = "The hub cannot be reached. Your work goes there when it can.", NOT_KNOWN = "The hub does not know this computer any more. Join again.";

const sharedFile = (home: Home) => path.join(home.data, "shared.json");
export const shared = (home: Home): string[] => readJsonFile<string[]>(sharedFile(home), []);

async function ask<T>(hub: NonNullable<Settings["hub"]>, method: string, at: string, body?: unknown): Promise<T> {
  const raw = body instanceof Uint8Array;
  let res: Response;
  try { res = await fetch(`${hub.url}/api/${at}`, {
    method,
    headers: { authorization: `Bearer ${hub.key}`, "x-git4kids": "1", ...(body === undefined ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" }) },
    ...(body === undefined ? {} : { body: raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
    signal: AbortSignal.timeout(60_000),
  }); } catch {
    if (hub.key) nowTrouble("offline");
    throw new Oops(NO_ANSWER, 503);
  }
  if (res.status === 401 && hub.key) { nowTrouble("key"); throw new Oops(NOT_KNOWN, 401); }
  if (!res.ok) {
    const say = await res.json().then((x) => (x as { oops?: string }).oops, () => undefined);
    throw new Oops(say ?? `The hub answered ${res.status}`, res.status);
  }
  return (res.headers.get("content-type")?.startsWith("application/json") ? await res.json() : new Uint8Array(await res.arrayBuffer())) as T;
}

export async function joinHub(home: Home, url: string, code: string, name: string, word: string, fresh = false, lang?: string): Promise<void> {
  let at: URL;
  try { at = new URL(/^https?:/.test(url) ? url : `https://${url}`); } catch { throw new Oops("That does not look like the address of a hub"); }
  // A secret word must not travel in the open, except to this very computer.
  if (at.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(at.hostname)) throw new Oops("A hub has to have an address that begins with https");
  let got: { key: string; name: string };
  try {
    got = await ask({ url: at.origin, name, key: "" }, "POST", "key", { code, name, word, ...(fresh ? { fresh, lang } : {}) });
  } catch (e) {
    if (e instanceof Oops && e.status < 500) throw e;
    throw new Oops("There was no answer from that hub");
  }
  home.set({ hub: { url: at.origin, name: got.name, key: got.key, code } });
  nowTrouble(null);
}

/** The same kid in the same class, with a new secret word. */
export async function joinAgain(home: Home, word: string, code = home.settings.hub?.code): Promise<void> {
  const { hub } = home.settings;
  if (!hub || !code) throw new Oops("You have not joined a hub yet");
  await joinHub(home, hub.url, code, hub.name, word);
}

export function leaveHub(home: Home): void {
  home.set({ hub: null });
  links.clear();
  there = "";
  nowTrouble(null);
}

export async function shareWith(home: Home, p: Project): Promise<void> {
  const hub = home.settings.hub;
  if (!hub) throw new Oops("You have not joined a hub yet");
  const info = p.store.records().filter((r) => r.startsWith('{"t":"info"') || (r.startsWith('{"t":"lane"') && r.includes('"id":"main"')));
  await ask(hub, "POST", `sync/${p.info.id}/begin`, { records: info });
  writeWhole(sharedFile(home), JSON.stringify([...new Set([...shared(home), p.info.id])]));
  await syncProject(home, p);
}

/** Fetches a project that is on the hub but not on this computer. */
export async function fetchFrom(shelf: Shelf, id: string): Promise<void> {
  const hub = shelf.home.settings.hub;
  if (!hub) throw new Oops("You have not joined a hub yet");
  shelf.take(await ask<Uint8Array>(hub, "GET", `p/${encodeURIComponent(id)}/export?as=pile`));
  writeWhole(sharedFile(shelf.home), JSON.stringify([...new Set([...shared(shelf.home), id])]));
}
/** What is around a project on the hub, asked for on behalf of the screens here. */
export const clubOf = async (home: Home, p: Project, method: string, body?: unknown): Promise<unknown> => {
  const id = p.info.id;
  if (!home.settings.hub) throw new Oops("You have not joined a hub yet");
  if (!shared(home).includes(id)) return null;
  // What is offered or shown is what is here now, not what was sent a moment ago.
  if (method !== "GET") await syncProject(home, p);
  return ask(home.settings.hub, method, `p/${encodeURIComponent(id)}/club`, body);
};
export const onHub = (home: Home): Promise<unknown> => (home.settings.hub ? ask(home.settings.hub, "GET", "cards") : Promise.resolve([]));

export async function syncProject(home: Home, p: Project): Promise<number> {
  const hub = home.settings.hub!;
  const id = p.info.id, at = `sync/${id}`;
  let link = links.get(linkOf(home, id));
  let records: string[] = [], blobs: string[] = [], send: string[] | null = null;
  const local = p.store.records().length;
  if (link) {
    const n = await ask<News>(hub, "GET", `${at}/news?after=${link.next}&epoch=${link.epoch}`);
    if (n.again) link = undefined;
    else {
      ({ records, blobs } = n);
      send = p.store.records().slice(link.sent);
      link = { ...link, next: n.next, sent: local, blobs: new Set([...link.blobs, ...blobs]) };
    }
  }
  if (!link) {
    const d = await ask<Diff>(hub, "POST", `${at}/diff`, { have: p.fingerprints() });
    const want = new Set(d.want);
    ({ records, blobs } = d);
    send = p.store.records().filter((r) => want.has(printOf(r)));
    link = { next: d.next, epoch: d.epoch, sent: local, blobs: new Set(d.blobs) };
  }
  // Pictures and sounds go first, in both directions, so nothing ever points at something missing.
  const fresh: Uint8Array[] = [];
  for (const h of blobs) if (!p.store.hasBlob(h)) fresh.push(await ask<Uint8Array>(hub, "GET", `p/${id}/blob/${h}`));
  const mine = p.store.blobs().filter((h) => !link.blobs.has(h));
  if (mine.length) {
    const { need } = await ask<{ need: string[] }>(hub, "POST", `${at}/need`, { hashes: mine });
    for (const h of need) await ask(hub, "PUT", `${at}/blob/${h}`, p.store.blob(h)!);
    mine.forEach((h) => link.blobs.add(h));
  }
  for (let i = 0; i < (send?.length ?? 0); i += 500) await ask(hub, "POST", `${at}/records`, { records: send!.slice(i, i + 500) });
  const news = p.absorb(records.filter(goodRecord), fresh);
  links.set(linkOf(home, id), link);
  return news;
}

/** What is on the hub for us, as far as we know, and when we last asked. */
let there = "", asked = 0;
/** Somebody may have asked us in on a project, or the door may be shut. It is enough to look now and then. */
async function lookThere(home: Home): Promise<void> {
  if (Date.now() - asked < 15_000) return;
  asked = Date.now();
  const now = JSON.stringify(((await onHub(home)) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  nowTrouble(null);
  if (now !== there) { there = now; hubEar.tell(); }
}

export async function syncAll(shelf: Shelf): Promise<void> {
  if (shelf.home.settings.hub) await lookThere(shelf.home).catch(() => { asked = 0; });
  for (const id of shared(shelf.home)) {
    const p = shelf.get(id);
    if (!p || !shelf.home.settings.hub) continue;
    try {
      if (await syncProject(shelf.home, p)) shelf.after(id);
      nowTrouble(null);
    } catch (e) {
      links.delete(linkOf(shelf.home, id));
      // Erased there, or we are not in on it any more. It stays here, as an ordinary project of our own.
      if (e instanceof Oops && (e.status === 410 || e.status === 404)) { writeWhole(sharedFile(shelf.home), JSON.stringify(shared(shelf.home).filter((x) => x !== id))); continue; }
      // No internet, or the hub is asleep. Everything is still kept here, and goes out next time.
      nowTrouble(e instanceof Oops && e.status === 401 ? "key" : e instanceof Oops && e.status < 500 ? e.message : "offline");
    }
  }
}
