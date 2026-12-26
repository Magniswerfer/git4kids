declare module "scratchblocks/index.js" {
  interface Doc { readonly scripts: unknown[] }
  interface SB { parse(code: string, options?: { languages?: string[] }): Doc; render(doc: Doc, options?: { style?: string; scale?: number }): SVGSVGElement; loadLanguages(l: Record<string, unknown>): void; appendStyles(): void }
  export default function init(w: Window): SB;
}
