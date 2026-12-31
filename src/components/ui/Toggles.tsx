import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  /** Only read out, for a row's checkbox in a table. */
  hideLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

const row = (disabled?: boolean) => cx("inline-flex min-h-9 items-center gap-2.5", disabled && "opacity-45");

/** Choosing rows, or agreeing to something before a button is pressed. `mixed` is for "some of them". */
export function Checkbox({ checked, onChange, label, hideLabel, disabled, mixed, className }: ToggleProps & { mixed?: boolean }) {
  return (
    <label className={cx(row(disabled), className)}>
      <span className="relative grid size-4.5 flex-none place-items-center">
        <input type="checkbox" checked={checked} disabled={disabled} ref={(el) => { if (el) el.indeterminate = Boolean(mixed); }} onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 m-0 size-full cursor-[inherit] appearance-none rounded-xs border border-control bg-surface checked:border-accent checked:bg-accent indeterminate:border-accent indeterminate:bg-accent" />
        {(checked || mixed) && <Icon name={mixed ? "minus" : "tick"} className="pointer-events-none relative text-on-accent" />}
      </span>
      <span className={hideLabel ? "sr-only" : undefined}>{label}</span>
    </label>
  );
}

/** A setting that takes effect at once, such as "Always ask me". */
export function Switch({ checked, onChange, label, hideLabel, disabled, className }: ToggleProps) {
  return (
    <label className={cx(row(disabled), className)}>
      <span className="relative h-5.25 w-9 flex-none">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 m-0 size-full cursor-[inherit] appearance-none rounded-full bg-control transition-colors duration-150 checked:bg-accent" />
        <span aria-hidden className="pointer-events-none absolute top-0.75 left-0.75 size-3.75 rounded-full bg-surface transition-[translate] duration-150 peer-checked:translate-x-3.75" />
      </span>
      <span className={hideLabel ? "sr-only" : undefined}>{label}</span>
    </label>
  );
}
