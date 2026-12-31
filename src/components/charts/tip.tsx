"use client";

import { useState, type FocusEvent, type PointerEvent } from "react";
import { TooltipCard } from "@/components/ui";

export interface Tip {
  title: string;
  rows: { label: string; value: string; color?: string }[];
}

/** The tooltip for marks: it follows the pointer, and sits under a mark that has the keyboard focus. */
export function useTip() {
  const [shown, setShown] = useState<(Tip & { x: number; y: number }) | null>(null);
  const hide = () => setShown(null);
  const bind = (tip: Tip) => ({
    onPointerMove: (e: PointerEvent) => setShown({ ...tip, x: e.clientX + 14, y: e.clientY + 14 }),
    onPointerLeave: hide,
    onFocus: (e: FocusEvent) => {
      if (!e.currentTarget.matches(":focus-visible")) return;
      const box = e.currentTarget.getBoundingClientRect();
      setShown({ ...tip, x: box.left + box.width / 2, y: box.bottom + 6 });
    },
    onBlur: hide,
  });
  const node = shown && (
    <div className="pointer-events-none fixed z-30" ref={(el) => {
      if (!el) return;
      // Kept inside the window.
      el.style.left = `${Math.max(8, Math.min(shown.x, document.documentElement.clientWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${shown.y + el.offsetHeight > innerHeight - 8 ? shown.y - el.offsetHeight - 26 : shown.y}px`;
    }}>
      <TooltipCard title={shown.title} rows={shown.rows} />
    </div>
  );
  return { bind, node, hide };
}
