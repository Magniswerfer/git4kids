// Records can arrive from other people's computers. Before one is let into a pile it is
// checked to be shaped like a record, so that nobody can send something that jams a project.
type J = Record<string, unknown>;

const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown, most = 400): v is string => typeof v === "string" && v.length <= most;
const isInt = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isName = (v: unknown): v is string => isStr(v, 300) && !["__proto__", "constructor", "prototype"].includes(v);
const isSeen = (v: unknown): boolean => isObj(v) && Object.keys(v).length < 5000 && Object.entries(v).every(([k, n]) => isName(k) && isInt(n));
const isSpot = (v: unknown): boolean => isObj(v) && isName(v.in) && isName(v.slot) && Array.isArray(v.after) && v.after.length < 10 && v.after.every((x) => x === null || isName(x)) && (v.before === undefined || isName(v.before));
const names = (v: unknown): boolean => Array.isArray(v) && v.length <= 200_000 && v.every(isName);

function isOp(v: unknown): boolean {
  if (!isObj(v)) return false;
  switch (v.o) {
    case "add": return isName(v.id) && isStr(v.kind, 40) && isSpot(v.at) && isObj(v.props) && Object.keys(v.props).every(isName) && (v.near === undefined || (Array.isArray(v.near) && v.near.length === 2 && v.near.every((x) => typeof x === "string")));
    case "set": return isName(v.id) && isName(v.key) && v.to !== undefined;
    case "move": return isName(v.id) && isSpot(v.at);
    case "del": case "back": case "both": return names(v.ids);
    case "rename": return isName(v.file) && isName(v.from) && isName(v.to);
    case "off": case "on": return names(v.changes);
    case "join": return isName(v.lane) && isSeen(v.with);
    default: return false;
  }
}

export function goodRecord(line: string): boolean {
  if (line.length > 40_000_000 || line.includes("\n")) return false;
  let r: unknown;
  try { r = JSON.parse(line); } catch { return false; }
  if (!isObj(r)) return false;
  if (r.t === "change") {
    const c = r.c;
    if (!isObj(c) || !isName(c.stream) || !/^[\w-]+~[\w.-]+$/.test(c.stream) || !isInt(c.n) || c.n < 1 || c.n > 50_000_000 || c.id !== `${c.stream}#${c.n}`) return false;
    if (!isInt(c.at) || typeof c.when !== "number" || !Number.isFinite(c.when) || !isStr(c.who, 100) || !isSeen(c.seen)) return false;
    // Nobody can have seen their own future.
    if (((c.seen as Record<string, number>)[c.stream] ?? 0) >= c.n) return false;
    return Array.isArray(c.ops) && c.ops.every(isOp) && (c.prev === undefined || isStr(c.prev, 20)) && (c.did === undefined || isObj(c.did)) && (c.stamp === undefined || isInt(c.stamp));
  }
  if (!isInt(r.at) || !isStr(r.by, 200)) return false;
  if (r.t === "lane") return isObj(r.lane) && isStr(r.lane.id, 60) && /^[\w-]+$/.test(r.lane.id) && isStr(r.lane.name, 200) && isStr(r.lane.who, 100) && isStr(r.lane.is, 10) && (r.lane.upto === undefined || isSeen(r.lane.upto)) && (r.lane.on === undefined || (isStr(r.lane.on, 60) && r.lane.on !== r.lane.id));
  if (r.t === "page") return (r.who === undefined || isStr(r.who, 100)) && (r.back === undefined || isInt(r.back)) && isObj(r.page) && isStr(r.page.id, 60) && isStr(r.page.kind, 20) && isStr(r.page.who, 100) && isStr(r.page.lane, 60) && Number.isFinite(r.page.when) && (r.page.text === undefined || isStr(r.page.text, 200_000)) && (r.page.blob === undefined || /^[0-9a-f]{64}$/.test(String(r.page.blob))) && (r.page.moment === undefined || isSeen(r.page.moment));
  if (r.t === "star") return isObj(r.star) && isStr(r.star.id, 60) && isStr(r.star.name, 200) && isStr(r.star.lane, 60) && isStr(r.star.who, 100) && isSeen(r.star.moment) && Number.isFinite(r.star.when);
  if (r.t === "info") return isObj(r.info) && isStr(r.info.id, 64) && isStr(r.info.name, 200) && isStr(r.info.kind, 30) && isStr(r.info.color, 30) && Array.isArray(r.info.chapters) && r.info.chapters.length <= 100 && r.info.chapters.every((c) => isObj(c) && isStr(c.id, 60) && isStr(c.name, 200));
  return false;
}
