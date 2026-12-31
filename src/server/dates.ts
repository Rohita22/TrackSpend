/** Calendar arithmetic on "YYYY-MM-DD" strings. */
import type { IsoDate } from "@/shared/types";

const DAY = 86_400_000;
const ms = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const singapore = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit",
});
/** The Singapore date of an instant, which is what the tables show. */
export const singaporeDate = (instant: string): IsoDate => singapore.format(new Date(instant));

/** Today on this computer's clock. */
export function today(): IsoDate {
  const d = new Date();
  return iso(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}
export const isDate = (s: string) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(ms(s)) && iso(ms(s)) === s;
export const addDays = (d: IsoDate, n: number) => iso(ms(d) + n * DAY);
export const daysBetween = (from: IsoDate, to: IsoDate) => Math.round((ms(to) - ms(from)) / DAY);
export const monthOf = (d: IsoDate) => d.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export const monthStart = (month: string): IsoDate => `${month}-01`;
export const monthEnd = (month: string): IsoDate => addDays(`${addMonths(month, 1)}-01`, -1);

export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Whole calendar months compare with as many months before; any other range with as many days before. */
export function previousPeriod(from: IsoDate, to: IsoDate): { from: IsoDate; to: IsoDate } {
  const first = monthOf(from);
  const last = monthOf(to);
  if (from === monthStart(first) && to === monthEnd(last)) {
    const count = monthsBetween(first, last).length;
    return { from: monthStart(addMonths(first, -count)), to: monthEnd(addMonths(first, -1)) };
  }
  const days = daysBetween(from, to) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}
