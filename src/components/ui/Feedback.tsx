import type { ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";

/** A thin line. `label` says what is counted, such as "12 of 31 cards". */
export function Progress({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className={cx("h-0.75 overflow-hidden rounded-full bg-hairline", className)}>
      <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${share}%` }} />
    </div>
  );
}

/** Nothing here yet. Says what will appear and offers the next step. `compact` is for inside a chart or panel. */
export function EmptyState({ title, children, action, compact, className }: { title: string; children?: ReactNode; action?: ReactNode; compact?: boolean; className?: string }) {
  return (
    <div className={cx(compact ? "py-6 text-muted" : "mx-auto max-w-105 py-16 text-center", className)}>
      <p className={compact ? "" : "text-dialog font-semibold tracking-tight"}>{title}</p>
      {children && <div className={compact ? "mt-1" : "mt-2 text-muted"}>{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Something failed. Say what, in plain words, and what to do. */
export function ErrorState({ title = "This did not load", message, onRetry, className }: { title?: string; message: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cx("py-6", className)}>
      <p className="font-semibold text-warn">{title}</p>
      <p className="mt-1 text-muted wrap-anywhere">{message}</p>
      {onRetry && <Button onClick={onRetry} className="mt-4">Try again</Button>}
    </div>
  );
}

/** A grey shape in the size of what is coming. Give the parent aria-busy. */
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx("animate-pulse rounded-sm bg-sunken", className ?? "h-4 w-full")} />;
