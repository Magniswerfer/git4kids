// What the screens and the program say to each other.
import type { Chapter, Entry, Info, Lane, Media, Page, PageKind, Part, Seen, Star } from "@git4kids/core";
export type { Chapter, Entry, Info, Lane, Media, Page, PageKind, Part, Seen, Star };
export type { Fact, Hit, Maker, Step, What, Did, Row } from "@git4kids/core";
export type { Lang } from "./words.ts";

export interface FileInfo { name: string; kind: string; size: number }

export interface LaneInfo extends Lane {
  /** Changes in it that are not in what it was built on. */
  extra: number;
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
  | { do: "keep" | "aside"; lane: string; why?: string }
  | { do: "name-lane"; lane: string; name: string }
  | { do: "bring"; from: string; into: string; changes: string[] }
  | { do: "choose"; lane: string; choice: string; pick: number }
  | { do: "star"; lane: string; name: string; moment?: Seen }
  | { do: "unstar"; star: string }
  | { do: "page"; page: Omit<Page, "id" | "when" | "who" | "blob"> & { id?: string }; data?: string }
  | { do: "page-gone"; page: string }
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
  hub?: { url: string; name: string } | null;
  warnings?: string[];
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
}
