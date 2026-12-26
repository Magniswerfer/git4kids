import type { Raw } from "../look.ts";
import type { Thing } from "../types.ts";

export type Things = Map<string, Thing>;

/** The project as shown to people: the raw look, tidied so that it always runs. */
export interface Shown extends Raw {
  /** Things kept out of sight while a choice about them is open. */
  waiting: Set<string>;
  /** The same, for single settings of a thing. */
  waitingKeys: [string, string][];
  /** Which two were taken for two ideas for the same place. */
  clashes: [string, string][];
}

export interface ReadTo {
  /** The same file as it was before, so that things keep their identity. */
  was?: Thing;
  before: Things;
  /** Where to put the things that were read. */
  out: Things;
  mint: () => string;
  keepBlob: (bytes: Uint8Array) => string;
}

export interface Format {
  kind: string;
  /** Returns null when this is not a file of this kind after all. */
  read(name: string, bytes: Uint8Array, to: ReadTo): Thing | null;
  /** `stamp` is a number the file may carry along, unseen, so that it can be told later which version it was. */
  write(file: Thing, things: Things, blob: (hash: string) => Uint8Array, stamp?: number): Uint8Array;
  tidy?(file: Thing, shown: Shown): void;
  /** Do two files say the same thing? Left out when only identical bytes will do. */
  equal?(a: Uint8Array, b: Uint8Array): boolean;
  /** A bag of small fingerprints, for telling which earlier version a file grew from. */
  marks(bytes: Uint8Array): Map<string, number>;
  /** The same marks, taken from a file that is in the project already. Only worth having where writing the file out is slow. */
  marksOf?(file: Thing, things: Things): Map<string, number>;
}

export const extOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";

export function addMark(m: Map<string, number>, k: string): void {
  m.set(k, (m.get(k) ?? 0) + 1);
}
