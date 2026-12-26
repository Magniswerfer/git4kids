// Short months of teamwork, checked for the promise: nothing anybody made is lost, every file can
// be opened, and all computers end up with the same. `npm run month` plays the long ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SETUPS, month } from "./month.ts";

for (const s of SETUPS) test(`a team for a week: ${s.name}`, () => {
  for (const seed of [11, 12]) {
    const r = month({ ...s, sessions: 5, edits: 12 }, seed);
    assert.equal(r.kept, 0, `everything could be taken apart: ${r.trouble.join("\n")}`);
  }
});
