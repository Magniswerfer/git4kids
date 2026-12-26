// Who is who on the hub. Kids have a first name, a class and a secret word: no email, no last
// name, no birthday. Only teachers have an email address.
import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Oops } from "@git4kids/desk";

export interface PersonRow { id: string; room: string | null; name: string; role: "pupil" | "teacher"; mail: string | null; lang: "en" | "da"; made: number; came: number }
export interface RoomRow { id: string; name: string; code: string; teacher: string; open: number; made: number }
export interface ProjectRow { id: string; room: string | null; shown: number; made: number; by: string; erased: number }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, room TEXT, name TEXT NOT NULL, role TEXT NOT NULL, mail TEXT UNIQUE, word TEXT NOT NULL, lang TEXT NOT NULL, made INTEGER NOT NULL, came INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_name ON people (room, name COLLATE NOCASE) WHERE room IS NOT NULL;
CREATE TABLE IF NOT EXISTS keys (print TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, made INTEGER NOT NULL, used INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE, teacher TEXT NOT NULL REFERENCES people, open INTEGER NOT NULL, made INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, room TEXT, shown INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL, by TEXT NOT NULL, erased INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS members (project TEXT NOT NULL REFERENCES projects ON DELETE CASCADE, person TEXT NOT NULL REFERENCES people ON DELETE CASCADE, PRIMARY KEY (project, person));
CREATE TABLE IF NOT EXISTS arrivals (project TEXT NOT NULL, print TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS by_project ON arrivals (project);
CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, room TEXT NOT NULL, project TEXT NOT NULL, page TEXT, person TEXT NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
`;

const newId = (): string => randomBytes(8).toString("hex");
const printOfKey = (key: string): string => createHash("sha256").update(key).digest("hex");
// No letters or digits that look like each other.
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = (): string => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
const WORDS = { da: "abe bil bjørn blomst bold drage due fisk frø giraf hane haj hest hval is kage kaktus kat krabbe lampe løve måne mus næse orm panda pære pingvin rose sol sten stjerne støvle tiger tog træ ugle vind æble".split(" "), en: "apple bear boat bread cloud cactus cat crab dragon duck fish frog giraffe hill horse island lamp lion moon mouse owl panda pear penguin river rocket rose shark snail star stone sun tiger train tree whale wind".split(" ") };
const newWord = (lang: "en" | "da"): string => {
  const w = WORDS[lang], a = randomInt(w.length), b = (a + randomInt(1, w.length)) % w.length;
  return `${w[a]} ${w[b]} ${randomInt(100, 1000)}`;
};

function hashWord(word: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(word.normalize("NFKC"), salt, 32).toString("hex")}`;
}
function sameWord(word: string, kept: string): boolean {
  const [salt, hash] = kept.split(":");
  return timingSafeEqual(scryptSync(word.normalize("NFKC"), Buffer.from(salt, "hex"), 32), Buffer.from(hash, "hex"));
}
const NOBODY = hashWord("nobody has this word");
const easy = (word: string): string => word.trim().toLowerCase();
const nameOf = (s: unknown): string => {
  const n = String(s ?? "").replace(/[&<>"\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
  if (!n) throw new Oops("A name is missing");
  return n;
};

export class People {
  readonly db: DatabaseSync;
  private tries = new Map<string, number[]>();

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
  }

  one<T>(sql: string, ...args: (string | number | null)[]): T | undefined { return this.db.prepare(sql).get(...args) as T | undefined; }
  all<T>(sql: string, ...args: (string | number | null)[]): T[] { return this.db.prepare(sql).all(...args) as T[]; }
  run(sql: string, ...args: (string | number | null)[]): void { this.db.prepare(sql).run(...args); }
  together<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.db.exec("COMMIT"); return r; } catch (e) { this.db.exec("ROLLBACK"); throw e; }
  }

  // ------------------------------------------------------------ coming in

  /** Ten wrong guesses in ten minutes, for one name or from one place, and it is time for a break. */
  private slow(...marks: string[]): () => void {
    const now = Date.now();
    if (this.tries.size > 50_000) this.tries.clear();
    for (const m of marks) if ((this.tries.get(m) ?? []).filter((t) => now - t < 600_000).length >= (m.startsWith("ip:") ? 60 : 10)) throw new Oops("Too many tries. Wait a few minutes.", 429);
    return () => { for (const m of marks) this.tries.set(m, [...(this.tries.get(m) ?? []).filter((t) => now - t < 600_000), now]); };
  }

  signIn(a: { code?: string; name?: string; mail?: string; word: string }, ip: string): PersonRow {
    const who = a.mail ? `mail:${easy(a.mail)}` : `${String(a.code ?? "").trim().toUpperCase()}:${easy(String(a.name ?? ""))}`;
    const failed = this.slow(who, `ip:${ip}`);
    const p = a.mail
      ? this.one<PersonRow & { word: string }>("SELECT * FROM people WHERE mail = ? AND role = 'teacher'", easy(a.mail))
      : this.one<PersonRow & { word: string }>("SELECT people.* FROM people JOIN rooms ON rooms.id = people.room WHERE rooms.code = ? AND people.name = ? COLLATE NOCASE", String(a.code ?? "").trim().toUpperCase(), String(a.name ?? "").trim());
    // The same work is done whether or not there is such a person, so nobody can find out who is here.
    const ok = sameWord(a.mail ? String(a.word ?? "") : easy(String(a.word ?? "")), p?.word ?? NOBODY);
    if (!p || !ok) { failed(); throw new Oops("The name and the secret word do not fit together", 401); }
    return p;
  }

  newPupil(a: { code: string; name: string; word: string; lang?: string }, ip: string): PersonRow {
    const failed = this.slow(`ip:${ip}`);
    const room = this.one<RoomRow>("SELECT * FROM rooms WHERE code = ?", String(a.code ?? "").trim().toUpperCase());
    if (!room || !room.open) { failed(); throw new Oops("There is no class with that code", 404); }
    const name = nameOf(a.name), word = easy(String(a.word ?? ""));
    if (word.length < 6) throw new Oops("The secret word has to have at least 6 characters");
    if (this.one("SELECT 1 FROM people WHERE room = ? AND name = ? COLLATE NOCASE", room.id, name) || easy(name) === easy(this.person(room.teacher)!.name)) throw new Oops("Somebody in the class has that name already", 409);
    const id = newId(), now = Date.now();
    this.run("INSERT INTO people VALUES (?, ?, ?, 'pupil', NULL, ?, ?, ?, ?)", id, room.id, name, hashWord(word), a.lang === "en" ? "en" : "da", now, now);
    return this.person(id)!;
  }

  newTeacher(a: { mail: string; name: string; word: string; room: string; lang?: string }): PersonRow {
    const mail = easy(String(a.mail ?? "")), name = nameOf(a.name);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Oops("That does not look like an email address");
    if (String(a.word ?? "").length < 10) throw new Oops("The password has to have at least 10 characters");
    if (this.one("SELECT 1 FROM people WHERE mail = ?", mail)) throw new Oops("That email is in use already", 409);
    const id = newId(), now = Date.now();
    return this.together(() => {
      this.run("INSERT INTO people VALUES (?, NULL, ?, 'teacher', ?, ?, ?, ?, ?)", id, name, mail, hashWord(a.word), a.lang === "en" ? "en" : "da", now, now);
      this.newRoom(id, a.room);
      return this.person(id)!;
    });
  }

  newRoom(teacher: string, name: string): string {
    const id = newId();
    for (;;) {
      const code = newCode();
      if (this.one("SELECT 1 FROM rooms WHERE code = ?", code)) continue;
      this.run("INSERT INTO rooms VALUES (?, ?, ?, ?, 1, ?)", id, nameOf(name), code, teacher, Date.now());
      return id;
    }
  }

  // ----------------------------------------------------------------- keys

  newKey(person: string): string {
    const key = randomBytes(32).toString("base64url"), now = Date.now();
    this.run("INSERT INTO keys VALUES (?, ?, ?, ?)", printOfKey(key), person, now, now);
    return key;
  }
  dropKey(key: string): void { this.run("DELETE FROM keys WHERE print = ?", printOfKey(key)); }
  /** Whose key is this? Keys that have not been used for half a year stop working. */
  holder(key: string | undefined): PersonRow | null {
    if (!key || key.length > 100) return null;
    const k = this.one<{ person: string; used: number }>("SELECT person, used FROM keys WHERE print = ?", printOfKey(key)), now = Date.now();
    if (!k || now - k.used > 183 * 86_400_000) return null;
    if (now - k.used > 3_600_000) this.run("UPDATE keys SET used = ? WHERE print = ?", now, printOfKey(key));
    const p = this.person(k.person) ?? null;
    if (p && now - p.came > 600_000) this.run("UPDATE people SET came = ? WHERE id = ?", now, p.id);
    return p;
  }

  person(id: string): PersonRow | undefined { return this.one<PersonRow>("SELECT id, room, name, role, mail, lang, made, came FROM people WHERE id = ?", id); }
  setLang(id: string, lang: string): void { this.run("UPDATE people SET lang = ? WHERE id = ?", lang === "en" ? "en" : "da", id); }

  // --------------------------------------------------------------- classes

  room(id: string): RoomRow | undefined { return this.one<RoomRow>("SELECT * FROM rooms WHERE id = ?", id); }
  roomsOf(p: PersonRow): RoomRow[] { return p.role === "teacher" ? this.all<RoomRow>("SELECT * FROM rooms WHERE teacher = ? ORDER BY made", p.id) : this.all<RoomRow>("SELECT * FROM rooms WHERE id = ?", p.room); }
  pupils(room: string): PersonRow[] { return this.all<PersonRow>("SELECT id, room, name, role, mail, lang, made, came FROM people WHERE room = ? ORDER BY name COLLATE NOCASE", room); }
  /** A forgotten word is not looked up, because it cannot be. The teacher gets a new one to hand over. */
  freshWord(person: string, lang: "en" | "da" = "da"): string {
    const word = newWord(lang);
    this.together(() => { this.run("UPDATE people SET word = ? WHERE id = ?", hashWord(word), person); this.run("DELETE FROM keys WHERE person = ?", person); });
    this.tries.clear();
    return word;
  }

  // -------------------------------------------------------------- projects

  project(id: string): ProjectRow | undefined { return this.one<ProjectRow>("SELECT * FROM projects WHERE id = ?", id); }
  addProject(id: string, by: PersonRow): void {
    this.together(() => { this.run("INSERT INTO projects (id, room, made, by) VALUES (?, ?, ?, ?)", id, by.room ?? this.roomsOf(by)[0]?.id ?? null, Date.now(), by.id); this.run("INSERT INTO members VALUES (?, ?)", id, by.id); });
  }
  members(project: string): PersonRow[] { return this.all<PersonRow>("SELECT people.id, people.room, name, role, mail, lang, people.made, came FROM people JOIN members ON members.person = people.id WHERE members.project = ? ORDER BY name", project); }
  isMember(project: string, person: string): boolean { return !!this.one("SELECT 1 FROM members WHERE project = ? AND person = ?", project, person); }
  projectsOf(person: string): string[] { return this.all<{ project: string }>("SELECT project FROM members JOIN projects ON projects.id = project WHERE person = ? AND erased = 0", person).map((r) => r.project); }

  close(): void { this.db.close(); }
}

/**
 * Feedback is read by others, so it must not carry things that let a stranger find a child.
 * This catches the plain cases. It does not replace a teacher who reads along.
 */
export function looksPrivate(text: string): boolean {
  const digits = text.replace(/(\d)[ .-](?=\d)/g, "$1");
  return /[^\s@]+@[^\s@]+\.[a-zæøå]{2,}/i.test(text) || /(?<!\d)(?:\+?45)?\d{8}(?!\d)/.test(digits) || /(?<!\d)\d{10}(?!\d)/.test(digits)
    || /\b[\p{L}.]+(vej|gade|allé|alle|stræde|vænget|parken|street|road|avenue)\s+\d+/iu.test(text) || /\b(snap(chat)?|insta(gram)?|tiktok|discord)\b[^.!?]{0,20}[:@]/i.test(text) || /(https?:\/\/|www\.)\S+/i.test(text);
}
