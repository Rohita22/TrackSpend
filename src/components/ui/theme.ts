"use client";
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";
const KEY = "trackspend-theme";

/** Put this first in <body> as an inline script, so a saved choice is applied before the first paint. */
export const themeScript =
  `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

const system = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
const read = (): Theme => {
  const chosen = document.documentElement.dataset.theme;
  return chosen === "light" || chosen === "dark" ? chosen : system();
};
const listeners = new Set<() => void>();
function subscribe(run: () => void) {
  const media = matchMedia("(prefers-color-scheme: dark)");
  listeners.add(run);
  media.addEventListener("change", run);
  return () => { listeners.delete(run); media.removeEventListener("change", run); };
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* the choice still holds until the page is closed */ }
  listeners.forEach((run) => run());
}
/** The theme on screen now, and the setter. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  return [useSyncExternalStore(subscribe, read, () => "light"), setTheme];
}
