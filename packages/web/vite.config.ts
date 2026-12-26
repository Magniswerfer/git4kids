import { cpSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const need = createRequire(import.meta.url);

/** Everything the screens use is on the computer. Nothing is fetched from anywhere else. */
const vendor = {
  name: "vendor",
  buildStart() {
    mkdirSync(resolve(here, "public/vendor"), { recursive: true });
    cpSync(need.resolve("@turbowarp/scaffolding/with-music"), resolve(here, "public/vendor/scaffolding.js"));
    cpSync(resolve(dirname(need.resolve("blockly")), "media"), resolve(here, "public/vendor/blockly"), { recursive: true });
  },
};

export default defineConfig({
  root: here,
  plugins: [vendor, react()],
  build: { rollupOptions: { input: { index: resolve(here, "index.html"), player: resolve(here, "player.html"), run: resolve(here, "run.html") } }, chunkSizeWarningLimit: 3000 },
  server: { proxy: { "/api": { target: `http://127.0.0.1:${process.env.GIT4KIDS_PORT ?? 4224}`, changeOrigin: true, headers: { origin: `http://127.0.0.1:${process.env.GIT4KIDS_PORT ?? 4224}` } } } },
});
