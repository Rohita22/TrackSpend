"use client";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import type { IsoDate } from "@/shared/types";
import { IconButton } from "./Button";
import { cx, fieldBox } from "./cx";
import { addDays, addMonths, addMonthsToDate, daysInMonth, formatDate, formatMonth, MONTHS_LONG, MONTHS_SHORT, today, weekday, WEEKDAYS } from "./format";
import { Icon } from "./Icon";
import { popupPanel, usePopup } from "./usePopup";

interface GridPicker {
  label: string;
  value: string | null;
  text: string;
  /** The day or month the keyboard starts on. */
  start: string;
  allowed: (id: string) => boolean;
  clamp: (id: string) => string;
  onChange: (id: string) => void;
  /** Another day or month for this key, or null when the key is not used. */
  move: (id: string, e: KeyboardEvent) => string | null;
  viewOf: (id: string) => string;
  stepView: (view: string, by: number) => string;
  viewAllowed: (view: string) => boolean;
  title: (view: string) => string;
  stepLabels: [string, string];
  cells: (view: string) => (string | null)[][];
  cellText: (id: string) => string;
  cellLabel: (id: string) => string;
  head?: ReactNode;
  look?: "field" | "title";
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** The button and calendar panel behind MonthPicker and DateField. */
function GridPicker(p: GridPicker) {
  const gridId = useId(), button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [active, setActive] = useState(p.start), [view, setView] = useState(p.viewOf(p.start));
  const close = () => setOpen(false);
  const panel = usePopup({ open, onClose: close, anchor: button, maxHeight: 420 });
  const go = (id: string) => { const to = p.clamp(id); setActive(to); setView(p.viewOf(to)); };
  const show = () => { go(p.value ?? p.start); setOpen(true); };
  const pick = (id: string) => { if (!p.allowed(id)) return; close(); if (id !== p.value) p.onChange(id); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "Tab") return close();
    e.preventDefault();
    if (e.key === "Escape") return close();
    if (e.key === "Enter" || e.key === " ") return pick(active);
    const to = p.move(active, e);
    if (to) go(to);
  };
  const step = (by: number, label: string) => (
    <button type="button" tabIndex={-1} aria-label={label} disabled={!p.viewAllowed(p.stepView(view, by))} onClick={() => setView(p.stepView(view, by))}
      className="grid size-8.5 place-items-center rounded-sm text-muted hover:enabled:bg-hover-raised disabled:opacity-35">
      <Icon name={by < 0 ? "left" : "right"} />
    </button>
  );
  const month = p.look === "title";
  return (
    <>
      <button ref={button} type="button" id={p.id} disabled={p.disabled} role="combobox" aria-haspopup="grid" aria-expanded={open} aria-controls={open ? gridId : undefined}
        aria-label={`${p.label}: ${p.text}`} aria-activedescendant={open && p.viewOf(active) === view ? `${gridId}-${active}` : undefined}
        onKeyDown={onKeyDown} onBlur={close} onClick={() => (open ? close() : show())}
        className={cx("inline-flex items-center justify-between gap-2.5 text-left whitespace-nowrap",
          month ? "min-h-9 rounded-md px-2 text-title font-semibold tracking-tight hover:bg-hover" : cx(fieldBox, "pr-2.5 aria-expanded:border-accent"),
          !p.value && "text-muted", p.className)}>
        <span className="truncate">{p.text}</span><Icon name="chevron" size={month ? 14 : 12} className="text-muted" />
      </button>
      {open && (
        <div ref={panel as Ref<HTMLDivElement>} popover="manual" className={cx(popupPanel, "w-67 p-2.5")} onPointerDown={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
          <div className="mb-1.5 flex items-center justify-between">{step(-1, p.stepLabels[0])}<b aria-live="polite">{p.title(view)}</b>{step(1, p.stepLabels[1])}</div>
          <div role="grid" id={gridId} aria-label={p.label}>
            {p.head}
            {p.cells(view).map((row, r) => (
              <div key={r} role="row" className="grid auto-cols-fr grid-flow-col gap-0.5">
                {row.map((id, c) => id === null ? <span key={c} role="gridcell" /> : (
                  <div key={id} id={`${gridId}-${id}`} role="gridcell" aria-label={p.cellLabel(id)} aria-selected={id === p.value} aria-disabled={!p.allowed(id) || undefined}
                    onPointerMove={() => { if (id !== active && p.allowed(id)) setActive(id); }} onClick={() => pick(id)}
                    className={cx("cursor-pointer rounded-sm py-1.75 text-center aria-disabled:cursor-default aria-disabled:text-muted aria-disabled:opacity-50",
                      id === p.value ? "bg-selected font-semibold text-accent-ink" : id === active && "bg-hover-raised", id === active && "inset-ring inset-ring-field")}>
                    {p.cellText(id)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export interface MonthPickerProps {
  label?: string;
  /** "YYYY-MM". */
  value: string;
  onChange: (month: string) => void;
  /** Months outside these cannot be chosen. */
  min: string;
  max: string;
  /** "title" is the large one at the top of a page; "field" is a normal box. */
  look?: "title" | "field";
  /** Previous and next buttons around it. On by default. */
  arrows?: boolean;
  id?: string;
  className?: string;
}

export function MonthPicker({ label = "Month", value, onChange, min, max, look = "title", arrows = true, id, className }: MonthPickerProps) {
  const inside = (m: string) => m >= min && m <= max;
  const picker = (
    <GridPicker label={label} value={value} text={formatMonth(value)} start={value} look={look} id={id} className={arrows ? undefined : className} onChange={onChange}
      allowed={inside} clamp={(m) => (m < min ? min : m > max ? max : m)}
      move={(m, e) => { const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3, PageUp: -12, PageDown: 12 }[e.key]; return by ? addMonths(m, by) : null; }}
      viewOf={(m) => m.slice(0, 4)} stepView={(y, by) => String(Number(y) + by).padStart(4, "0")} viewAllowed={(y) => y >= min.slice(0, 4) && y <= max.slice(0, 4)}
      title={(y) => y} stepLabels={["Previous year", "Next year"]}
      cells={(y) => [0, 3, 6, 9].map((q) => [1, 2, 3].map((n) => `${y}-${String(q + n).padStart(2, "0")}`))}
      cellText={(m) => MONTHS_SHORT[Number(m.slice(5)) - 1]!} cellLabel={(m) => `${MONTHS_LONG[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`} />
  );
  if (!arrows) return picker;
  return (
    <div className={cx("inline-flex items-center gap-0.5", className)}>
      <IconButton icon="left" label="Previous month" disabled={value <= min} onClick={() => onChange(addMonths(value, -1))} />
      {picker}
      <IconButton icon="right" label="Next month" disabled={value >= max} onClick={() => onChange(addMonths(value, 1))} />
    </div>
  );
}

export interface DateFieldProps {
  label: string;
  /** "YYYY-MM-DD", or null when nothing is chosen. */
  value: IsoDate | null;
  onChange: (date: IsoDate) => void;
  min?: IsoDate;
  max?: IsoDate;
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function DateField({ label, value, onChange, min = "2000-01-01", max = "2099-12-31", id, disabled, className }: DateFieldProps) {
  const clamp = (d: string) => (d < min ? min : d > max ? max : d);
  return (
    <GridPicker label={label} value={value} text={value ? formatDate(value) : "Choose a date"} start={clamp(value ?? today())} id={id} disabled={disabled} className={className}
      onChange={onChange} allowed={(d) => d >= min && d <= max} clamp={clamp}
      move={(d, e) => {
        if (e.key === "PageUp" || e.key === "PageDown") return addMonthsToDate(d, (e.key === "PageUp" ? -1 : 1) * (e.shiftKey ? 12 : 1));
        if (e.key === "Home") return addDays(d, -weekday(d));
        if (e.key === "End") return addDays(d, 6 - weekday(d));
        const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        return by ? addDays(d, by) : null;
      }}
      viewOf={(d) => d.slice(0, 7)} stepView={addMonths} viewAllowed={(m) => m >= min.slice(0, 7) && m <= max.slice(0, 7)}
      title={formatMonth} stepLabels={["Previous month", "Next month"]}
      cells={(m) => {
        const days: (string | null)[] = [...Array<null>(weekday(`${m}-01`)).fill(null),
          ...Array.from({ length: daysInMonth(m) }, (_, i) => `${m}-${String(i + 1).padStart(2, "0")}`)];
        while (days.length % 7) days.push(null);
        return Array.from({ length: days.length / 7 }, (_, w) => days.slice(w * 7, w * 7 + 7));
      }}
      cellText={(d) => String(Number(d.slice(8)))} cellLabel={(d) => formatDate(d)}
      head={<div role="row" className="grid grid-cols-7 gap-0.5 text-center text-caption text-muted">{WEEKDAYS.map((d) => <span key={d} role="columnheader" aria-label={d} className="py-1">{d[0]}</span>)}</div>} />
  );
}
