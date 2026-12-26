import "@fontsource/andika/400.css";
import "@fontsource/andika/700.css";
import "@fontsource/andika/400-italic.css";
import "@fontsource/lilita-one/400.css";
import "@fontsource/commit-mono/400.css";
import "@fontsource/commit-mono/700.css";
import "./styles.css";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Route, Switch } from "wouter";
import type { Hello } from "@git4kids/desk/types";
import { listen, useData } from "./api.ts";
import { Book } from "./book.tsx";
import { HelloContext } from "./hello.ts";
import { ClassPage, HubDoor } from "./hub.tsx";
import { Present, PrintLog } from "./present.tsx";
import { FirstTime, Heard, Shelf } from "./shelf.tsx";
import { Toasts, Trouble } from "./ui.tsx";
import { LangContext, W } from "./words.ts";

const browserLang = navigator.language.toLowerCase().startsWith("da") ? "da" : "en";

const asked = new URLSearchParams(location.search).get("lang");

function App() {
  const { data: hello, error } = useData<Hello>(asked ? `hello?lang=${asked}` : "hello");
  const lang = hello?.lang ?? browserLang;
  const inside = !!hello?.who;
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { if (inside) listen(); }, [inside]);
  return (
    <LangContext value={lang}>
      {error && <div className="lost"><h1>git4kids</h1><Trouble error={error} /><p>{W.keptHere[lang === "da" ? 1 : 0]}</p></div>}
      {hello && !hello.who && (hello.place === "hub" ? <HubDoor hello={hello} /> : <FirstTime hello={hello} />)}
      {hello?.who && (
        <HelloContext value={hello}>
          <Heard />
          <Switch>
            <Route path="/p/:id/show">{(r) => <Present id={r.id} />}</Route>
            <Route path="/p/:id/print">{(r) => <PrintLog id={r.id} />}</Route>
            <Route path="/p/:id/:lane?">{(r) => <Book key={r.id} id={r.id} lane={r.lane ?? "main"} />}</Route>
            <Route path="/class/:id">{(r) => <ClassPage id={r.id} />}</Route>
            <Route><Shelf /></Route>
          </Switch>
        </HelloContext>
      )}
      <Toasts />
    </LangContext>
  );
}

createRoot(document.getElementById("app")!).render(<StrictMode><App /></StrictMode>);
