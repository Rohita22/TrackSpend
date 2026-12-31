import type { HTMLAttributes, ReactNode, TdHTMLAttributes } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

/** A table that scrolls sideways inside its own box, never the page. */
export function Table({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cx("max-w-full overflow-x-auto", className)}>
      <table className="w-full border-collapse">{children}</table>
    </div>
  );
}
export const THead = ({ children }: { children: ReactNode }) => <thead><tr>{children}</tr></thead>;
export const TBody = ({ children }: { children: ReactNode }) => <tbody>{children}</tbody>;

export interface ThProps { children?: ReactNode; /** Amounts and counts, on the right. */ num?: boolean; /** Current order when this column sorts the table. */ sort?: "asc" | "desc" | null; onSort?: () => void; className?: string }
export function Th({ children, num, sort, onSort, className }: ThProps) {
  return (
    <th scope="col" aria-sort={onSort ? (sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none") : undefined}
      className={cx("py-2 text-small font-normal text-muted not-first:pl-4", num ? "text-right" : "text-left", "whitespace-nowrap", className)}>
      {onSort ? (
        <button type="button" onClick={onSort} className={cx("inline-flex items-center gap-1.5 hover:text-ink", sort && "text-ink")}>
          {children}<Icon name={sort === "asc" ? "up" : "down"} size={10} className={sort ? "" : "opacity-0"} />
        </button>
      ) : children}
    </th>
  );
}
export interface TrProps extends HTMLAttributes<HTMLTableRowElement> { /** The totals, first in the body. */ total?: boolean; /** The row a failed check points at. */ bad?: boolean; selected?: boolean }
export function Tr({ total, bad, selected, className, ...rest }: TrProps) {
  return <tr {...rest} aria-selected={selected} className={cx("border-t", total ? "border-field font-semibold" : "border-hairline", bad && "bg-[color-mix(in_srgb,var(--warn)_9%,var(--surface))] font-semibold", selected && "bg-selected", className)} />;
}
export interface TdProps extends TdHTMLAttributes<HTMLTableCellElement> { num?: boolean }
export function Td({ num, className, ...rest }: TdProps) {
  return <td {...rest} className={cx("py-2 whitespace-nowrap not-first:pl-4", num ? "text-right" : "text-left", className)} />;
}
