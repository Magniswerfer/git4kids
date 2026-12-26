// Talking to the program, and keeping what it said until something changes.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Act, Seen } from "@git4kids/desk/types";

export class Oops extends Error { status = 0; }

export async function call<T>(method: string, at: string, body?: unknown, more: RequestInit = {}): Promise<T> {
  const raw = body instanceof Uint8Array || body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api/${at}`, {
      method, credentials: "same-origin", ...more,
      headers: { "x-git4kids": "1", ...(body !== undefined && !raw ? { "content-type": "application/json" } : {}) },
      ...(body === undefined ? {} : { body: raw ? (body as BodyInit) : JSON.stringify(body) }),
    });
  } catch {
    throw new Oops("The program does not answer");
  }
  if (!res.ok) {
    const e = new Oops(((await res.json().catch(() => ({}))) as { oops?: string }).oops ?? "The program does not answer");
    e.status = res.status;
    throw e;
  }
  // A kid's own file can be JSON too; that is handed over as it is.
  const file = method === "GET" && /\/(file|blob)\b/.test(at.split("?")[0]);
  return (res.headers.get("content-type")?.startsWith("application/json") && !file ? await res.json() : new Uint8Array(await res.arrayBuffer())) as T;
}
export const get = <T>(at: string): Promise<T> => call<T>("GET", at);
export const post = <T>(at: string, body?: unknown): Promise<T> => call<T>("POST", at, body);

export const seenArg = (s: Seen): string => encodeURIComponent(JSON.stringify(s));
export const fileAt = (project: string, lane: string, name: string, at?: Seen): string => `p/${project}/file?lane=${lane}&name=${encodeURIComponent(name)}${at ? `&at=${seenArg(at)}` : ""}`;
export const blobUrl = (project: string, m: { blob: string; type?: string }): string => `/api/p/${project}/blob/${m.blob}?type=${encodeURIComponent(m.type ?? "")}`;

// --------------------------------------------------------------- a small cache

interface Slot { data?: unknown; error?: Error; busy: boolean; stale: boolean; count: number }
const slots = new Map<string, Slot>();
const ears = new Set<() => void>();
const ring = () => ears.forEach((f) => f());

function load(at: string): void {
  const s = slots.get(at)!;
  if (s.busy) { s.stale = true; return; }
  s.busy = true;
  s.stale = false;
  get<unknown>(at).then((d) => { s.data = d; s.error = undefined; }, (e: Error) => { s.error = e; }).finally(() => { s.busy = false; s.count++; if (s.stale) load(at); ring(); });
}

/** Whatever starts with this may be different now. Screens that show it fetch it again. */
export function changed(prefix: string): void {
  for (const [at] of slots) if (at.startsWith(prefix)) { if (watched.get(at)) load(at); else slots.delete(at); }
}
const watched = new Map<string, number>();

export function useData<T>(at: string | null): { data: T | undefined; error: Error | undefined } {
  const count = useSyncExternalStore(useCallback((f) => { ears.add(f); return () => ears.delete(f); }, []), () => (at ? `${at}${slots.get(at)?.count ?? 0}` : ""));
  void count;
  useEffect(() => {
    if (!at) return;
    watched.set(at, (watched.get(at) ?? 0) + 1);
    if (!slots.has(at)) { slots.set(at, { busy: false, stale: false, count: 0 }); load(at); }
    return () => { watched.set(at, (watched.get(at) ?? 1) - 1); };
  }, [at]);
  const s = at ? slots.get(at) : undefined;
  // While the next page is on its way, the last one stays up.
  const last = useRef<{ at: string; data: T } | null>(null);
  if (at && s?.data !== undefined) last.current = { at, data: s.data as T };
  const same = last.current && at && last.current.at.split("?")[0] === at.split("?")[0];
  return { data: (s?.data as T | undefined) ?? (same ? last.current!.data : undefined), error: s?.error };
}

// ------------------------------------------------------------------- news

export interface News { project: string; what: string; lane?: string; text?: string; change?: string }
const listeners = new Set<(n: News) => void>();
export function useNews(fn: (n: News) => void): void {
  const now = useRef(fn);
  now.current = fn;
  useEffect(() => { const f = (n: News) => now.current(n); listeners.add(f); return () => { listeners.delete(f); }; }, []);
}

let source: EventSource | null = null;
const due = new Map<string, number>();
export function listen(): void {
  if (source) return;
  source = new EventSource("/api/events");
  source.onmessage = (e) => {
    const n = JSON.parse(e.data as string) as News;
    listeners.forEach((f) => f(n));
    if (n.what === "hello") { changed("hello"); changed("hub"); if (!n.project) return; }
    // Several things often change in the same breath; look once.
    if (!due.has(n.project)) due.set(n.project, window.setTimeout(() => { due.delete(n.project); changed(`p/${n.project}`); changed("cards"); changed("room/"); }, 120));
  };
  let away = false;
  source.onerror = () => { away = true; };
  source.onopen = () => { if (away) { away = false; changed(""); } };
}

export async function act(project: string, a: Act): Promise<{ lane?: string; page?: string; star?: string }> {
  const lane = "lane" in a ? a.lane : "into" in a ? a.into : "main";
  const r = await post<{ lane?: string }>(`p/${project}/act?lane=${lane}`, a);
  changed(`p/${project}`);
  changed("cards");
  return r;
}

/** Any moment can be the beginning of an idea. The project itself stays where it is. */
export async function ideaFrom(project: string, lane: string, moment: Seen, name: string, again?: string): Promise<string> {
  const to = again ?? (await act(project, { do: "try", lane, name })).lane!;
  await act(project, { do: "back", lane: to, moment });
  return to;
}

export function usePress(): { busy: boolean; error: Error | null; press: (fn: () => Promise<unknown>) => void; clear: () => void } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return {
    busy, error,
    clear: () => setError(null),
    press: (fn) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      fn().catch((e: Error) => { if (alive.current) setError(e); }).finally(() => { if (alive.current) setBusy(false); });
    },
  };
}

export const toBase64 = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
/** A picture as the closed rooms send it. The page may not fetch such an address, so it is unpacked by hand. */
export const pictureOf = (url: string): Blob | null => { const m = /^data:(image\/\w+);base64,(.*)$/s.exec(url); return m && new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] }); };
export const bytesOf = async (f: Blob): Promise<Uint8Array> => new Uint8Array(await f.arrayBuffer());

export function download(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  document.body.append(a);
  a.click();
  a.remove();
}
