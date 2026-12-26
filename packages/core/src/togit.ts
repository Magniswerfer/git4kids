// A way out: turns a project into a real Git repository, so that nothing a kid has made
// is stuck in here on the day they start using what grown-up developers use.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { zipSync } from "fflate";
import { hashOf, utf8 } from "./bytes.ts";
import { MAIN } from "./project.ts";
import type { Files, Project } from "./project.ts";
import { stepsOf } from "./story.ts";
import type { Step } from "./story.ts";
import type { Seen } from "./types.ts";

export interface GitWords {
  /** One line about what happened in a step. */
  step: (s: Step) => string;
  joined: (name: string) => string;
  /** For the last commit of an idea, when the project has moved on meanwhile. */
  along: string;
}

/** `files` is a folder with a `.git` in it, ready to be put on disk or in a zip. */
export function toGit(p: Project, words: GitWords): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const put = (type: string, body: Uint8Array): string => {
    const whole = Buffer.concat([utf8(`${type} ${body.length}\0`), body]);
    const id = createHash("sha1").update(whole).digest("hex");
    const at = `.git/objects/${id.slice(0, 2)}/${id.slice(2)}`;
    if (!out.has(at)) out.set(at, deflateSync(whole));
    return id;
  };

  const trees = new Map<string, string>();
  const tree = (files: Files): string => {
    const key = hashOf([...files].map(([n, b]) => `${n}\0${hashOf(b)}`).sort().join("\n"));
    let id = trees.get(key);
    if (!id) trees.set(key, (id = folder([...files].map(([n, b]) => [n.split("/").filter((x) => x && x !== "." && x !== ".." && x.toLowerCase() !== ".git"), b]))));
    return id;
  };
  const folder = (files: [string[], Uint8Array][]): string => {
    const rows = new Map<string, { mode: string; id: string }>();
    const inner = new Map<string, [string[], Uint8Array][]>();
    for (const [path, b] of files) {
      if (path.length === 1) rows.set(path[0], { mode: "100644", id: put("blob", b) });
      else if (path.length) inner.set(path[0], [...(inner.get(path[0]) ?? []), [path.slice(1), b]]);
    }
    for (const [name, list] of inner) rows.set(name, { mode: "40000", id: folder(list) });
    const order = (n: string) => Buffer.from(rows.get(n)!.mode === "40000" ? `${n}/` : n);
    const names = [...rows.keys()].sort((a, b) => Buffer.compare(order(a), order(b)));
    return put("tree", Buffer.concat(names.flatMap((n) => [utf8(`${rows.get(n)!.mode} ${n}\0`), Buffer.from(rows.get(n)!.id, "hex")])));
  };

  const person = (who: string, when: number): string => {
    const name = who.replace(/[<>\n]/g, "").trim() || "someone";
    const mail = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "someone";
    return `${name} <${mail}@git4kids.invalid> ${Math.floor(when / 1000)} +0000`;
  };
  const commit = (files: Files, parents: string[], who: string, when: number, message: string): string =>
    put("commit", utf8([`tree ${tree(files)}`, ...parents.map((x) => `parent ${x}`), `author ${person(who, when)}`, `committer ${person(who, when)}`, "", message, ""].join("\n")));

  // All lanes at once, in the order things happened, so that whatever a commit
  // builds on has always been written already.
  const has = (seen: Seen, id: string): boolean => (seen[id.slice(0, id.lastIndexOf("#"))] ?? 0) >= Number(id.slice(id.lastIndexOf("#") + 1));
  const grow = (seen: Seen, more: Seen): void => { for (const k in more) if ((seen[k] ?? 0) < more[k]) seen[k] = more[k]; };
  const heads = new Map<string, { id: string; seen: Seen; last: Step }>();
  const steps = [...p.lanes.keys()].flatMap((l) => stepsOf(p, l)).sort((a, b) => a.end - b.end);
  const written: { step: Step; id: string }[] = [];
  for (const s of steps) {
    const mine = heads.get(s.lane);
    const seen: Seen = { ...mine?.seen };
    let head = mine?.id;
    const on = p.lanes.get(s.lane)?.on;
    // A try-out grows out of the last commit that was there when it began.
    if (!mine && on !== undefined) head = written.filter((w) => w.step.lane === on && w.step.changes.some((c) => has(s.before, c))).at(-1)?.id;
    grow(seen, s.before);
    grow(seen, s.after);
    const parents = head ? [head] : [];
    let message = words.step(s);
    for (const id of s.changes) for (const op of p.change(id)?.did?.k === "back" ? [] : p.change(id)?.ops ?? []) if (op.o === "join") {
      grow(seen, op.with);
      const other = heads.get(op.lane)?.id;
      if (other && !parents.includes(other)) parents.push(other);
      message = words.joined(p.lanes.get(op.lane)?.name ?? op.lane);
    }
    const id = commit(p.filesAt(s.lane, seen), parents, s.who, s.end, message);
    heads.set(s.lane, { id, seen, last: s });
    written.push({ step: s, id });
  }
  // The last commit is exactly what is there now, whatever order things arrived in.
  // An idea has what is new in the project too: that makes it a merge, as it would have been in Git.
  const depth = (l: string, hops = 0): number => { const on = p.lanes.get(l)?.on; return on === undefined || hops > 50 ? hops : depth(on, hops + 1); };
  for (const [lane, h] of [...heads].sort((a, b) => depth(a[0]) - depth(b[0]))) {
    const now = p.filesAt(lane);
    if (sameFiles(now, p.filesAt(lane, h.seen))) continue;
    const on = p.lanes.get(lane)?.on, under = on === undefined ? undefined : heads.get(on);
    h.id = commit(now, under ? [h.id, under.id] : [h.id], h.last.who, Math.max(h.last.end, under?.last.end ?? 0), under ? words.along : words.step(h.last));
  }

  const names = new Map<string, string>([[MAIN, "main"]]);
  for (const l of p.lanes.values()) {
    if (l.id === MAIN) continue;
    const plain = l.name.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa").normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "idea";
    let name = plain;
    for (let n = 2; [...names.values()].includes(name); n++) name = `${plain}-${n}`;
    names.set(l.id, name);
  }
  for (const [lane, name] of names) { const id = heads.get(lane)?.id; if (id) out.set(`.git/refs/heads/${name}`, utf8(`${id}\n`)); }
  for (const s of p.stars.values()) {
    if (s.removed) continue;
    const tag = s.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "star";
    const id = written.filter((w) => w.step.lane === s.lane && w.step.changes.some((c) => has(s.moment, c))).at(-1)?.id;
    if (id) out.set(`.git/refs/tags/${tag}`, utf8(`${id}\n`));
  }
  out.set(".git/HEAD", utf8("ref: refs/heads/main\n"));
  out.set(".git/config", utf8("[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n"));
  const now = p.filesAt(MAIN);
  for (const [n, b] of now) out.set(n, b);
  out.set(".git/index", indexOf([...now].map(([n, b]) => [n, b.length, put("blob", b)])));
  return out;
}

/** Git's list of what is in the folder, so that a fresh copy counts as unchanged. */
function indexOf(files: [string, number, string][]): Uint8Array {
  const rows = files.map(([name, size, id]) => ({ name: Buffer.from(name), size, id })).sort((a, b) => Buffer.compare(a.name, b.name));
  const head = Buffer.alloc(12);
  head.write("DIRC");
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(rows.length, 8);
  const body = rows.map(({ name, size, id }) => {
    const row = Buffer.alloc(Math.ceil((62 + name.length + 1) / 8) * 8);
    row.writeUInt32BE(0o100644, 24);
    row.writeUInt32BE(size, 36);
    row.write(id, 40, "hex");
    row.writeUInt16BE(Math.min(name.length, 0xfff), 60);
    name.copy(row, 62);
    return row;
  });
  const all = Buffer.concat([head, ...body]);
  return Buffer.concat([all, createHash("sha1").update(all).digest()]);
}

const sameFiles = (a: Files, b: Files): boolean => a.size === b.size && [...a].every(([n, x]) => b.has(n) && hashOf(b.get(n)!) === hashOf(x));

export const zipped = (files: Map<string, Uint8Array>, folder: string): Uint8Array =>
  zipSync(Object.fromEntries([...files].map(([n, b]) => [`${folder}/${n}`, n.startsWith(".git/objects/") ? [b, { level: 0 as const }] : b])), { mtime: new Date(1980, 0, 2) });
