// What the screens and the program say to each other.
import type { Chapter, Entry, Info, Lane, Media, Page, PageKind, Part, Seen, Star } from "@git4kids/core";
export type { Chapter, Entry, Info, Lane, Media, Page, PageKind, Part, Seen, Star };
export type { Fact, Hit, Maker, Step, What, Did, Row } from "@git4kids/core";
export type { Lang } from "./words.ts";

export interface FileInfo { name: string; kind: string; size: number }

export interface LaneInfo extends Lane {
  /** Changes in it that are not in what it was built on. */
  extra: number;
  /** Steps in the project that are not in it, because it began from (or went back to) an earlier moment. */
  without?: number;
}

export interface Overview {
  info: Info;
  lane: LaneInfo;
  lanes: LaneInfo[];
  moment: Seen;
  files: FileInfo[];
  canUndo: boolean;
  canRedo: boolean;
  /** Questions worth a kid's time, and small ones that can wait forever. */
  choices: number;
  small: number;
  people: Record<string, number>;
  last: { who: string; when: number } | null;
  steps: number;
  problems: string[];
  /** On a hub: this person may look and play, but not change anything. */
  look?: boolean;
}

export interface ChoiceView {
  id: string;
  kind: string;
  small: boolean;
  /** Where it is: the sprite or the file. */
  in: string;
  key: string;
  now: number;
  options: ChoiceOptionView[];
}
export interface ChoiceOptionView {
  who: string;
  when: number;
  /** The script or lines this would give, ready to be drawn. */
  script?: string;
  rows?: { m: string; t: string }[];
  media?: Media;
  value?: string;
}

export interface SaveReply {
  is: "saved" | "same" | "old";
  moment: Seen;
  /** Somebody else's work is in there too, so the screen should fetch the file again. */
  woven: boolean;
}

export type Act =
  | { do: "undo" | "redo"; lane: string }
  | { do: "back"; lane: string; moment: Seen }
  | { do: "off" | "on"; lane: string; changes: string[] }
  | { do: "try"; lane: string; name: string }
  | { do: "reopen"; lane: string }
  | { do: "keep" | "aside"; lane: string; why?: string; /** The project becomes just like the idea, also where the idea began from an earlier moment. */ like?: boolean }
  | { do: "name-lane"; lane: string; name: string }
  | { do: "bring"; from: string; into: string; changes: string[] }
  | { do: "choose"; lane: string; choice: string; pick: number }
  | { do: "star"; lane: string; name: string; moment?: Seen }
  | { do: "unstar"; star: string }
  | { do: "page"; page: Omit<Page, "id" | "when" | "who" | "blob"> & { id?: string }; data?: string }
  | { do: "page-gone"; page: string }
  | { do: "page-back"; page: string; at: number }
  | { do: "again"; lane: string; change: string; thing: string }
  | { do: "bring-back"; lane: string; change: string }
  | { do: "info"; info: Partial<Pick<Info, "name" | "color" | "chapters">> }
  | { do: "file-gone"; lane: string; name: string }
  | { do: "file-name"; lane: string; name: string; to: string };

export interface Hello {
  /** "here": the program on your own computer. "hub": the shared place on the internet. */
  place: "here" | "hub";
  who: string;
  people: string[];
  lang: "en" | "da";
  /** Where the project folders are, on your own computer. */
  folder?: string;
  second?: string | null;
  downloads?: boolean;
  /** `code`: the class code is remembered, so a new secret word is all it takes to join again. */
  hub?: { url: string; name: string; code?: boolean } | null;
  warnings?: string[];
  /** Only on a hub. */
  role?: "pupil" | "teacher";
  rooms?: { id: string; name: string }[];
  /** Teachers need an invitation to start a class on this hub. */
  invite?: boolean;
}

export interface Card {
  id: string;
  name: string;
  kind: string;
  color: string;
  last: number;
  people: string[];
  choices: number;
  steps: number;
  folder?: string;
  /** Put away by whoever uses this computer. */
  away?: boolean;
  /** On a hub: shown to the class. */
  shown?: boolean;
}

/** A Scratch file in Downloads that looks like one of the projects here, but could just as well be a friend's. */
export interface Found { id: string; file: string; project: string; name: string }

/** Around a project on a hub: who is in on it, and what the person looking may do. */
export interface Club {
  shown: boolean;
  /** Works on it. */
  member: boolean;
  teacher: boolean;
  members: Person[];
  /** Others in the class who could be asked to join in. Only told to members. */
  others: Person[];
  /** This is somebody's own version of another project in the class. */
  from?: { id: string; name: string; who: string; waiting: number };
}
export interface Person { id: string; name: string }

export type ClubAct =
  | { do: "show" | "hide" | "leave" | "remix" | "offer" }
  | { do: "add"; person: string }
  | { do: "say"; text: string; chapter?: string }
  | { do: "report"; page?: string; why?: string }
  | { do: "erase"; name: string };

/** A class, as the person looking may see it. */
export interface Room {
  id: string;
  name: string;
  teacher: string;
  shown: Card[];
  /** The rest is only for the teacher. */
  code?: string;
  open?: boolean;
  pupils?: { id: string; name: string; came: number; wrote: number | null; projects: Card[] }[];
  reports?: { id: string; project: string; name: string; who: string; why: string; at: number; page?: string; text?: string }[];
}

export type RoomAct =
  | { do: "word"; person: string }
  | { do: "remove"; person: string }
  | { do: "door"; open: boolean }
  | { do: "handled"; report: string };
