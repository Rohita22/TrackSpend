/** Account, period and transaction filters in the query string, and the filter behind each clickable number. */
import type { IsoDate, Treatment, TxFilter } from "@/shared/types";

export type AccountId = number | "all";

export type Period =
  | { mode: "month"; month: string }
  | { mode: "year"; year: string }
  | { mode: "range"; from: IsoDate; to: IsoDate };

type Extra = Omit<TxFilter, "accountId" | "from" | "to">;

export interface UrlState {
  account: AccountId;
  /** Null = nothing chosen: the latest month with data. */
  period: Period | null;
  filter: Extra;
}

const pad = (n: number) => String(n).padStart(2, "0");
const monthEnd = (month: string) =>
  `${month}-${pad(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate())}`;

export function periodRange(period: Period): { from: IsoDate; to: IsoDate } {
  if (period.mode === "month") return { from: `${period.month}-01`, to: monthEnd(period.month) };
  if (period.mode === "year") return { from: `${period.year}-01-01`, to: `${period.year}-12-31` };
  const [from, to] = [period.from, period.to].sort() as [string, string];
  return { from, to };
}

export function periodOf(from: IsoDate, to: IsoDate): Period {
  const month = from.slice(0, 7);
  if (from === `${month}-01` && to === monthEnd(month)) return { mode: "month", month };
  const year = from.slice(0, 4);
  if (from === `${year}-01-01` && to === `${year}-12-31`) return { mode: "year", year };
  return { mode: "range", from, to };
}

export function stepMonth(month: string, by: number): string {
  const date = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return date.toISOString().slice(0, 7);
}

/** Switching between Month, Range and Year keeps the end of what was shown. */
export function withMode(mode: Period["mode"], current: Period): Period {
  const { from, to } = periodRange(current);
  if (mode === "month") return { mode, month: to.slice(0, 7) };
  if (mode === "year") return { mode, year: to.slice(0, 4) };
  return { mode, from, to };
}

const isDate = (s: string) =>
  /^\d{4}-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;
const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const int = (s: string) => (/^-?\d+$/.test(s) && Number.isSafeInteger(Number(s)) ? Number(s) : undefined);
const oneOf = <T extends string>(...values: T[]) => (s: string) => values.find((v) => v === s);
const text = (s: string) => s || undefined;

const FIELDS: { [K in keyof Extra]-?: (s: string) => Extra[K] } = {
  q: text,
  categoryId: int,
  personId: int,
  tagId: int,
  merchantId: int,
  treatment: oneOf<Treatment>("normal", "investment", "pass_through", "own_transfer", "payback"),
  direction: oneOf("in", "out"),
  paymentType: text,
  status: oneOf("unreviewed", "filed"),
  filedBy: oneOf("user", "auto"),
  minCents: int,
  maxCents: int,
  counts: oneOf("spent", "in", "invested"),
  importId: int,
  sort: oneOf("date", "amount", "merchant", "category"),
  order: oneOf("asc", "desc"),
};

/** The filter as the API takes it: the same names as `TxFilter`, empty values left out. */
export function filterParams(filter: TxFilter): URLSearchParams {
  return new URLSearchParams(
    Object.entries(filter).flatMap(([k, v]) => (v === undefined || v === null || v === "" ? [] : [[k, String(v)]])),
  );
}

/** Anything unreadable in the address bar is ignored. */
export function parseUrlState(search: string | URLSearchParams): UrlState {
  const p = new URLSearchParams(search);
  const account = int(p.get("account") ?? "") ?? "all";
  const month = p.get("month") ?? "";
  const year = p.get("year") ?? "";
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";
  const period: Period | null = isMonth(month) ? { mode: "month", month }
    : /^\d{4}$/.test(year) ? { mode: "year", year }
    : isDate(from) && isDate(to) ? { mode: "range", ...periodRange({ mode: "range", from, to }) }
    : null;
  const filter = Object.fromEntries(Object.entries(FIELDS).flatMap(([key, read]) => {
    const value = p.has(key) ? (read as (s: string) => unknown)(p.get(key)!) : undefined;
    return value === undefined ? [] : [[key, value]];
  })) as Extra;
  return { account, period, filter };
}

/** "" or "?account=2&month=2026-10&..." */
export function urlQuery({ account, period, filter }: UrlState): string {
  const p = new URLSearchParams();
  if (account !== "all") p.set("account", String(account));
  if (period?.mode === "month") p.set("month", period.month);
  if (period?.mode === "year") p.set("year", period.year);
  if (period?.mode === "range") {
    p.set("from", period.from);
    p.set("to", period.to);
  }
  filterParams(filter).forEach((v, k) => p.set(k, v));
  const out = p.toString();
  return out ? `?${out}` : "";
}

/** What the transactions list asks the API for. `latestMonth` stands in while no period is chosen. */
export function toTxFilter(state: UrlState, latestMonth?: string): TxFilter {
  const period = state.period ?? (latestMonth ? { mode: "month" as const, month: latestMonth } : null);
  return { ...state.filter, accountId: state.account, ...(period ? periodRange(period) : {}) };
}

export function fromTxFilter({ accountId, from, to, ...filter }: TxFilter): UrlState {
  return { account: accountId ?? "all", period: from && to ? periodOf(from, to) : null, filter };
}

export const transactionsHref = (filter: TxFilter) => `/transactions${urlQuery(fromTxFilter(filter))}`;

/** A link to another page: account and period stay, transaction filters do not. */
export const pageHref = (path: string, state: UrlState) => path + urlQuery({ ...state, filter: {} });

export interface Base { accountId: AccountId; from: IsoDate; to: IsoDate }

/** The filter behind each number and chart mark; its `countedCents` add up to the value clicked. */
export const drill = {
  spent: (b: Base): TxFilter => ({ ...b, counts: "spent" }),
  moneyIn: (b: Base): TxFilter => ({ ...b, counts: "in" }),
  invested: (b: Base): TxFilter => ({ ...b, counts: "invested" }),
  /** null = not reviewed yet. */
  category: (b: Base, categoryId: number | null, counts: "spent" | "in" = "spent"): TxFilter =>
    categoryId === null ? { ...b, counts, status: "unreviewed" } : { ...b, counts, categoryId },
  merchant: (b: Base, merchantId: number): TxFilter => ({ ...b, counts: "spent", merchantId }),
  account: (b: Base, accountId: number): TxFilter => ({ ...b, accountId, counts: "spent" }),
  paymentType: (b: Base, paymentType: string): TxFilter => ({ ...b, counts: "spent", paymentType }),
  day: (b: Base, date: IsoDate): TxFilter => ({ accountId: b.accountId, from: date, to: date, counts: "spent" }),
  /** Spent from the 1st of `month` up to `day`, for the running total. */
  upToDay: (b: Base, month: string, day: number): TxFilter => {
    const last = Number(monthEnd(month).slice(8));
    return {
      accountId: b.accountId, from: `${month}-01`, to: `${month}-${pad(Math.min(day, last))}`, counts: "spent",
    };
  },
  month: (b: Base, month: string, extra: Extra = {}): TxFilter =>
    ({ ...extra, accountId: b.accountId, from: `${month}-01`, to: monthEnd(month) }),
  autoFiled: (b: Base, month: string): TxFilter => drill.month(b, month, { filedBy: "auto" }),
  unreviewed: (b: Base): TxFilter => ({ ...b, status: "unreviewed" }),
};
