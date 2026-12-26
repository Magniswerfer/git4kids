// The plumbing both programs share: reading a request, sending an answer, handing out the screens.
import * as fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as path from "node:path";
import { Oops } from "./desk.ts";
import type { Reply } from "./http.ts";
import { json } from "./http.ts";

export const MOST = 210_000_000;

export async function bodyOf(req: IncomingMessage, most = MOST): Promise<Uint8Array> {
  if (Number(req.headers["content-length"] ?? 0) > most) throw new Oops("That is too big", 413);
  const parts: Buffer[] = [];
  let n = 0;
  for await (const p of req) {
    n += (p as Buffer).length;
    if (n > most) throw new Oops("That is too big", 413);
    parts.push(p as Buffer);
  }
  return new Uint8Array(Buffer.concat(parts));
}

/** Our own pages may only talk to ourselves: no fonts, trackers or scripts from anywhere else. */
const PAGE = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'";
/** Kids' own programs run in a room of their own. They can do what they like in there, but not get out. */
const ROOM = "sandbox allow-scripts allow-modals allow-pointer-lock; default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:; style-src 'self' 'unsafe-inline' data:; img-src 'self' blob: data:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src blob: data:";

export function send(res: ServerResponse, r: Reply): void {
  const body = typeof r.body === "string" ? Buffer.from(r.body) : r.body;
  res.writeHead(r.status, {
    "content-type": r.type,
    "content-length": body.length,
    "cache-control": r.keep ? "private, max-age=31536000, immutable" : "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    // Drawings can hold scripts. Shown as a picture they are harmless; opened as a page they must be too.
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:",
    ...(r.name ? { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}` } : {}),
  });
  res.end(body);
}

export function sendTrouble(res: ServerResponse, e: unknown): void {
  if (res.headersSent) { res.end(); return; }
  if (e instanceof Oops) return send(res, json({ oops: e.message }, e.status));
  const code = (e as NodeJS.ErrnoException).code;
  if (code === "ENOSPC") return send(res, json({ oops: "The disk is full, so this could not be kept" }, 507));
  console.error(e);
  send(res, json({ oops: "Something went wrong in git4kids. Your work is where it was." }, 500));
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".cur": "image/x-icon", ".gif": "image/gif", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8" };

/** Hands out the built screens. Anything that is not a file is the app itself, which finds its own way. */
export function sendPage(res: ServerResponse, dir: string, url: string): void {
  let rel: string;
  try { rel = decodeURIComponent(url).replace(/^\/+/, ""); } catch { rel = ""; }
  let file = path.join(dir, rel);
  if (!file.startsWith(dir + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    if (/\.\w{2,5}$/.test(rel)) { res.writeHead(404).end(); return; }
    file = path.join(dir, "index.html");
  }
  if (!fs.existsSync(file)) { res.writeHead(503, { "content-type": "text/plain; charset=utf-8" }).end("The screens have not been built yet. Run: npm run build\n"); return; }
  const name = path.basename(file), room = name === "player.html" || name === "run.html";
  const data = fs.readFileSync(file);
  res.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "content-length": data.length,
    "cache-control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...(rel.startsWith("assets/") || rel.startsWith("blockly/") ? { "access-control-allow-origin": "*" } : {}),
    ...(name.endsWith(".html") ? { "content-security-policy": room ? ROOM : PAGE, "permissions-policy": "camera=(self), microphone=(self), geolocation=()" } : {}),
  });
  res.end(data);
}
