// The promise "you cannot lose work", tried in a real browser with a program that is really killed.
//   npm run test:browser          (needs Playwright and its Chromium)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { console.error("Playwright is not here. Get it with: npm install --no-save playwright && npx playwright install chromium"); process.exit(1); }

const MAIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/main.ts");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "g4k-web-")), downloads = path.join(root, "downloads"), projects = path.join(root, "projects");
fs.mkdirSync(downloads);
const port = await new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const at = `http://127.0.0.1:${port}`;
let program, browser, page;

const start = async () => {
  program = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", MAIN, "--no-open"], { env: { ...process.env, GIT4KIDS_DATA: path.join(root, "data"), GIT4KIDS_HOME: projects, GIT4KIDS_DOWNLOADS: downloads, GIT4KIDS_PORT: String(port), LANG: "en_GB.UTF-8", LC_ALL: "en_GB.UTF-8" }, stdio: "ignore" });
  for (let i = 0; i < 100; i++) { try { await fetch(`${at}/api/hello`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error("the program did not start");
};
/** As when the power goes: no chance to tidy up. */
const kill = () => new Promise((ok) => { program.on("exit", ok); program.kill("SIGKILL"); });
const open = async () => {
  browser = await chromium.launchPersistentContext(path.join(root, "browser"), { viewport: { width: 1300, height: 850 }, locale: "en-GB", permissions: ["microphone"], args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  page = browser.pages()[0] ?? await browser.newPage();
  page.setDefaultTimeout(15_000);
};
const until = async (what, fn) => { for (let i = 0; i < 120; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
const file = () => path.join(projects, "Guess", "guess.py");
const kept = (s) => fs.existsSync(file()) && fs.readFileSync(file(), "utf8").includes(s);
const write = async (s) => { await page.click(".cm-content"); await page.keyboard.press("Control+End"); await page.keyboard.type(s); };
const toBook = async () => { await page.goto(at); await page.click("text=Guess"); await page.waitForSelector(".cm-content"); };

before(async () => { await start(); await open(); });
after(async () => { await browser?.close(); await kill(); fs.rmSync(root, { recursive: true, force: true }); });

test("from nothing to a project that saves itself", async () => {
  await page.goto(at);
  await page.fill(".first input", "Ada");
  await page.click("text=Open my shelf");
  await page.click("text=New project");
  await page.click(".kinds >> text=Python");
  await page.fill("#new .field input", "Guess");
  await page.click("text=Make it");
  await page.waitForSelector(".cm-content");
  await write("\n# one");
  await until("typing ends up in the folder", () => kept("# one"));
  await until("and the screen says so", async () => (await page.textContent(".kept")) === "Saved");
});

test("the tab is closed in the middle of a word", async () => {
  await write("\n# two");
  await page.close();
  page = await browser.newPage();
  await until("it is in the folder all the same", () => kept("# two"));
});

test("the program dies while somebody types", async () => {
  await toBook();
  await kill();
  await write("\n# three");
  await page.waitForSelector(".kept.away");
  await write("\n# four");
  await start();
  await until("all of it arrives when the program is back", () => kept("# three") && kept("# four"));
  assert.equal(fs.readFileSync(file(), "utf8").split("# three").length, 2, "and only once");
});

test("the program and the browser both die", async () => {
  await toBook();
  await kill();
  await write("\n# five");
  await page.waitForTimeout(200);
  await browser.close();
  await start();
  await open();
  await toBook();
  await until("it is handed over the next time", () => kept("# five"));
  assert.match(await page.textContent(".cm-content"), /# five/);
});

test("somebody saves the file in another program at the same time", async () => {
  await write("\n# six");
  fs.writeFileSync(file(), `# from Thonny\n${fs.readFileSync(file(), "utf8")}`);
  await until("both are there", () => kept("# six") && kept("# from Thonny"));
  await until("and on the screen", async () => /# from Thonny/.test(await page.textContent(".cm-content")) && /# six/.test(await page.textContent(".cm-content")));
});

test("a try-out is kept, with a reason, and one step is switched off", async () => {
  await page.click("text=Try an idea");
  await page.fill("#try input", "shout");
  await page.click("text=Start trying");
  await page.waitForSelector(".trying");
  await page.waitForTimeout(400);
  await write("\nprint('HEY')");
  await until("the try-out has its own folder", () => fs.existsSync(path.join(projects, "Guess - shout", "guess.py")) && fs.readFileSync(path.join(projects, "Guess - shout", "guess.py"), "utf8").includes("HEY"));
  assert.ok(!kept("HEY"), "the project has not changed");
  await page.click("text=Keep it");
  await page.fill("#decide textarea", "It is funnier");
  await page.click(".sheet footer .main");
  await until("now it has", () => kept("HEY"));
  await page.waitForSelector("text=It is funnier");
  await page.click('.log li:has-text("kept the idea shout") .switch');
  await until("switched off", () => !kept("HEY"));
  assert.ok(kept("# six"), "and nothing else went with it");
  await page.click('.log li:has-text("kept the idea shout") .switch');
  await until("switched on", () => kept("HEY"));
});

test("half a thought survives a closed window, and a voice can be put in the logbook", async () => {
  await page.fill(".composer textarea", "I think the");
  await page.waitForTimeout(300);
  await page.close();
  page = await browser.newPage();
  await toBook();
  await until("the draft is there", async () => (await page.inputValue(".composer textarea")) === "I think the");
  await page.fill(".composer textarea", "I think the number is too hard");
  await page.click('[aria-label="Speak"]');
  await page.waitForTimeout(2200);
  await page.click(".tape .main");
  await page.waitForSelector(".attached audio");
  await page.click(".composer [type=submit]");
  await page.waitForSelector(".entry.sound audio");
  assert.ok(await page.$eval(".entry.sound audio", (a) => new Promise((ok) => { if (a.readyState) ok(true); a.onloadedmetadata = () => ok(true); a.onerror = () => ok(false); a.load(); })), "and it can be played");
});

test("what was taken away is found again, and is back with one press", async () => {
  await page.click("text=Take this file away");
  await page.click(".sheet footer .main");
  await until("the file is gone from the folder", () => !fs.existsSync(file()));
  await page.click(".log-tools >> text=Find");
  await page.fill(".sheet .field input", "# three");
  await page.click(".hits li:has-text('# three') >> text=Get it back");
  await until("all of it is back", () => kept("# three") && kept("HEY") && kept("# from Thonny"));
  await page.waitForSelector("text=got the file guess.py back");
});

test("a web game: the editor adds nothing of its own, and a mistake is told where it is", async () => {
  await page.goto(at);
  await page.click("text=New project");
  await page.click(".kinds >> text=Web page");
  await page.fill("#new .field input", "Boom");
  await page.click("text=Make it");
  await page.click('.files button:has-text("game.js")');
  await page.waitForSelector(".cm-content");
  const game = path.join(projects, "Boom", "game.js"), was = fs.readFileSync(game, "utf8").trimEnd();
  await page.click(".cm-content");
  await page.keyboard.press("Control+End");
  // A name that begins like one that is known already, with Enter at the end of the line: what is written is what comes.
  await page.keyboard.type("function sco() {\nlet doc = 1;\ndoc\n}\nsco();\nboom();\n", { delay: 30 });
  await until("saved", () => fs.readFileSync(game, "utf8").includes("boom();"));
  const now = fs.readFileSync(game, "utf8");
  assert.equal(now.slice(was.length).trim(), "function sco() {\n  let doc = 1;\n  doc\n}\nsco();\nboom();");
  await page.click(".code-bar >> text=Run");
  const line = now.slice(0, now.indexOf("boom()")).split("\n").length;
  await page.waitForSelector(`.said >> text=game.js, line ${line}: boom is not defined`);
  await page.click(".acts >> text=Undo");
  await page.waitForSelector("text=Something has changed. Press Run to see it.");
  await page.goto(at);
  await page.click("text=Guess");
});

test("a picture of the game goes in the logbook, from Scratch and from blocks", async () => {
  const make = async (kind, name) => { await page.goto(at); await page.click("text=New project"); await page.click(`.kinds >> text=${kind}`); await page.fill("#new .field input", name); await page.click("text=Make it"); await page.waitForSelector(".composer"); };
  const drawn = (sel) => page.$eval(sel, async (img) => { await img.decode(); const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return new Set(new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer)).size; });
  await make("Scratch", "Crab");
  await page.click(".player-bar >> text=Picture");
  await page.waitForSelector(".attached img");
  assert.ok(await drawn(".attached img") > 5, "there is something on it, also when the game stands still");
  await page.click(".composer [type=submit]");
  await page.waitForSelector(".entry.picture img");
  await make("Blocks", "Snow");
  await page.waitForSelector(".blocklyDraggable");
  await page.click(".code-bar >> text=Run");
  await page.waitForTimeout(800);
  await page.click(".room >> text=Picture");
  await page.waitForSelector(".attached img");
  assert.ok(await drawn(".attached img") > 1);
});

test("nothing of this ever left the computer", async () => {
  const away = [];
  page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:|about:)/.test(r.url())) away.push(r.url()); });
  await toBook();
  await page.goto(`${at}/p/${page.url().split("/p/")[1]}/show`);
  await page.waitForTimeout(800);
  assert.deepEqual(away, []);
});
