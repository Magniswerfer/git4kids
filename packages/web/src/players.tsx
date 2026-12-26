// Playing a project, now or as it was at some moment. It always runs in a closed room of its own.
import { useEffect, useRef, useState } from "react";
import type { FileInfo, Seen } from "@git4kids/desk/types";
import { fileAt, get, seenArg, toBase64 } from "./api.ts";
import { Button, Flag, Stop, Trouble } from "./ui.tsx";
import { useT } from "./words.ts";

interface Where { project: string; lane: string; name: string; at?: Seen }

export function ScratchPlayer({ project, lane, name, at, rev, onPhoto, children }: Where & { rev?: string; onPhoto?: (url: string) => void; children?: React.ReactNode }) {
  const { t } = useT(), frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<"wait" | "ready" | "running" | "trouble">("wait");
  const [error, setError] = useState<Error | null>(null);
  const [here, setHere] = useState(0);
  const key = `${project}/${lane}/${name}/${at ? seenArg(at) : rev ?? ""}`;
  const busy = useRef(false);
  busy.current = state === "running";
  const shown = useRef("");
  const [due, setDue] = useState(key);
  // A game somebody is in the middle of is not pulled away from under them.
  useEffect(() => { if (!busy.current || key.split("/").slice(0, 3).join() !== due.split("/").slice(0, 3).join()) setDue(key); }, [key]);
  useEffect(() => { if (state !== "running" && due !== key) setDue(key); }, [state]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as { is: string; say?: string; url?: string };
      if (m.is === "here") setHere((n) => n + 1);
      if (m.is === "ready" || m.is === "stopped") setState("ready");
      if (m.is === "running") setState("running");
      if (m.is === "trouble") { setState("trouble"); setError(new Error(`${t("cannotPlay")}: ${m.say}`)); }
      if (m.is === "photo" && m.url) onPhoto?.(m.url);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);
  useEffect(() => {
    if (!here) return;
    let stop = false;
    setError(null);
    get<Uint8Array>(fileAt(project, lane, name, at)).then((b) => {
      if (stop) return;
      shown.current = due;
      setState("wait");
      frame.current?.contentWindow?.postMessage({ do: "load", bytes: b.buffer }, "*");
    }, (e: Error) => { if (!stop) setError(e); });
    return () => { stop = true; };
  }, [here, due]);
  const send = (what: string) => frame.current?.contentWindow?.postMessage({ do: what }, "*");
  return (
    <div className="player">
      <div className="player-bar">
        <button type="button" className="go" disabled={state === "wait" || state === "trouble"} onClick={() => { send("start"); frame.current?.focus(); }}><Flag /><span>{t("startGame")}</span></button>
        <button type="button" className="go" disabled={state !== "running"} onClick={() => send("stop")}><Stop /><span>{t("stopGame")}</span></button>
        {onPhoto && <Button look="quiet" icon="picture" disabled={state === "wait"} onClick={() => send("photo")}>{t("photo")}</Button>}
        {children}
      </div>
      <iframe ref={frame} title={name} src="/player.html" sandbox="allow-scripts allow-pointer-lock" allow="autoplay" />
      <Trouble error={error} />
    </div>
  );
}

export interface Said { k: string; t: string; line?: number; file?: string }

/** Shows a page in the closed room, and what it says on the console. */
export function Room({ page, title, onGo, onPhoto }: { page: string | null; title: string; onGo?: (to: string) => void; onPhoto?: (b: Blob) => void }) {
  const { t } = useT(), frame = useRef<HTMLIFrameElement>(null), [said, setSaid] = useState<Said[]>([]);
  const now = useRef(page), go = useRef(onGo), photo = useRef(onPhoto);
  photo.current = onPhoto;
  now.current = page;
  go.current = onGo;
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const m = e.data as { is: string; say?: Said; to?: string; url?: string };
      if (m.is === "photo" && m.url?.startsWith("data:image/png")) void fetch(m.url).then((r) => r.blob()).then((b) => photo.current?.(b));
      if (m.is === "here") frame.current!.contentWindow!.postMessage({ page: now.current ?? "" }, "*");
      if (m.is === "say" && m.say) setSaid((s) => [...s.slice(-199), m.say!]);
      if (m.is === "go" && m.to) go.current?.(m.to);
    };
    addEventListener("message", on);
    return () => removeEventListener("message", on);
  }, []);
  const [turn, setTurn] = useState(0);
  useEffect(() => { setSaid([]); setTurn((n) => n + 1); }, [page]);
  return (
    <div className="room">
      <iframe key={turn} ref={frame} title={title} src="/run.html" sandbox="allow-scripts allow-modals allow-pointer-lock" />
      {onPhoto && <div className="room-foot"><Button look="quiet" icon="picture" onClick={() => frame.current?.contentWindow?.postMessage({ photo: true }, "*")}>{t("photo")}</Button></div>}
      {said.length > 0 && <pre className="said">{said.map((s, i) => <div key={i} className={s.k}>{s.k !== "error" || !s.line ? s.t : s.file ? t("lineIn", { file: s.file, n: s.line, what: s.t }) : t("lineOnly", { n: s.line, what: s.t })}</div>)}</pre>}
    </div>
  );
}

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", woff2: "font/woff2", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json" };
const extOf = (n: string) => /\.([^.]+)$/.exec(n)?.[1].toLowerCase() ?? "";

/** Puts a small web site into one page, so it can be shown in the closed room. */
export async function webPage(project: string, lane: string, start: string, at?: Seen): Promise<string> {
  const names = (await get<FileInfo[]>(`p/${project}/files?lane=${lane}${at ? `&at=${seenArg(at)}` : ""}`)).map((f) => f.name);
  const load = new Map<string, Promise<Uint8Array>>();
  const file = (n: string) => { if (!load.has(n)) load.set(n, get<Uint8Array>(fileAt(project, lane, n, at))); return load.get(n)!; };
  const dir = start.includes("/") ? start.slice(0, start.lastIndexOf("/") + 1) : "";
  const find = (ref: string | null, from = dir): string | undefined => {
    if (!ref || /^([a-z]+:|\/\/|#)/i.test(ref)) return undefined;
    const path: string[] = [];
    for (const p of (ref.startsWith("/") ? ref : from + ref).split(/[?#]/)[0].split("/")) if (p === "..") path.pop(); else if (p && p !== ".") path.push(p);
    let want = path.join("/");
    try { want = decodeURIComponent(want); } catch { /* as it is */ }
    return names.find((n) => n === want) ?? names.find((n) => n.toLowerCase() === want.toLowerCase());
  };
  const url = async (n: string) => `data:${TYPES[extOf(n)] ?? "application/octet-stream"};base64,${toBase64(await file(n))}`;
  const css = async (text: string, from: string): Promise<string> => {
    let out = text;
    for (const m of text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) { const n = find(m[2], from); if (n) out = out.replace(m[0], `url("${await url(n)}")`); }
    return out;
  };
  if (!names.includes(start)) return "";
  const dec = new TextDecoder(), source = dec.decode(await file(start)).replace(/\r\n?/g, "\n"), doc = new DOMParser().parseFromString(source, "text/html");
  for (const l of doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"][href]')) {
    const n = find(l.getAttribute("href"));
    if (!n) continue;
    const s = doc.createElement("style");
    s.textContent = await css(dec.decode(await file(n)), n.slice(0, n.lastIndexOf("/") + 1));
    l.replaceWith(s);
  }
  for (const s of doc.querySelectorAll("style")) s.textContent = await css(s.textContent, dir);
  // Named after the file, so that a mistake is reported where it was made. A script in the page itself
  // gets as many empty lines before it as there are lines above it in the file.
  const named = (code: string, n: string) => `data:text/javascript;base64,${toBase64(new TextEncoder().encode(`${code}\n//# sourceURL=${encodeURI(n)}`))}`;
  let from = 0;
  for (const s of doc.querySelectorAll<HTMLScriptElement>("script")) {
    const n = find(s.getAttribute("src"));
    if (n) s.setAttribute("src", named(dec.decode(await file(n)), n));
    else if (!s.hasAttribute("src") && s.text.trim() && /^$|javascript|^module$/i.test(s.type)) {
      const i = Math.max(source.indexOf(s.text, from), 0);
      from = i + s.text.length;
      s.setAttribute("src", named("\n".repeat(source.slice(0, i).split("\n").length - 1) + s.text, start));
      s.textContent = "";
    }
  }
  for (const e of doc.querySelectorAll("[src]:not(script)")) { const n = find(e.getAttribute("src")); if (n) e.setAttribute("src", await url(n)); }
  for (const a of doc.querySelectorAll("a[href]")) { const n = find(a.getAttribute("href")); if (n && /^html?$/.test(extOf(n))) { a.setAttribute("href", "#"); a.setAttribute("data-g4k-go", n); } }
  const s = doc.createElement("script");
  s.textContent = `document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("[data-g4k-go]");if(a){e.preventDefault();parent.postMessage({is:"go",to:a.getAttribute("data-g4k-go")},"*")}},true)`;
  doc.head.prepend(s);
  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}

export const firstPage = (files: { name: string }[]): string | undefined => files.find((f) => /^index\.html?$/i.test(f.name))?.name ?? files.find((f) => /\.html?$/i.test(f.name))?.name;

/** Whatever kind of project it is: play it as it was at this moment. */
export function PlayAt({ project, lane, at, kind }: { project: string; lane: string; at: Seen; kind: string }) {
  const { t } = useT(), [files, setFiles] = useState<FileInfo[] | null>(null), [error, setError] = useState<Error | null>(null);
  const [page, setPage] = useState<string | null>(null), [start, setStart] = useState<string>();
  const key = seenArg(at);
  useEffect(() => { let stop = false; setStart(undefined); get<FileInfo[]>(`p/${project}/files?lane=${lane}&at=${key}`).then((f) => { if (!stop) setFiles(f); }, setError); return () => { stop = true; }; }, [project, lane, key]);
  const scratch = files?.find((f) => /\.sb3$/i.test(f.name)), web = start ?? (files ? firstPage(files) : undefined), blocks = files?.find((f) => /\.blocks$/i.test(f.name));
  useEffect(() => {
    if (!files || scratch) return;
    let stop = false;
    (web ? webPage(project, lane, web, at) : blocks ? Promise.all([import("./blocks.tsx"), get<Uint8Array>(fileAt(project, lane, blocks.name, at))]).then(([m, b]) => m.blocksPage(new TextDecoder().decode(b))) : Promise.resolve(null)).then((p) => { if (!stop) setPage(p); }, (e: Error) => { if (!stop) setError(e); });
    return () => { stop = true; };
  }, [files, web]);
  if (error) return <Trouble error={error} />;
  if (!files) return <p className="quiet">{t("loading")}</p>;
  if (scratch) return <ScratchPlayer project={project} lane={lane} name={scratch.name} at={at} />;
  if (web || blocks) return page === null ? <p className="quiet">{t("loading")}</p> : <Room page={page} title={kind} onGo={setStart} />;
  return <CodeAt project={project} lane={lane} at={at} files={files} />;
}

function CodeAt({ project, lane, at, files }: { project: string; lane: string; at: Seen; files: FileInfo[] }) {
  const [text, setText] = useState(""), [name, setName] = useState(files.find((f) => f.kind === "text")?.name ?? "");
  useEffect(() => { if (name) void get<Uint8Array>(fileAt(project, lane, name, at)).then((b) => setText(new TextDecoder().decode(b)), () => setText("")); }, [name, seenArg(at)]);
  return <div className="code-then">{files.length > 1 && <div className="files">{files.filter((f) => f.kind === "text").map((f) => <button type="button" key={f.name} aria-pressed={f.name === name} onClick={() => setName(f.name)}>{f.name}</button>)}</div>}<pre>{text}</pre></div>;
}
