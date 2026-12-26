// Anything we cannot look inside: pictures, sounds, and files we do not know. Kept exactly.
import { hashOf } from "../bytes.ts";
import type { Format } from "./format.ts";

export const blobFormat: Format = {
  kind: "blob",
  read(name, bytes, to) {
    const file = { id: to.was?.id ?? `f:${to.mint()}`, kind: "blob", props: { name, blob: to.keepBlob(bytes), size: bytes.length }, kids: {} };
    to.out.set(file.id, file);
    return file;
  },
  write: (file, _things, blob) => blob(String(file.props.blob)),
  marks: (bytes) => new Map([[hashOf(bytes), 1]]),
};
