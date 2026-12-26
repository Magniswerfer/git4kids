// The program on the kid's computer listens on that computer only, and only to its own pages.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, test } from "node:test";
import { Home } from "../src/home.ts";
import { serve } from "../src/server.ts";
import type { Running } from "../src/server.ts";
import { Shelf } from "../src/shelf.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-srv-"));
let run: Running, id = "";
const ask = (method: string, at: string, headers: Record<string, string> = {}, body?: string | Uint8Array): Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }> => new Promise((ok, no) => {
  const r = http.request({ host: "127.0.0.1", port: run.port, method, path: at, headers: { host: `127.0.0.1:${run.port}`, "x-git4kids": "1", ...headers } }, (res) => {
    let text = "";
    res.on("data", (d) => { text += d; }).on("end", () => ok({ status: res.statusCode!, text, headers: res.headers }));
  });
  r.on("error", no).end(body);
});
before(async () => {
  const home = new Home(path.join(root, "data"), path.join(root, "projects"));
  home.set({ who: "Ada", lang: "en", downloads: false });
  run = await serve(new Shelf(home), 0, 100);
  id = (JSON.parse((await ask("POST", "/api/projects", {}, JSON.stringify({ name: "Game", kind: "code" }))).text) as { id: string }).id;
});
after(async () => { await run.close(); fs.rmSync(root, { recursive: true, force: true }); });

test("other web sites cannot reach in", async () => {
  assert.equal((await ask("GET", "/api/cards")).status, 200);
  assert.equal((await ask("GET", "/api/cards", { host: "evil.example" })).status, 421, "an address that has been pointed at this computer");
  assert.equal((await ask("GET", "/api/cards", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await ask("GET", "/api/cards", { origin: "https://evil.example" })).status, 403);
  assert.equal((await ask("GET", "/api/cards", { origin: "null" })).status, 403, "a page in a sandbox, such as a kid's own web page");
  assert.equal((await ask("POST", "/api/hello", { "x-git4kids": "" }, "{}")).status, 403, "a plain form");
  assert.equal((await ask("GET", "/api/cards")).headers["access-control-allow-origin"], undefined);
});

test("nobody else on the network can connect", async () => {
  const other = Object.values(os.networkInterfaces()).flat().find((n) => n && !n.internal && n.family === "IPv4");
  if (!other) return;
  await assert.rejects(new Promise((ok, no) => net.connect(run.port, other.address).on("connect", ok).on("error", no)));
});

test("names cannot lead out of the project's folder", async () => {
  const secret = path.join(root, "secret.txt");
  fs.writeFileSync(secret, "mine");
  for (const name of ["../../secret.txt", "..\\..\\secret.txt", secret, "a/../../../secret.txt"]) await ask("PUT", `/api/p/${id}/file?name=${encodeURIComponent(name)}`, {}, "changed");
  assert.equal(fs.readFileSync(secret, "utf8"), "mine");
  const all = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.includes("secret") && f !== "secret.txt");
  assert.ok(all.every((f) => f.startsWith(path.join("projects", "Game"))), all.join());
  for (const at of ["/../../package.json", "/%2e%2e/%2e%2e/package.json", "/..%2f..%2fpackage.json"]) assert.ok(!(await ask("GET", at)).text.includes('"@git4kids'), at);
});

test("nonsense gets an answer, and the program goes on", async () => {
  for (const [m, at, body] of [["POST", "/api/projects", "{"], ["POST", `/api/p/${id}/act`, "null"], ["POST", `/api/p/${id}/act`, '{"do":"fly"}'], ["GET", `/api/p/${id}/file?name=a&at=zzz`, undefined], ["GET", "/api/%E0%A4%A", undefined], ["GET", `/api/p/${id}?lane=nope`, undefined], ["PUT", `/api/p/${id}/file`, "x"], ["POST", "/api/take?name=x.g4k", "G4K"]] as const) {
    const r = await ask(m, at, {}, body);
    assert.ok(r.status >= 200 && r.status < 600, at);
  }
  assert.equal((await ask("GET", "/api/cards")).status, 200);
});
