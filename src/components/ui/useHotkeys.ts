"use client";
import { useEffect, useRef, type RefObject } from "react";

export interface HotkeyOptions {
  enabled?: boolean;
  /** Any element inside the dialog the keys belong to. Leave out for keys of the page itself. */
  within?: RefObject<Element | null>;
  /** Also run the "Enter" action from inside a text field, as on the review card. */
  enterInFields?: boolean;
}

const isField = (e: Element) => e.matches("input:not([type=checkbox]), textarea, [contenteditable=true]");

/**
 * Single-key shortcuts. Keys are written as KeyboardEvent.key, letters in capitals: { "1": ..., K: ..., Enter: ... }.
 * They stay quiet while the user types, while a dropdown is open, and while another dialog is in front.
 */
export function useHotkeys(keys: Record<string, (e: KeyboardEvent) => void>, options: HotkeyOptions = {}): void {
  const latest = useRef({ keys, options });
  useEffect(() => { latest.current = { keys, options }; });
  const enabled = options.enabled ?? true;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      const { keys, options } = latest.current;
      const front = [...document.querySelectorAll("dialog:modal")].at(-1) ?? null;
      if (front !== (options.within?.current?.closest("dialog") ?? null)) return;
      const target = e.target instanceof Element ? e.target : document.body;
      if (isField(target) && !(e.key === "Enter" && options.enterInFields)) return;
      const run = keys[e.key.length === 1 ? e.key.toUpperCase() : e.key];
      if (!run || (e.repeat && !e.key.startsWith("Arrow"))) return;
      // Enter and Space keep their normal meaning on a button reached with Tab.
      if ((e.key === "Enter" || e.key === " ") && target.matches("button:focus-visible, a:focus-visible, summary:focus-visible") &&
        !target.matches("[data-enter-passes]")) return;
      e.preventDefault();
      run(e);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [enabled]);
}
