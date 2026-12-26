#!/usr/bin/env node
// Runs a hub. Everything it needs to know comes from the surroundings:
//   GIT4KIDS_HUB_DATA    where everything is kept (default ./data)
//   GIT4KIDS_HUB_SECOND  a second place, on another disk
//   GIT4KIDS_HUB_PORT    default 4225;  GIT4KIDS_HUB_HOST  default 127.0.0.1
//   GIT4KIDS_HUB_PROXY   set to 1 when it sits behind something that speaks https
//   GIT4KIDS_HUB_INVITE  a word teachers need to start a class; leave out to let anyone
import * as path from "node:path";
import { serveHub } from "./server.ts";

const env = process.env;
const hub = await serveHub({
  dir: path.resolve(env.GIT4KIDS_HUB_DATA ?? "data"),
  second: env.GIT4KIDS_HUB_SECOND ? path.resolve(env.GIT4KIDS_HUB_SECOND) : undefined,
  port: Number(env.GIT4KIDS_HUB_PORT ?? 4225),
  host: env.GIT4KIDS_HUB_HOST ?? "127.0.0.1",
  proxied: env.GIT4KIDS_HUB_PROXY === "1",
  invite: env.GIT4KIDS_HUB_INVITE || undefined,
});
console.log(`The hub is running at http://${env.GIT4KIDS_HUB_HOST ?? "127.0.0.1"}:${hub.port}`);
let closing = false;
const stop = () => { if (closing) return; closing = true; void hub.close().then(() => process.exit(0)); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
