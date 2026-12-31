import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";
import { Kbd } from "./Kbd";

const VARIANTS = {
  /** One per view: the next step. */
  primary: "min-h-10 rounded-md bg-accent px-4.5 text-on-accent font-semibold hover:bg-accent-ink aria-disabled:bg-sunken aria-disabled:text-muted",
  secondary: "min-h-9 rounded-md border border-line px-3.5 font-medium hover:border-field hover:bg-hover",
  /** A step that cannot be taken back, inside a confirmation. */
  danger: "min-h-10 rounded-md border border-warn px-4.5 font-semibold text-warn hover:bg-hover",
  /** Text only, for the less common actions. */
  quiet: "min-h-9 text-muted hover:text-ink",
  link: "text-accent-ink hover:underline underline-offset-3",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  icon?: IconName;
  /** Shortcut shown after the label. */
  kbd?: string;
  /** Shows that work is going on and ignores presses. */
  busy?: boolean;
  /** Looks unavailable but can still be focused and pressed, so the press can explain what is missing. */
  notReady?: boolean;
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}

export function Button({ variant = "secondary", icon, kbd, busy, notReady, className, children, onClick, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type} {...rest} aria-busy={busy || undefined} aria-disabled={notReady || busy || undefined}
      onClick={busy ? (e) => e.preventDefault() : onClick}
      className={cx("inline-flex items-center justify-center gap-2 text-left whitespace-nowrap transition-colors duration-150 disabled:opacity-45",
        VARIANTS[variant], className)}
    >
      {icon && <Icon name={icon} />}
      {children}
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> {
  icon: IconName;
  /** What it does, for screen readers and as a tooltip. */
  label: string;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({ icon, label, className, type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      type={type} title={label} aria-label={label} {...rest}
      className={cx("inline-grid size-9 flex-none place-items-center rounded-md text-muted transition-colors duration-150 hover:enabled:bg-hover hover:enabled:text-ink disabled:opacity-45", className)}
    >
      <Icon name={icon} size={13} />
    </button>
  );
}
