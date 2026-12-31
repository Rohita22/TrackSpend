"use client";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx, fieldBox } from "./cx";
import { Icon } from "./Icon";
import { Listbox } from "./Listbox";
import { usePopup } from "./usePopup";

export interface DropdownOption<V> { value: V; label: string; icon?: ReactNode; hint?: string; disabled?: boolean }

export interface DropdownProps<V extends string | number> {
  /** What is chosen here. Read out by screen readers; also give a visible label with Field where there is room. */
  label: string;
  options: readonly DropdownOption<V>[];
  /** null shows the placeholder. */
  value: V | null;
  onChange: (value: V) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** "field" is a box, "plain" has no border until it is pointed at. */
  look?: "field" | "plain";
  /** Set to false where Enter already means something else, as on the review card. */
  enterOpens?: boolean;
  className?: string;
}

/** Choosing one from a list. Type the first letters to jump. Replaces the browser's own select everywhere. */
export function Dropdown<V extends string | number>({
  label, options, value, onChange, placeholder = "Choose", id, disabled, invalid, look = "field", enterOpens = true, className,
}: DropdownProps<V>) {
  const listId = useId(), button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const typed = useRef({ text: "", at: 0 });
  const selected = options.findIndex((o) => o.value === value), current = options[selected];
  const close = () => setOpen(false);
  const show = () => { setActive(selected); setOpen(true); };
  const panel = usePopup({ open, onClose: close, anchor: button, maxHeight: 316, matchWidth: true });

  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    close();
    if (o.value !== value) onChange(o.value);
  };
  const find = (key: string, now: number) => {
    const t = typed.current;
    t.text = now - t.at > 800 ? key : t.text + key;
    t.at = now;
    const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text.toLowerCase()));
    if (i >= 0) setActive(i);
  };
  /** Next row that can be chosen, from `from` in steps of `by`. */
  const step = (from: number, by: number) => {
    for (let i = from; i >= 0 && i < options.length; i += by) if (!options[i]!.disabled) return setActive(i);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const letter = e.key.length === 1 && e.key !== " ";
    if (!open) {
      if (e.key === "Enter" && !enterOpens) return; // useHotkeys takes it
      if (!letter && !["ArrowDown", "ArrowUp", " ", "Enter"].includes(e.key)) return;
      e.preventDefault();
      show();
      if (letter) find(e.key, e.timeStamp);
      return;
    }
    if (e.key === "Tab") return close();
    e.preventDefault();
    if (e.key === "Escape") close();
    else if (e.key === "Enter" || e.key === " ") active < 0 ? close() : pick(active);
    else if (e.key === "ArrowDown") step(active + 1, 1);
    else if (e.key === "ArrowUp") step(active < 0 ? options.length - 1 : active - 1, -1);
    else if (e.key === "Home") step(0, 1);
    else if (e.key === "End") step(options.length - 1, -1);
    else if (letter) find(e.key, e.timeStamp);
  };

  return (
    <>
      <button ref={button} type="button" id={id} disabled={disabled} role="combobox" aria-label={current ? `${label}: ${current.label}` : label} aria-haspopup="listbox"
        aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined} data-enter-passes={enterOpens ? undefined : ""} onKeyDown={onKeyDown} onBlur={close} onClick={() => (open ? close() : show())}
        className={cx("inline-flex items-center justify-between gap-2.5 text-left",
          look === "field" ? cx(fieldBox, "py-1 pr-2.5 aria-expanded:border-accent") : "min-h-9 rounded-md px-2 hover:bg-hover disabled:opacity-45", className)}>
        <span className="flex min-w-0 items-center gap-2.5">
          {current?.icon}
          <span className={cx("truncate", !current && "text-muted")}>{current?.label ?? placeholder}</span>
        </span>
        <Icon name="chevron" className="text-muted" />
      </button>
      {open && <Listbox id={listId} label={label} panel={panel} items={[...options]} active={active} selected={selected} onHover={setActive} onPick={pick} />}
    </>
  );
}
