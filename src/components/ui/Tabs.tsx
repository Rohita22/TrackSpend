"use client";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";

export interface Choice<V extends string> { value: V; label: string }

/** Moves focus and choice with the arrow keys, Home and End. Shared by Tabs and Segmented. */
function onArrows<V extends string>(e: KeyboardEvent<HTMLElement>, items: readonly Choice<V>[], value: V, onChange: (v: V) => void) {
  const at = items.findIndex((x) => x.value === value), last = items.length - 1;
  const to = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at <= 0 ? last : at - 1, Home: 0, End: last }[e.key];
  const next = to === undefined ? undefined : items[to];
  if (!next) return;
  e.preventDefault();
  onChange(next.value);
  e.currentTarget.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
}

export interface TabsProps<V extends string> {
  /** Links the tabs to their TabPanel. Unique on the page. */
  id: string;
  label: string;
  tabs: readonly Choice<V>[];
  value: V;
  onChange: (value: V) => void;
  className?: string;
}

/** One row of underlined tabs. On a phone the row scrolls sideways and keeps the chosen tab in view. */
export function Tabs<V extends string>({ id, label, tabs, value, onChange, className }: TabsProps<V>) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = row.current, tab = box?.querySelector<HTMLElement>("[aria-selected=true]");
    if (box && tab) box.scrollLeft = tab.offsetLeft - box.offsetLeft - (box.clientWidth - tab.offsetWidth) / 2;
  }, [value]);
  return (
    <div ref={row} role="tablist" aria-label={label} onKeyDown={(e) => onArrows(e, tabs, value, onChange)}
      className={cx("flex gap-x-5.5 overflow-x-auto [scrollbar-width:none] md:flex-wrap", className)}>
      {tabs.map((t) => (
        <button key={t.value} type="button" role="tab" id={`${id}-tab-${t.value}`} data-value={t.value} aria-selected={t.value === value}
          aria-controls={`${id}-panel`} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}
          className="flex-none border-b-2 border-transparent py-1 font-medium whitespace-nowrap text-muted -outline-offset-2 hover:text-ink aria-selected:border-accent aria-selected:text-ink">
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, value, children, className }: { id: string; value: string; children: ReactNode; className?: string }) {
  return <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${value}`} className={cx("pt-5.5", className)}>{children}</div>;
}

export interface SegmentedProps<V extends string> {
  label: string;
  options: readonly Choice<V>[];
  value: V;
  onChange: (value: V) => void;
  className?: string;
}

/** Two to four short choices that are always visible, such as Month, Range and Year. */
export function Segmented<V extends string>({ label, options, value, onChange, className }: SegmentedProps<V>) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={(e) => onArrows(e, options, value, onChange)} className={cx("inline-flex", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" data-value={o.value} aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          className="min-h-8 rounded-md px-2.75 font-medium text-muted hover:bg-hover aria-checked:bg-selected aria-checked:text-accent-ink">
          {o.label}
        </button>
      ))}
    </div>
  );
}
