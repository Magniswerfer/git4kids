// Half-finished logbook entries. They outlive a closed browser, a flat battery and a wrong click.
import type { PageKind } from "@git4kids/desk/types";

export interface Draft { text: string; ask?: string; media?: { kind: PageKind; blob: Blob } }

const base = (): Promise<IDBDatabase> => new Promise((ok, no) => {
  const r = indexedDB.open("g4k", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("drafts");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error as Error);
});
const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> => {
  try {
    const db = await base();
    return await new Promise((ok, no) => { const r = fn(db.transaction("drafts", mode).objectStore("drafts")); r.onsuccess = () => { ok(r.result); db.close(); }; r.onerror = () => { no(r.error as Error); db.close(); }; });
  } catch { return undefined; }
};
export const keepDraft = (key: string, d: Draft): Promise<unknown> => (d.text || d.media || d.ask ? run("readwrite", (s) => s.put(d, key)) : run("readwrite", (s) => s.delete(key)));
export const findDraft = (key: string): Promise<Draft | undefined> => run<Draft>("readonly", (s) => s.get(key) as IDBRequest<Draft>);

/** Makes a photo small enough to keep, and leaves out where and when it was taken. */
export async function tidyPicture(f: Blob): Promise<Blob> {
  if (f.type === "image/gif" || f.type === "image/svg+xml") return f;
  const img = await createImageBitmap(f), k = Math.min(1, 1800 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  const small = await new Promise<Blob | null>((r) => c.toBlob(r, f.type === "image/png" ? "image/png" : "image/jpeg", 0.86));
  return small ?? f;
}
