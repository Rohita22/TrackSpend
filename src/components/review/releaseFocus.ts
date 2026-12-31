import type { MouseEvent } from "react";

/**
 * A button clicked with the mouse must not keep the focus: the browser would mark it as reached by keyboard at
 * the next key, and Enter would press it again in place of saving. Dropdowns and lists are left alone.
 */
export function releaseFocus(e: MouseEvent) {
  const button = (e.target as Element).closest("button");
  if (!button || button.closest('[role="listbox"], [role="grid"], [role="menu"]')
    || button.matches('[role="combobox"], [aria-haspopup], [data-enter-passes]')) return;
  e.preventDefault();
  button.closest("dialog")?.focus({ preventScroll: true });
}
