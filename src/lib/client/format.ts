/** How amounts, dates and periods read on screen. Calendar dates never pass through the local time zone. */
import { formatCents, type Cents } from "@/shared/money";
import type { DashboardData, Direction, IsoDate, IsoInstant, Transaction } from "@/shared/types";

export const MINUS = "\u2212";
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const symbol = (currency: string) => (currency === "SGD" ? "S$" : currency === "USD" ? "US$" : `${currency} `);

/** "1,234.56", with a true minus sign. */
export const amount = (cents: Cents) => formatCents(cents).replace("-", MINUS);

/** "S$1,234.56", "−US$12.00". */
export const money = (cents: Cents, currency = "SGD") =>
  `${cents < 0 ? MINUS : ""}${symbol(currency)}${formatCents(Math.abs(cents))}`;

/** "+12.00" for money in, "−12.00" for money out. */
export const flow = (cents: Cents, direction: Direction) =>
  `${direction === "in" ? "+" : MINUS}${formatCents(Math.abs(cents))}`;

export const flowLabel = (direction: Direction) => (direction === "in" ? "Money in" : "Money out");

/** "1.2k", "860" for tight chart cells. */
export const shortAmount = (cents: Cents) => {
  const dollars = Math.round(Math.abs(cents) / 100);
  const text = dollars >= 1000 ? `${(dollars / 1000).toFixed(dollars >= 10000 ? 0 : 1)}k` : String(dollars);
  return cents < 0 ? MINUS + text : text;
};

export const percent = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : 0);

/** "12.5%"; something above zero that rounds to nothing is "<0.1%". */
export const percentText = (part: number, whole: number) => {
  const value = percent(part, whole);
  return value === 0 && part > 0 && whole > 0 ? "<0.1%" : `${value}%`;
};

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

const parts = (date: string) => ({
  y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)),
});

/** "8 Oct" */
export const dayLabel = (date: IsoDate) => `${parts(date).d} ${SHORT[parts(date).m - 1]}`;
/** "8 Oct 2026" */
export const dateLabel = (date: IsoDate) => `${dayLabel(date)} ${parts(date).y}`;
/** "Thu 8 Oct 2026" */
export const weekdayLabel = (date: IsoDate) => {
  const { y, m, d } = parts(date);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${dateLabel(date)}`;
};
/** "October 2026" from "2026-10" or any date in it. */
export const monthLabel = (month: string) => `${LONG[parts(month).m - 1]} ${parts(month).y}`;
export const monthName = (month: string) => LONG[parts(month).m - 1]!;
export const monthShort = (month: string) => SHORT[parts(month).m - 1]!;

const singapore = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function singaporeTime(instant: IsoInstant): { date: IsoDate; time: string } {
  const at = Object.fromEntries(singapore.formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  return { date: `${at.year}-${at.month}-${at.day}`, time: `${at.hour}:${at.minute}` };
}

/** "9 Nov 2026, 14:04" in Singapore time. */
export const instantLabel = (instant: IsoInstant) => {
  const { date, time } = singaporeTime(instant);
  return `${dateLabel(date)}, ${time}`;
};

const lastDay = (date: IsoDate) => new Date(Date.UTC(parts(date).y, parts(date).m, 0)).getUTCDate();
const wholeMonths = (from: IsoDate, to: IsoDate) => from.endsWith("-01") && parts(to).d === lastDay(to);

/** "October 2026", "2026", "July to September 2026" or "3 Jul to 30 Sep 2026". */
export function periodName(from: IsoDate, to: IsoDate): string {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  if (wholeMonths(from, to)) {
    if (from.slice(0, 7) === to.slice(0, 7)) return monthLabel(from);
    if (sameYear && from.slice(5) === "01-01" && to.slice(5) === "12-31") return from.slice(0, 4);
    return `${sameYear ? monthName(from) : monthLabel(from)} to ${monthLabel(to)}`;
  }
  if (from === to) return dateLabel(from);
  return `${sameYear ? dayLabel(from) : dateLabel(from)} to ${dateLabel(to)}`;
}

type Headline = DashboardData["headline"];

/** What the change is measured against: "September", "2025" or "the period before". */
export function previousName(previous: { from: IsoDate; to: IsoDate }, from: IsoDate, to: IsoDate): string {
  if (!wholeMonths(from, to)) return "the period before";
  if (from.slice(0, 7) === to.slice(0, 7)) return monthName(previous.from);
  if (from.slice(5) === "01-01" && to.slice(5) === "12-31") return previous.from.slice(0, 4);
  return "the period before";
}

export function change(
  headline: Headline, key: "spentCents" | "inCents" | "investedCents", from: IsoDate, to: IsoDate,
): { direction: "up" | "down" | "same" | "none"; text: string } {
  const previous = headline.previous;
  if (!previous) return { direction: "none", text: "No earlier period to compare yet" };
  const difference = headline[key] - previous[key];
  const name = previousName(previous, from, to);
  if (difference === 0) return { direction: "same", text: `Same as ${name}` };
  return {
    direction: difference > 0 ? "up" : "down",
    text: `${money(Math.abs(difference))} ${difference > 0 ? "more" : "less"} than ${name}`,
  };
}

const TREATMENT_NAMES = {
  investment: "Investment", pass_through: "Pass-through", own_transfer: "Own transfer", payback: "Payback",
} as const;

export const treatmentName = (treatment: Transaction["treatment"]) =>
  treatment === "normal" ? "Normal" : TREATMENT_NAMES[treatment];

/** The line under a merchant: its category, or why it has none. */
export function classLabel(
  tx: Pick<Transaction, "status" | "categoryId" | "treatment" | "splits">, categoryName: (id: number) => string,
): string {
  if (tx.status === "unreviewed") return "Not reviewed yet";
  if (tx.splits.length) return `Split in ${tx.splits.length}`;
  if (tx.categoryId !== null) return categoryName(tx.categoryId);
  return treatmentName(tx.treatment);
}
