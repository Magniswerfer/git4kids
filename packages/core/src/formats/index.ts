import { blobFormat } from "./blob.ts";
import type { Format } from "./format.ts";
import { extOf } from "./format.ts";
import { textFormat } from "./text.ts";
import { scratchFormat } from "./scratch.ts";
import { blocklyJson, blocklyXml } from "./blockly.ts";

const ALL: Record<string, Format> = Object.fromEntries([scratchFormat, blocklyJson, blocklyXml, textFormat, blobFormat].map((f) => [f.kind, f]));

export function formatOf(kind: string): Format {
  const f = ALL[kind];
  if (!f) throw new Error(`This project was made with a newer git4kids (${kind})`);
  return f;
}
export const formatFor = formatOf;

/** Which formats to try for a file, best first. The last one can keep anything. */
export function formatsFor(name: string): Format[] {
  const ext = extOf(name);
  if (ext === "sb3" || ext === "sprite3") return [scratchFormat, blobFormat];
  // Block editors do not agree on what to call their files, so the contents decide.
  if (["json", "blockly", "blocks", "xml", "bky"].includes(ext)) return [blocklyJson, blocklyXml, textFormat, blobFormat];
  return [textFormat, blobFormat];
}
