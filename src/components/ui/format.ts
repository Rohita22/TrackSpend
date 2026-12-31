import { formatCents, type Cents } from "@/shared/money";
import type { IsoDate } from "@/shared/types";

export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
] as const;
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const MINUS = "\u2212";
const symbol = (currency: string) => (currency === "SGD" ? "S$" : currency === "USD" ? "US$" : `${currency} `);

/** 123456 -> "1,234.56"; with a currency "S$1,234.56". Negative values get a real minus sign in front. */
export function formatMoney(cents: Cents, currency?: string): string {
  return `${cents < 0 ? MINUS : ""}${currency ? symbol(currency) : ""}${formatCents(Math.abs(cents))}`;
}

const monthIndex = (iso: string) => Number(iso.slice(5, 7)) - 1;
const pad = (n: number) => String(n).padStart(2, "0");
const utc = (iso: IsoDate) => new Date(`${iso}T00:00:00Z`);

/** "2026-11-03" -> "3 Nov 2026", or "3 Nov" without the year. */
export function formatDate(date: IsoDate, year = true): string {
  return `${Number(date.slice(8, 10))} ${MONTHS_SHORT[monthIndex(date)]}${year ? ` ${date.slice(0, 4)}` : ""}`;
}
/** "2026-11" -> "November 2026". */
export const formatMonth = (month: string): string => `${MONTHS_LONG[monthIndex(month)]} ${month.slice(0, 4)}`;

export const daysInMonth = (month: string): number =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** Monday = 0. */
export const weekday = (date: IsoDate): number => (utc(date).getUTCDay() + 6) % 7;
export function addDays(date: IsoDate, days: number): IsoDate {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function addMonths(month: string, count: number): string {
  const n = Number(month.slice(0, 4)) * 12 + monthIndex(month) + count;
  return `${String(Math.floor(n / 12)).padStart(4, "0")}-${pad((n % 12) + 1)}`;
}
/** The same day some months away, or that month's last day. */
export function addMonthsToDate(date: IsoDate, count: number): IsoDate {
  const month = addMonths(date.slice(0, 7), count);
  return `${month}-${pad(Math.min(Number(date.slice(8, 10)), daysInMonth(month)))}`;
}
/** Today in the user's own time zone. */
export function today(): IsoDate {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
