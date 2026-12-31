"use client";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cx, fieldBox } from "./cx";
import { Icon } from "./Icon";
import { Listbox, type ListItem } from "./Listbox";
import { usePopup } from "./usePopup";

interface Shared {
  label: string;
  /** Names to suggest. The list is filtered here; use onSearch to load more while typing. */
  suggestions: readonly string[];
  onSearch?: (text: string) => void;
  /** Offers "Add 'name'" for something new. On by default. */
  allowAdd?: boolean;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function useSuggestions(text: string, { suggestions, allowAdd = true }: Shared, taken: readonly string[], onPick: (name: string) => void) {
  const listId = useId(), input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const q = text.trim();
  const names = suggestions.filter((s) => s.toLowerCase().includes(q.toLowerCase()) && !taken.some((t) => same(t, s)));
  const isNew = allowAdd && q !== "" && ![...suggestions, ...taken].some((s) => same(s, q));
  const items: ListItem[] = [...names.map((label) => ({ label })), ...(isNew ? [{ label: `Add \u201c${q}\u201d`, add: true }] : [])];
  const shown = open && items.length > 0, at = Math.min(active, items.length - 1);
  const close = () => { setOpen(false); setActive(-1); };
  const panel = usePopup({ open: shown, onClose: close, anchor: input, maxHeight: 316, matchWidth: true });
  const pick = (i: number) => { const name = names[i] ?? q; close(); onPick(name); };

  /** True when the list used the key. */
  const onKey = (e: KeyboardEvent): boolean => {
    if (e.nativeEvent.isComposing) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return false;
      setOpen(true);
      const by = e.key === "ArrowDown" ? 1 : -1;
      setActive(at < 0 ? (by > 0 ? 0 : items.length - 1) : Math.max(0, Math.min(items.length - 1, at + by)));
    } else if (shown && e.key === "Escape") close();
    else if (shown && e.key === "Enter" && at >= 0) pick(at);
    else { if (e.key === "Tab") close(); return false; }
    e.preventDefault();
    return true;
  };
  return {
    q, input, close, onKey, openList: () => { setOpen(true); setActive(-1); },
    aria: { role: "combobox", "aria-autocomplete": "list", "aria-expanded": shown, "aria-controls": shown ? listId : undefined,
      "aria-activedescendant": shown && at >= 0 ? `${listId}-${at}` : undefined, autoComplete: "off" } as const,
    list: (label: string) => shown && <Listbox id={listId} label={label} panel={panel} items={items} active={at} selected={-1} onHover={setActive} onPick={pick} />,
  };
}

export interface ComboboxProps extends Shared {
  /** The text in the field. Typed text counts even when nothing is picked from the list. */
  value: string;
  onChange: (value: string) => void;
}

/** One name with suggestions, such as the person a purchase was with or for. */
export function Combobox({ value, onChange, ...p }: ComboboxProps) {
  const s = useSuggestions(value, p, [], onChange);
  return (
    <>
      <input ref={s.input} id={p.id} {...s.aria} aria-label={p.id ? undefined : p.label} value={value} placeholder={p.placeholder} disabled={p.disabled}
        onChange={(e) => { onChange(e.target.value); p.onSearch?.(e.target.value); s.openList(); }} onClick={s.openList} onFocus={() => { p.onSearch?.(value); s.openList(); }}
        onBlur={s.close} onKeyDown={s.onKey} className={cx(fieldBox, p.className)} />
      {s.list(p.label)}
    </>
  );
}

export interface MultiComboboxProps extends Shared {
  value: readonly string[];
  onChange: (value: string[]) => void;
}

/** Several names as removable labels, such as tags. Enter or a comma adds what was typed; Backspace in an empty field removes the last one. */
export function MultiCombobox({ value, onChange, ...p }: MultiComboboxProps) {
  const [text, setText] = useState("");
  const add = (name: string) => {
    const known = p.suggestions.find((x) => same(x, name)) ?? name;
    if (known && !value.some((v) => same(v, known)) && (p.allowAdd !== false || p.suggestions.includes(known))) onChange([...value, known]);
    setText("");
  };
  const s = useSuggestions(text, p, value, add);
  return (
    <div className={cx("flex min-w-0 flex-wrap items-center gap-1.5", p.className)}>
      {value.map((name) => (
        <button key={name} type="button" aria-label={`Remove ${name}`} onClick={() => { onChange(value.filter((v) => v !== name)); s.input.current?.focus(); }}
          className="inline-flex min-h-7.5 max-w-full items-center gap-1.5 rounded-sm bg-selected px-2.5 text-small text-accent-ink">
          <span className="truncate">{name}</span><Icon name="close" size={9} />
        </button>
      ))}
      <input ref={s.input} id={p.id} {...s.aria} aria-label={p.id ? undefined : p.label} value={text} disabled={p.disabled}
        placeholder={value.length ? "Add another" : p.placeholder}
        onChange={(e) => { setText(e.target.value); p.onSearch?.(e.target.value); s.openList(); }} onClick={s.openList} onFocus={() => { p.onSearch?.(text); s.openList(); }}
        onBlur={() => { s.close(); if (s.q) add(s.q); }}
        onKeyDown={(e) => {
          if (s.onKey(e)) return;
          if ((e.key === "Enter" || e.key === ",") && s.q) { e.preventDefault(); add(s.q); s.openList(); }
          else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
        className={cx(fieldBox, "w-auto! min-w-28 flex-1")} />
      {s.list(p.label)}
    </div>
  );
}
