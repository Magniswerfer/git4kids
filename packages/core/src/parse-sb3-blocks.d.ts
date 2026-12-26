declare module "parse-sb3-blocks" {
  export function toScratchblocks(start: string, blocks: Record<string, unknown>, locale?: string, opts?: { tabs?: string; variableStyle?: "none" | "always" | "as-needed" }): string;
}
