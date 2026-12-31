/**
 * The one definition of Spent, Money in and Invested, and the one query used by the transactions list,
 * the CSV export and the dashboard. Every headline and chart is a sum of `countedCents` from here.
 */
import type { Database } from "@/db";
import { TX_SELECT, toTransactions, type TxRow } from "@/db/repo/transactions";
import { allocate, toCents, type Cents } from "@/shared/money";
import type { Direction, Transaction, Treatment, TxFilter } from "@/shared/types";

export type Headline = NonNullable<TxFilter["counts"]>;

export function headlineOf(row: { direction: Direction; treatment: Treatment }): Headline | null {
  if (row.treatment === "investment") return "invested";
  if (row.treatment !== "normal") return null;
  return row.direction === "out" ? "spent" : "in";
}

export interface Part { categoryId: number | null; cents: Cents }

/**
 * What a row adds to its headline, by category. An expense is net of its linked paybacks, shared over split
 * parts in proportion. Money back from the broker is negative Invested.
 */
export function countedParts(tx: Transaction): Part[] {
  const headline = headlineOf(tx);
  if (headline === null) return [];
  if (headline === "invested") {
    return [{ categoryId: tx.categoryId, cents: tx.direction === "out" ? tx.amountCents : -tx.amountCents }];
  }
  const paidBack = headline === "spent"
    ? tx.paybacks.filter((l) => l.expenseTxId === tx.id).reduce((sum, l) => sum + l.amountCents, 0)
    : 0;
  const net = tx.amountCents - paidBack;
  if (tx.splits.length === 0) return [{ categoryId: tx.categoryId, cents: net }];
  const shares = allocate(net, tx.splits.map((s) => s.amountCents));
  return tx.splits.map((s, i) => ({ categoryId: s.categoryId, cents: shares[i]! }));
}

export const countedCents = (tx: Transaction, categoryId?: number): Cents =>
  countedParts(tx)
    .filter((p) => categoryId === undefined || p.categoryId === categoryId)
    .reduce((sum, p) => sum + p.cents, 0);

/** Only SGD is ever added up. Rows of an account in another currency are listed but count 0. */
export function foreignAccountIds(db: Database): Set<number> {
  return new Set(db.prepare("SELECT id FROM accounts WHERE currency <> 'SGD'").pluck().all() as number[]);
}

/** Sets `countedCents` on rows that were fetched some other way. */
export function withCounted(db: Database, rows: Transaction[], categoryId?: number): Transaction[] {
  const foreign = foreignAccountIds(db);
  for (const tx of rows) tx.countedCents = foreign.has(tx.accountId) ? 0 : countedCents(tx, categoryId);
  return rows;
}

const HAS_SPLITS = "EXISTS (SELECT 1 FROM splits s WHERE s.transaction_id = t.id)";

function amountIn(q: string): number | null {
  try {
    return Math.abs(toCents(q));
  } catch {
    return null;
  }
}

/** Every row matching the filter, sorted, with `countedCents` set. */
export function queryTransactions(db: Database, filter: TxFilter): Transaction[] {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  const add = (sql: string, values: Record<string, unknown> = {}) => {
    where.push(sql);
    Object.assign(params, values);
  };

  const { accountId, q, counts } = filter;
  if (accountId !== undefined && accountId !== "all") add("t.account_id = @accountId", { accountId });
  if (filter.from) add("t.date >= @from", { from: filter.from });
  if (filter.to) add("t.date <= @to", { to: filter.to });
  if (filter.categoryId !== undefined) {
    add(`(EXISTS (SELECT 1 FROM splits s WHERE s.transaction_id = t.id AND s.category_id = @categoryId)
        OR (t.category_id = @categoryId AND NOT ${HAS_SPLITS}))`, { categoryId: filter.categoryId });
  }
  if (filter.personId !== undefined) add("t.person_id = @personId", { personId: filter.personId });
  if (filter.tagId !== undefined) {
    add("EXISTS (SELECT 1 FROM transaction_tags x WHERE x.transaction_id = t.id AND x.tag_id = @tagId)",
      { tagId: filter.tagId });
  }
  if (filter.merchantId !== undefined) add("t.merchant_id = @merchantId", { merchantId: filter.merchantId });
  if (filter.treatment) add("t.treatment = @treatment", { treatment: filter.treatment });
  if (filter.direction) add("t.direction = @direction", { direction: filter.direction });
  if (filter.paymentType !== undefined) add("t.payment_type = @paymentType", { paymentType: filter.paymentType });
  if (filter.status) add("t.status = @status", { status: filter.status });
  if (filter.filedBy) add("t.filed_by = @filedBy", { filedBy: filter.filedBy });
  if (filter.minCents !== undefined) add("t.amount_cents >= @minCents", { minCents: filter.minCents });
  if (filter.maxCents !== undefined) add("t.amount_cents <= @maxCents", { maxCents: filter.maxCents });
  if (filter.importId !== undefined) add("t.import_id = @importId", { importId: filter.importId });
  if (counts === "invested") add("t.treatment = 'investment'");
  else if (counts) {
    add("t.treatment = 'normal' AND t.direction = @countsDirection",
      { countsDirection: counts === "spent" ? "out" : "in" });
  }
  if (q?.trim()) {
    const has = (column: string) => `instr(lower(COALESCE(${column}, '')), lower(@q)) > 0`;
    const amount = amountIn(q);
    add(`(${["m.name", "t.raw_text", "t.note", "p.name", "c.name"].map(has).join(" OR ")}
        OR EXISTS (SELECT 1 FROM transaction_tags x JOIN tags g ON g.id = x.tag_id
                   WHERE x.transaction_id = t.id AND ${has("g.name")})
        ${amount === null ? "" : "OR t.amount_cents = @qCents"})`,
      amount === null ? { q: q.trim() } : { q: q.trim(), qCents: amount });
  }

  const sort = filter.sort ?? "date";
  const order = (filter.order ?? (sort === "date" || sort === "amount" ? "desc" : "asc")) === "asc" ? "ASC" : "DESC";
  const column = {
    date: "t.date", amount: "t.amount_cents", merchant: "m.name COLLATE NOCASE", category: "c.name COLLATE NOCASE",
  }[sort];
  const rows = db.prepare(`${TX_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY ${column} ${order}, t.date DESC, t.id ${order}`).all(params) as TxRow[];
  return withCounted(db, toTransactions(db, rows), filter.categoryId);
}

/** `outCents` is the Spent part and `inCents` the Money in part of these rows; investments are in neither. */
export function totals(rows: Transaction[]): { countedCents: Cents; inCents: Cents; outCents: Cents } {
  const sum = { countedCents: 0, inCents: 0, outCents: 0 };
  for (const tx of rows) {
    sum.countedCents += tx.countedCents;
    const headline = headlineOf(tx);
    if (headline === "spent") sum.outCents += tx.countedCents;
    if (headline === "in") sum.inCents += tx.countedCents;
  }
  return sum;
}
