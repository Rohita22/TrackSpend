import Decimal from "decimal.js";
import { toCents, type Cents } from "../shared/money";
import type { IsoDate } from "../shared/types";
import type { PageText, TextItem } from "./types";

/** Text runs on one visual line, left to right. */
export interface Line {
  page: number;
  y: number;
  items: TextItem[];
}

export const right = (i: TextItem) => i.x + i.width;

/** Joins runs left to right; a visible gap becomes one space. */
export function joinItems(items: TextItem[]): string {
  let out = "";
  let end: number | null = null;
  for (const i of [...items].sort((a, b) => a.x - b.x)) {
    if (end !== null && i.x - end > 0.12 * i.height) out += " ";
    out += i.str;
    end = right(i);
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Glues runs that touch, so "1,0" + "00.00" is one amount again. */
function glue(items: TextItem[]): TextItem[] {
  const out: TextItem[] = [];
  for (const i of items) {
    const last = out.at(-1);
    const gap = last ? i.x - right(last) : Infinity;
    if (last && gap > -1 && gap <= 0.12 * i.height) {
      last.str += i.str;
      last.width = right(i) - last.x;
    } else out.push({ ...i });
  }
  return out;
}

/** Upright text sorted into visual lines: top to bottom, then left to right. */
export function toLines(page: PageText, tolerance = 2): Line[] {
  const items = page.items.filter((i) => !i.rotated && i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  for (const i of items) {
    const last = lines.at(-1);
    if (last && i.y - last.y <= tolerance) last.items.push(i);
    else lines.push({ page: page.page, y: i.y, items: [i] });
  }
  for (const l of lines) l.items = glue(l.items.sort((a, b) => a.x - b.x));
  return lines;
}

export const lineText = (l: Line) => joinItems(l.items);

const AMOUNT = /^(?:[A-Z]{3}\s*)?(\()?([-−+]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*(\))?\s*(-|−|CR|DR)?$/i;

/** "1,234.56", "SGD 0.00", "-0.99", "100.00-", "100.00 DR" -> signed cents. Null when it is not an amount. */
export function parseAmount(text: string): Cents | null {
  const m = AMOUNT.exec(text.trim());
  if (!m) return null;
  const negative = Boolean(m[1]) || /[-−]/.test(m[2]!) || /^(-|−|DR)$/i.test(m[5] ?? "");
  try {
    const cents = toCents(m[3]!);
    return negative && cents !== 0 ? -cents : cents;
  } catch {
    return null;
  }
}

/** "1,234.5600" -> "1234.56", as an exact decimal string. Null when it is not a number. */
export function parseDecimal(text: string): string | null {
  const t = text.replace(/[,\s]/g, "").replace("−", "-");
  return /^-?(\d+(\.\d*)?|\.\d+)$/.test(t) ? new Decimal(t).toFixed() : null;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
export const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toUpperCase()) + 1;

export function makeDate(y: number, m: number, d: number): IsoDate | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export const dayNumber = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** "1 NOV 2026" -> "2026-11-01". */
export function parseLongDate(text: string): IsoDate | null {
  const m = /^(\d{1,2})\s*([A-Z]{3,9})\s*(\d{4})$/i.exec(text.trim());
  return m ? makeDate(Number(m[3]), monthNumber(m[2]!), Number(m[1])) : null;
}

/** "03/11/2026" or "31/10/26" -> ISO date. */
export function parseSlashDate(text: string): IsoDate | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(text.trim());
  if (!m) return null;
  return makeDate(m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
}

/** A day and month with no year: picks the year that lands inside, or closest to, the period. */
export function resolveYear(day: number, month: number, start: IsoDate, end: IsoDate): IsoDate | null {
  let best: { date: IsoDate; distance: number } | null = null;
  for (let y = Number(start.slice(0, 4)) - 1; y <= Number(end.slice(0, 4)) + 1; y++) {
    const date = makeDate(y, month, day);
    if (!date) continue;
    const n = dayNumber(date);
    const distance = Math.max(dayNumber(start) - n, n - dayNumber(end), 0);
    if (!best || distance < best.distance) best = { date, distance };
  }
  return best?.date ?? null;
}

/** Left edges of a bank table's columns, read from its printed header. */
export interface BankColumns {
  description: number;
  cheque: number | null;
  withdrawal: number;
  deposit: number;
  balance: number;
}

export function readBankHeader(line: Line): BankColumns | null {
  const at = (re: RegExp) => line.items.find((i) => re.test(i.str.trim()))?.x ?? null;
  const description = at(/^Description/i);
  const withdrawal = at(/^Withdrawal/i);
  const deposit = at(/^Deposit/i);
  const balance = at(/^Balance/i);
  if (description === null || withdrawal === null || deposit === null || balance === null) return null;
  return { description, cheque: at(/^Cheque/i), withdrawal, deposit, balance };
}

/**
 * Amounts are right-aligned a little past their header, so the column is the last header that
 * starts left of the amount's right edge. Long amounts grow to the left and stay in their column.
 */
export function readAmounts(items: TextItem[], c: BankColumns) {
  const out: { withdrawal: Cents | null; deposit: Cents | null; balance: Cents | null; rest: TextItem[] } = {
    withdrawal: null, deposit: null, balance: null, rest: [],
  };
  for (const i of items) {
    const r = right(i);
    const cents = r >= c.withdrawal && /\d/.test(i.str) ? parseAmount(i.str) : null;
    const column = r >= c.balance ? "balance" : r >= c.deposit ? "deposit" : "withdrawal";
    // An amount has cents; a bare number is a reference or cheque number.
    if (cents === null || !/\.\d\d/.test(i.str) || out[column] !== null) out.rest.push(i);
    else out[column] = cents;
  }
  return out;
}
