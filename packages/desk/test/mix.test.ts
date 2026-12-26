// Two kids, two computers, and every button there is, pressed in any order. Whatever they do:
//   what somebody saved is there afterwards, and can be found and brought back for ever,
//   an idea looks the same after it was kept, and Undo takes exactly that back,
//   the logbook leaves nothing out, and both computers end up with the same project.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIN, ROOT, findIn, laneOf, stepsOf, text, utf8 } from "@git4kids/core";
import type { Project, Seen } from "@git4kids/core";
import { act } from "../src/desk.ts";
import { copyOf, later, make, together } from "./helpers.ts";

const LONG = Number(process.env.ROUNDS ?? 40), FIRST = Number(process.env.SEED ?? 1);
const NAME = "a.py";

export function play(seed: number): void {
  let n = seed * 7919 + 17, words = 0;
  const dice = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const pick = <T>(list: T[]): T => list[Math.floor(dice() * list.length)];
  const { p } = make("def start():\n    x = 1\n    go(x)\n\ndef stop():\n    end()\n");
  const kids = [{ who: "Ada", p }, { who: "Bo", p: copyOf(p, "dev1") }];
  const typed: { line: string; lane: string }[] = [], log: string[] = [];
  const read = (q: Project, lane: string) => { const f = q.filesAt(lane).get(NAME); return f ? text(f) : null; };
  // A file that was made anew and an old one that came back are two files.
  const anywhere = (q: Project, lane: string) => [...q.filesAt(lane).values()].map((b) => text(b)).join("\n");
  const fail = (why: string) => `seed ${seed}: ${why}\n${log.join("\n")}`;

  const edit = (was: string | null): string => {
    const lines = (was ?? "").split("\n").slice(0, -1), word = `w${seed}_${words++}()`;
    const at = Math.floor(dice() * (lines.length + 1)), d = dice();
    if (d < 0.6 || !lines.length) lines.splice(at, 0, word);
    else if (d < 0.8) lines[Math.min(at, lines.length - 1)] = word;
    else { lines.splice(Math.min(at, lines.length - 1), 1 + Math.floor(dice() * 2)); return lines.length ? `${lines.join("\n")}\n` : ""; }
    typed.push({ line: word, lane: "" });
    return `${lines.join("\n")}\n`;
  };

  for (let i = 0; i < 26; i++) {
    const kid = pick(kids), { who } = kid, q = kid.p, when = later(1000 + Math.floor(dice() * 40_000));
    const lanes = [...q.lanes.values()].filter((l) => l.is === "open").map((l) => l.id), lane = pick(lanes);
    const d = dice(), before = read(q, lane);
    if (d < 0.4) {
      const next = edit(before);
      log.push(`${who} saves in ${lane}: ${JSON.stringify(next)}`);
      q.save(lane, new Map([[NAME, utf8(next)]]), { who, base: q.view(lane).seen, when });
      assert.equal(read(q, lane), next, fail("what was saved is what is there"));
      const word = typed.at(-1);
      if (word && !word.lane) word.lane = lane;
    } else if (d < 0.5) {
      // An editor that has not noticed anything for a while.
      const moments = q.moments(lane), old: Seen = pick(moments.slice(-6)).seen, had = q.filesAt(lane, old).get(NAME);
      if (!had) continue;
      const word = `w${seed}_${words++}()`, next = `${text(had)}${word}\n`;
      log.push(`${who} saves an old one in ${lane}: ${JSON.stringify(next)}`);
      const f = q.shownAt(lane, old).things.get(ROOT)!.kids.files.find((id) => q.shownAt(lane, old).things.get(id)!.props.name === NAME)!, gone = !q.shown(lane).things.has(f);
      q.save(lane, new Map([[NAME, utf8(next)]]), { who, base: old, when });
      typed.push({ line: word, lane });
      assert.ok(anywhere(q, lane).includes(word), fail("what was saved is there"));
      // Two people may each have made a file with this name, and then it may have a number in its name.
      if (gone) assert.ok([...q.filesAt(lane).values()].some((b) => text(b) === next), fail("a file that had been taken away comes back whole"));
    } else if (d < 0.6) {
      const was = q.canUndo(lane, who);
      log.push(`${who} presses Undo in ${lane}`);
      act(q, who, { do: "undo", lane }, when);
      if (was) {
        act(q, who, { do: "redo", lane }, when);
        assert.equal(read(q, lane), before, fail("Redo after Undo changes nothing"));
        act(q, who, { do: "undo", lane }, when);
      }
    } else if (d < 0.66) { log.push(`${who} presses Redo in ${lane}`); act(q, who, { do: "redo", lane }, when); }
    else if (d < 0.76) {
      const s = pick(stepsOf(q, lane));
      if (!s) continue;
      log.push(`${who} switches ${s.off ? "on" : "off"} ${s.changes.join()} in ${lane}`);
      act(q, who, { do: s.off === "all" ? "on" : "off", lane, changes: s.changes }, when);
      const now = read(q, lane);
      act(q, who, { do: "undo", lane }, when);
      assert.equal(read(q, lane), before, fail("Undo turns the switch back"));
      act(q, who, { do: "redo", lane }, when);
      assert.equal(read(q, lane), now, fail("and Redo turns it again"));
    } else if (d < 0.8) {
      const to = pick(q.moments(lane)).seen, then = read(q, lane) === null ? null : q.filesAt(lane, to).get(NAME);
      log.push(`${who} goes back in ${lane}`);
      act(q, who, { do: "back", lane, moment: to }, when);
      if (then && lane === MAIN) assert.equal(read(q, lane), text(then), fail("Go back shows what was there"));
      const now = read(q, lane);
      if (now !== before) {
        act(q, who, { do: "undo", lane }, when);
        assert.equal(read(q, lane), before, fail("Undo after going back"));
        act(q, who, { do: "redo", lane }, when);
        assert.equal(read(q, lane), now, fail("Redo after going back"));
      }
    } else if (d < 0.86) { log.push(`${who} tries an idea`); if (lanes.length < 3) act(q, who, { do: "try", lane: MAIN, name: `Idea ${i}` }, when); }
    else if (d < 0.93) {
      if (lane === MAIN) continue;
      const project = read(q, MAIN), like = dice() < 0.5, { steps, returned } = q.wentWithout(lane);
      log.push(`${who} keeps ${lane}${like ? ", and the project is to be just like it" : ""}`);
      act(q, who, { do: "keep", lane, like }, when);
      const kept = read(q, MAIN), { off, spared } = q.view(MAIN);
      if (like || !(steps.length + returned.length)) assert.equal(kept, before, fail("what you saw in the idea is what you get"));
      else assert.ok(steps.every((c) => !off.has(c.id)) && returned.every((c) => off.has(c.id) || spared.has(c.id)), fail("what has happened in the project since stays"));
      act(q, who, { do: "undo", lane: MAIN }, when);
      assert.equal(read(q, MAIN), project, fail("Undo takes the whole idea out again"));
      assert.equal(read(q, lane), before, fail("and it is what it was"));
      act(q, who, { do: "redo", lane: MAIN }, when);
      assert.equal(read(q, MAIN), kept, fail("and Redo puts it back in"));
    } else { log.push("they put their work together"); together(...kids.map((k) => k.p)); }

    // The logbook as somebody has it on the screen all the time, and as it would be after starting again.
    const fresh = copyOf(q, "dev9");
    assert.deepEqual(stepsOf(q, lane), stepsOf(fresh, lane), fail("the logbook is the same after a restart"));
    assert.deepEqual(q.filesAt(lane), fresh.filesAt(lane), fail("so is the project"));
  }

  together(...kids.map((k) => k.p));
  const [a, b] = kids.map((k) => k.p);
  for (const l of a.lanes.keys()) assert.deepEqual(a.filesAt(l), b.filesAt(l), fail(`both computers show the same in ${l}`));
  for (const { line, lane } of typed) if (lane !== MAIN && a.lane(lane).is === "kept") assert.ok(findIn(a, MAIN, line)[0], fail(`${line} was typed in an idea that was kept, so the project has it`));
  for (const { line, lane } of typed) {
    const hit = findIn(a, lane, line)[0];
    assert.ok(hit, fail(`${line} can be found`));
    if (hit.still) continue;
    act(a, "Ada", { do: "again", lane, change: hit.change!, thing: hit.thing! }, later());
    assert.ok(anywhere(a, lane).includes(line), fail(`${line} can be brought back in ${lane}`));
    assert.equal(findIn(a, lane, line)[0].still, true, fail(`${line} is there again`));
    if (dice() < 0.5) act(a, "Ada", { do: "undo", lane }, later());
  }
  // Every piece of work is in some step, so that it has a switch.
  for (const l of a.lanes.keys()) {
    const told = new Set(stepsOf(a, l).flatMap((s) => s.changes));
    const stood = typed.filter((t) => t.lane === l).map((t) => findIn(a, l, t.line)[0]).filter((h) => h?.still && h.change && laneOf(h.change.split("#")[0]) === l);
    for (const h of stood) assert.ok(told.has(h.change!), fail(`${h.text} is in the logbook`));
  }
}

test("any mix of buttons, on two computers", () => {
  for (let s = FIRST; s < FIRST + LONG; s++) play(s);
});
