import type { Cents } from "@/shared/money";
import type { Direction } from "@/shared/types";
import { cx } from "./cx";
import { formatMoney } from "./format";
import { Icon } from "./Icon";

export interface AmountProps {
  cents: Cents;
  /** Adds "+" or a minus sign and says it to screen readers. Give positive cents with it. */
  direction?: Direction;
  /** "SGD" shows S$, "USD" shows US$. Leave out in lists where the unit is clear. */
  currency?: string;
  /** An arrow as well, where the amount stands alone. */
  arrow?: boolean;
  className?: string;
}

/** Money in or out is told by the sign (and arrow), never by colour. */
export function Amount({ cents, direction, currency, arrow, className }: AmountProps) {
  return (
    <span className={cx("whitespace-nowrap", className)}>
      {direction && <span className="sr-only">{direction === "in" ? "Money in" : "Money out"} </span>}
      {arrow && direction && <Icon name={direction} size={11} className="mr-1.5" />}
      {direction && <span aria-hidden>{direction === "in" ? "+" : "\u2212"}</span>}
      {formatMoney(cents, currency)}
    </span>
  );
}
