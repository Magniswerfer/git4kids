// The words this system is built from.
//
//   thing    something a kid can point at: a sprite, a block, a line of code, a picture
//   change   something a person did to things, a few seconds' worth. Never edited, never removed.
//   pile     all the changes ever made to a project
//   lane     a way of looking at the pile: "main", or a try-out on top of it
//   choice   two people set the same thing to different values; pick either, any time
//
// The project you see is worked out from the pile. Putting two piles together is
// just putting them together, so it cannot fail and the order never matters.

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** For each stream of changes, how far along it we have got. */
export type Seen = Record<string, number>;

export interface Thing {
  id: string;
  kind: string;
  props: Record<string, Json>;
  kids: Record<string, string[]>;
}

export interface Tree {
  things: Map<string, Thing>;
}

/** Where to put something: after the first of `after` we can find, else before `before`, else last. */
export interface Spot {
  in: string;
  slot: string;
  after: (string | null)[];
  before?: string;
}

export type Op =
  | { o: "add"; id: string; kind: string; at: Spot; props: Record<string, Json>; near?: [string, string] }
  /** `tidy`: the system did this along the way; nobody should be told that a person did. */
  | { o: "set"; id: string; key: string; to: Json; tidy?: true }
  | { o: "move"; id: string; at: Spot }
  | { o: "del"; ids: string[]; tidy?: true }
  | { o: "back"; ids: string[] }
  | { o: "rename"; file: string; from: string; to: string }
  /** Somebody had these two side by side and saved them like that: not two ideas for one place after all. */
  | { o: "both"; ids: string[] }
  | { o: "off"; changes: string[] }
  | { o: "on"; changes: string[] }
  | { o: "join"; lane: string; with: Seen };

export interface Change {
  /** `<stream>#<n>`, where stream is `<lane>~<device>` */
  id: string;
  stream: string;
  n: number;
  /** Counts up along every chain of cause and effect. Puts all changes in one agreed order. */
  at: number;
  /** Clock time, for showing people. Never used to decide anything important. */
  when: number;
  who: string;
  seen: Seen;
  /** A fingerprint of the change before it in the same stream. */
  prev?: string;
  ops: Op[];
  /** Made by saving files, so whoever made it had everything on show in front of them. */
  file?: true;
  /** The number that was in the Scratch file: it tells which version was open. 0 when it had none. */
  stamp?: number;
  /** What the person pressed, when it was not simply making something. Only used for telling the story. */
  did?: Did;
}

export type Did =
  | { k: "undo" | "redo"; of: string[] }
  | { k: "back"; to: number }
  | { k: "choose"; choice: string; what: string }
  | { k: "bring"; from: string }
  /** Got something back that was gone. */
  | { k: "again" }
  | { k: "keep"; lane: string; name: string }
  | { k: "off" | "on"; of: string[] }
  /** Goes with the save just before it: what was waiting for a choice has a place of its own again. */
  | { k: "room"; of: string[] };

export interface Lane {
  id: string;
  name: string;
  /** Try-outs sit on top of another lane and keep up with it by themselves. */
  on?: string;
  who: string;
  when: number;
  /** open: still going. kept: joined in. aside: put away, but never thrown away. */
  is: "open" | "kept" | "aside";
  /** What was in it when it was put away. If there is more by now, it is not put away after all. */
  upto?: Seen;
}

export interface ChoiceOption {
  value: Json;
  who: string;
  change: string;
  when: number;
}

export interface Choice {
  id: string;
  kind: "value" | "slot" | "keep" | "twice" | "picture";
  /** The thing it is about, and which part of it. */
  thing: string;
  key: string;
  before: Json;
  options: ChoiceOption[];
  /** Which option the project is using right now. */
  now: number;
  /** Only a number, a colour or a menu: worth mentioning, not worth stopping anybody for. */
  small?: true;
}

/** Something worked out automatically that is worth a glance. */
export interface Note {
  k: string;
  thing: string;
  with?: Record<string, Json>;
}

export interface Look {
  tree: Tree;
  choices: Choice[];
  notes: Note[];
}

export const ROOT = "root";
