"use client";
import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { formatCents, toCents, type Cents } from "@/shared/money";
import { cx, fieldBox } from "./cx";
import { Icon } from "./Icon";
import { Kbd } from "./Kbd";

export interface FieldProps {
  label: string;
  /** id of the control inside. */
  htmlFor: string;
  /** Shortcut that jumps to this field. */
  kbd?: string;
  /** What to do about a wrong value, such as "Type an amount such as 4.50." */
  error?: string | null;
  children: ReactNode;
  className?: string;
}

/** A visible label above any control, with room for an error below it. */
export function Field({ label, htmlFor, kbd, error, children, className }: FieldProps) {
  return (
    <div className={cx("min-w-0", className)}>
      <label htmlFor={htmlFor} className="mb-1 flex items-baseline gap-1.5 text-small text-muted">{label}{kbd && <Kbd>{kbd}</Kbd>}</label>
      {children}
      {error && <p id={`${htmlFor}-error`} role="alert" className="mt-1 text-small text-warn">{error}</p>}
    </div>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  /** Shown above the field. With `hideLabel` it is only read out, for a search field or a table cell. */
  label: string;
  hideLabel?: boolean;
  value: string;
  onChange: (value: string) => void;
  kbd?: string;
  error?: string | null;
  ref?: Ref<HTMLInputElement>;
  /** Class of the input; `className` goes on the outside. */
  inputClassName?: string;
}

export function TextField({ label, hideLabel, value, onChange, kbd, error, id, className, inputClassName, ...rest }: TextFieldProps) {
  const own = useId(), inputId = id ?? own;
  const input = (
    <input type="text" autoComplete="off" {...rest} id={inputId} value={value} onChange={(e) => onChange(e.target.value)}
      aria-label={hideLabel ? label : undefined} aria-invalid={error ? true : undefined} aria-describedby={error && !hideLabel ? `${inputId}-error` : undefined}
      className={cx(fieldBox, inputClassName)} />
  );
  if (hideLabel) return <span className={cx("block min-w-0", className)}>{input}</span>;
  return <Field label={label} htmlFor={inputId} kbd={kbd} error={error} className={className}>{input}</Field>;
}

/** A search box with a magnifying glass. */
export function SearchField({ label, value, onChange, placeholder, className, ...rest }: Omit<TextFieldProps, "hideLabel" | "kbd" | "error">) {
  return (
    <span className={cx("relative block min-w-0", className)}>
      <Icon name="search" size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <TextField {...rest} hideLabel label={label} value={value} onChange={onChange} placeholder={placeholder ?? label} inputClassName="pl-8.5" />
    </span>
  );
}

/** What the user typed as whole cents, or null when it is not an amount. */
export function parseAmount(text: string, allowNegative = false): Cents | null {
  try {
    const cents = toCents(text.replace(/^\s*(S\$|US\$|\$)/i, ""));
    return cents < 0 && !allowNegative ? null : cents;
  } catch {
    return null;
  }
}

export interface AmountFieldProps extends Omit<TextFieldProps, "value" | "onChange" | "type" | "inputMode"> {
  /** Whole cents. null = empty or not an amount yet. */
  value: Cents | null;
  onChange: (cents: Cents | null) => void;
  allowNegative?: boolean;
}

/** Whole cents in, whole cents out. Keeps the text as typed and tidies it when the user leaves the field. */
export function AmountField({ value, onChange, allowNegative, error, onBlur, inputClassName, ...rest }: AmountFieldProps) {
  const show = (cents: Cents | null) => (cents === null ? "" : formatCents(cents));
  const [text, setText] = useState(() => show(value));
  const [known, setKnown] = useState(value), [left, setLeft] = useState(false);
  // The value was changed from outside, for example by "use the rest" in a split.
  if (value !== known) { setKnown(value); setText(show(value)); }
  const wrong = left && text.trim() !== "" && value === null;
  return (
    <TextField {...rest} inputMode="decimal" value={text} error={error ?? (wrong ? "Type an amount such as 4.50." : null)}
      onChange={(t) => { const cents = parseAmount(t, allowNegative); setText(t); setKnown(cents); setLeft(false); onChange(cents); }}
      onBlur={(e) => { setLeft(true); if (value !== null) setText(show(value)); onBlur?.(e); }}
      inputClassName={cx("text-right", inputClassName)} />
  );
}
