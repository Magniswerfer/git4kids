// Saves as fast as it can and says so each time, until it is killed.
import * as fs from "node:fs";
import { MAIN, Project, text, utf8 } from "../src/index.ts";
import { FileStore } from "../src/node.ts";

const file = process.argv[2];
const store = new FileStore(file);
const p = store.records().length > 1
  ? Project.open(store, "d")
  : Project.create(store, "d", "Ada", { id: "p", name: "P", kind: "code", color: "" }, new Map([["count.txt", utf8("1\n")]]));
let t = p.filesAt(MAIN).has("count.txt") ? text(p.filesAt(MAIN).get("count.txt")!) : "";
for (let i = t.split("\n").length; ; i++) {
  t += `${i}\n`;
  p.save(MAIN, new Map([["count.txt", utf8(t)]]), { who: "Ada", base: p.view(MAIN).seen });
  fs.writeSync(1, `${i}\n`);
}
