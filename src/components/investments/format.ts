import Decimal from "decimal.js";
import { amount, dayLabel } from "@/lib/client/format";
import { seriesColor } from "@/components/charts/theme";
import type { InvestmentsData, InvestmentTable, Transaction } from "@/shared/types";

export const NOUN: Record<InvestmentTable, string> = {
  trades: "trade", deposits: "deposit", rebates: "rebate", fx: "conversion", dividends: "dividend",
};

/** Colours follow the order of the first trade, so a ticker keeps its own. */
export function tickerColors(data: InvestmentsData) {
  const all = [...new Set([...data.trades].sort((a, b) => a.tradedAt.localeCompare(b.tradedAt)).map((t) => t.ticker)
    .concat(data.dividends.map((d) => d.ticker)))];
  return (ticker: string) => seriesColor(ticker, all);
}

export const sum = <T>(list: T[], value: (x: T) => number) => list.reduce((total, x) => total + value(x), 0);
export const shares = (list: { shares: string; side: "buy" | "sell" }[]) =>
  list.reduce((total, t) => (t.side === "buy" ? total.plus(t.shares) : total.minus(t.shares)), new Decimal(0)).toString();
/** At least `places` decimals, and never fewer than were printed. */
const exact = (value: string | number, places: number) => {
  const number = new Decimal(value);
  return number.toFixed(Math.max(places, number.decimalPlaces()));
};
export const rate = (value: string | number) => exact(value, 4);
export const price = (value: string) => exact(value, 2);
export const bankRow = (tx: Transaction, bank: string) => `${dayLabel(tx.date)}, ${bank} ${amount(tx.amountCents)}`;
