import type { Hello, Overview } from "@git4kids/desk/types";
export function HubDoor(_: { hello: Hello }) { return null; }
export function ClassPage(_: { id: string }) { return null; }
export function HubShelf() { return null; }
export function HubSettings() { return null; }
export function HubPanel(_: { overview: Overview; onClose: () => void }) { return null; }
