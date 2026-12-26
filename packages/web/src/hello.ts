import { createContext, useContext } from "react";
import type { Hello } from "@git4kids/desk/types";

export const HelloContext = createContext<Hello | null>(null);
export const useHello = (): Hello => useContext(HelloContext)!;
