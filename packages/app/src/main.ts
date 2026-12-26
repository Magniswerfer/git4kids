#!/usr/bin/env node
// git4kids on your own computer.
//   g4k            opens git4kids in the browser
//   g4k help       everything it can do from the terminal
import * as fs from "node:fs";
import * as path from "node:path";
import { command } from "./commands.ts";
import { Home, alive, readJsonFile, withLock, writeWhole } from "./home.ts";
import { openWith, serve } from "./server.ts";
import type { Running } from "./server.ts";
import { Shelf } from "./shelf.ts";

interface Note { port: number; pid: number }

/** Talks to git4kids if it is running already, and runs it for a moment if it is not. */
async function reach(home: Home, port: number, every: number): Promise<{ at: string; running: Running | null }> {
  const lock = path.join(home.data, "starting.lock");
  const found = readJsonFile<Note | null>(home.portFile, null);
  if (found && alive(found.pid)) {
    const at = `http://127.0.0.1:${found.port}`;
    const ok = await fetch(`${at}/api/hello`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
    if (ok) return { at, running: null };
  }
  const shelf = withLock(lock, () => {
    const now = readJsonFile<Note | null>(home.portFile, null);
    if (now && now.pid !== found?.pid && alive(now.pid)) return null;
    writeWhole(home.portFile, JSON.stringify({ port: 0, pid: process.pid } satisfies Note));
    return new Shelf(home);
  });
  if (!shelf) { await new Promise((r) => setTimeout(r, 500)); return reach(home, port, every); }
  const running = await serve(shelf, port, every).catch((e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? serve(shelf, 0, every) : Promise.reject(e)));
  writeWhole(home.portFile, JSON.stringify({ port: running.port, pid: process.pid } satisfies Note));
  return { at: `http://127.0.0.1:${running.port}`, running };
}

const args = process.argv.slice(2);
const home = new Home();
const stop = async (running: Running | null) => {
  if (!running) return;
  await running.close();
  fs.rmSync(home.portFile, { force: true });
};

if (!args.length || args[0] === "open" || args[0] === "--no-open") {
  const { at, running } = await reach(home, Number(process.env.GIT4KIDS_PORT ?? 4224), 1000);
  const da = home.settings.lang === "da";
  console.log(running
    ? (da ? `git4kids kører på ${at}\nDine projekter ligger i ${home.projects}\nLad dette vindue stå åbent. Tryk Ctrl+C for at lukke.` : `git4kids is running at ${at}\nYour projects are in ${home.projects}\nLeave this window open. Press Ctrl+C to close.`)
    : (da ? `git4kids kører allerede på ${at}` : `git4kids is already running at ${at}`));
  if (!args.includes("--no-open")) openWith(at);
  if (running) {
    let closing = false;
    const bye = () => { if (closing) return; closing = true; void stop(running).then(() => process.exit(0)); };
    process.on("SIGINT", bye);
    process.on("SIGTERM", bye);
    process.on("SIGHUP", bye);
  }
} else {
  const { at, running } = await reach(home, 0, 60_000);
  let code = 1;
  try { code = await command(args, at, home); } finally { await stop(running); }
  process.exitCode = code;
}
