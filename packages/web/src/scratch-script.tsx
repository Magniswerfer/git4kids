// Draws a script as real Scratch blocks.
import { useEffect, useRef } from "react";
import da from "scratchblocks/locales/da.json";
import init from "scratchblocks/index.js";
import type { Lang } from "@git4kids/desk/words";

const sb = init(window);
sb.loadLanguages({ da });
sb.appendStyles();

export default function ScratchScript({ text, lang, scale = 0.68 }: { text: string; lang: Lang; scale?: number }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const svg = sb.render(sb.parse(text, { languages: lang === "da" ? ["da", "en"] : ["en"] }), { style: "scratch3", scale });
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", text);
    at.current!.replaceChildren(svg);
  }, [text, lang, scale]);
  return <div className="script" ref={at} />;
}
