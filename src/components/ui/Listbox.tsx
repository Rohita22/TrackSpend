"use client";
import { useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { popupPanel } from "./usePopup";

export interface ListItem { label: string; icon?: ReactNode; hint?: string; add?: boolean; disabled?: boolean }

interface ListboxProps {
  id: string;
  label: string;
  panel: RefObject<HTMLDivElement | null>;
  items: ListItem[];
  active: number;
  selected: number;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
}

/** The open list of Dropdown and Combobox. Focus stays on the control, which points here with aria-activedescendant. */
export function Listbox({ id, label, panel, items, active, selected, onHover, onPick }: ListboxProps) {
  // Only the keys bring a row into view. Under the pointer that would work against the wheel.
  const pointed = useRef(-1);
  useLayoutEffect(() => {
    if (pointed.current === active) return;
    pointed.current = -1;
    const p = panel.current, row = active < 0 ? null : p?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!p || !row) return;
    if (row.offsetTop < p.scrollTop + 5) p.scrollTop = row.offsetTop - 5;
    else if (row.offsetTop + row.offsetHeight > p.scrollTop + p.clientHeight - 5) p.scrollTop = row.offsetTop + row.offsetHeight - p.clientHeight + 5;
  }, [active, panel]);
  return (
    <div ref={panel as Ref<HTMLDivElement>} id={id} popover="manual" role="listbox" aria-label={label} className={cx(popupPanel, "p-1.25")}
      onPointerDown={(e) => e.preventDefault()}>
      {items.map((item, i) => (
        <div key={i} id={`${id}-${i}`} data-index={i} role="option" aria-selected={i === selected} aria-disabled={item.disabled || undefined}
          onPointerMove={() => { if (i !== active) { pointed.current = i; onHover(i); } }}
          onClick={(e) => { e.stopPropagation(); if (!item.disabled) onPick(i); }}
          className={cx("flex min-h-10 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-1 whitespace-nowrap md:min-h-9",
            i === active && "bg-hover-raised", i === selected && "font-medium", item.add && "text-accent-ink", item.disabled && "cursor-default opacity-45")}>
          {item.icon}
          {item.add && <Icon name="plus" size={11} />}
          <span className="flex-1 truncate">{item.label}</span>
          {item.hint && <span className="text-small text-muted">{item.hint}</span>}
          {i === selected && <Icon name="tick" className="text-accent-ink" />}
        </div>
      ))}
    </div>
  );
}
