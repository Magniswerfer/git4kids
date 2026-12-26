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

/** What kind of thing a file is, going by its contents. */
export function formatKind(name: string, bytes: Uint8Array): string {
  let n = 0;
  for (const f of formatsFor(name)) {
    try { if (f.read(name, bytes, { before: new Map(), out: new Map(), mint: () => `k${n++}`, keepBlob: () => "" })) return f.kind; } catch { /* not this one */ }
  }
  return "blob";
}
