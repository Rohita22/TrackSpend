import type { KeyboardEvent } from "react";

/**
 * Makes a chart mark usable with the keyboard: the chart is one Tab stop, the arrow keys move between its marks,
 * and Enter or Space opens what is behind one.
 */
export function mark(index: number, label: string, open: () => void) {
  return {
    "data-mark": "",
    role: "button",
    tabIndex: index === 0 ? 0 : -1,
    "aria-label": label,
    onClick: open,
    onKeyDown: (e: KeyboardEvent<Element>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        return open();
      }
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      const all = [...(e.currentTarget.closest("[data-marks]")?.querySelectorAll<HTMLElement>("[data-mark]") ?? [])];
      all[all.indexOf(e.currentTarget as HTMLElement) + by]?.focus();
    },
    className: "cursor-pointer",
  } as const;
}
