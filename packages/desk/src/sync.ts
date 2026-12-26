// How two copies of a pile become one: each says what it has, and gets what it lacks.
// It cannot clash, it can stop halfway, and doing it twice changes nothing.
import { goodRecord, hashOf } from "@git4kids/core";
import type { Project } from "@git4kids/core";
import { Oops } from "./desk.ts";

export interface Diff { records: string[]; want: string[]; blobs: string[]; next: number; epoch: string }
export interface News { again?: true; records: string[]; blobs: string[]; next: number }

const EPOCH = hashOf(`${Date.now()}|${Math.random()}`).slice(0, 12);
export const printOf = (line: string): string => hashOf(line).slice(0, 24);

export function diffFor(p: Project, have: string[]): Diff {
  const theirs = new Set(have), ours = new Set(p.fingerprints());
  return { records: p.recordsMissingFrom(theirs), want: have.filter((h) => !ours.has(h)), blobs: p.store.blobs(), next: p.store.records().length, epoch: EPOCH };
}

export function newsFor(p: Project, after: number, epoch: string): News {
  const all = p.store.records();
  if (epoch !== EPOCH || after > all.length) return { again: true, records: [], blobs: [], next: 0 };
  return { records: all.slice(after), blobs: after === all.length ? [] : p.store.blobs(), next: all.length };
}

/** Lets in what is new and well made. Anything else is refused as a whole, so nothing is half there. */
export function takeRecords(p: Project, records: unknown): string[] {
  if (!Array.isArray(records) || records.length > 100_000 || records.some((r) => typeof r !== "string")) throw new Oops("That is not a pile");
  const bad = (records as string[]).find((r) => !goodRecord(r));
  if (bad !== undefined) throw new Oops("Something in there is not made by git4kids");
  for (const r of records as string[]) {
    if (r.startsWith('{"t":"info"') && (JSON.parse(r) as { info: { id: string } }).info.id !== p.info.id) throw new Oops("That belongs to another project");
  }
  const ours = new Set(p.fingerprints());
  const fresh = (records as string[]).filter((r) => !ours.has(printOf(r)));
  p.absorb(fresh);
  return fresh;
}

export const neededBlobs = (p: Project, hashes: unknown): string[] =>
  (Array.isArray(hashes) ? hashes : []).filter((h): h is string => typeof h === "string" && /^[0-9a-f]{64}$/.test(h) && !p.store.hasBlob(h));

export function takeBlob(p: Project, hash: string, data: Uint8Array): void {
  if (hashOf(data) !== hash) throw new Oops("That picture or sound was damaged on the way");
  p.store.add([], [data]);
}
