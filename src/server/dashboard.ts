import type { Database } from "@/db";
import { listAccounts } from "@/db/repo/accounts";
import { listStatementPeriods } from "@/db/repo/imports";
import type { Cents } from "@/shared/money";
import type { DashboardData, Transaction } from "@/shared/types";
import { addMonths, monthEnd, monthOf, monthsBetween, monthStart, previousPeriod, today } from "./dates";
import { countedParts, foreignAccountIds, headlineOf, queryTransactions } from "./money";

type CategoryId = number | null;
interface Tally { cents: Cents; count: number }

function bump<K>(map: Map<K, Tally>, key: K, cents: Cents): void {
  const entry = map.get(key) ?? { cents: 0, count: 0 };
  entry.cents += cents;
  entry.count += 1;
  map.set(key, entry);
}

const largestFirst = <T extends { cents: Cents }>(list: T[]) => list.sort((a, b) => b.cents - a.cents);

function headlines(rows: Transaction[]) {
  const sum = { spentCents: 0, inCents: 0, investedCents: 0 };
  for (const tx of rows) {
    const h = headlineOf(tx);
    if (h === "spent") sum.spentCents += tx.countedCents;
    else if (h === "in") sum.inCents += tx.countedCents;
    else if (h === "invested") sum.investedCents += tx.countedCents;
  }
  return sum;
}

function byCategory(rows: Transaction[], headline: "spent" | "in") {
  const map = new Map<CategoryId, Tally>();
  for (const tx of rows) {
    if (headlineOf(tx) !== headline) continue;
    const perRow = new Map<CategoryId, Cents>();
    for (const p of countedParts(tx)) {
      perRow.set(p.categoryId, (perRow.get(p.categoryId) ?? 0) + p.cents);
    }
    for (const [categoryId, cents] of perRow) bump(map, categoryId, cents);
  }
  return largestFirst([...map].map(([categoryId, t]) => ({ categoryId, ...t })));
}

/** Cumulative Spent by day. Null after the last day there is data for. */
function running(rows: Transaction[], month: string, lastKnown: string | null): (Cents | null)[] {
  const days = new Array<Cents>(31).fill(0);
  for (const tx of rows) {
    if (monthOf(tx.date) === month && headlineOf(tx) === "spent") days[Number(tx.date.slice(8)) - 1]! += tx.countedCents;
  }
  const length = Number(monthEnd(month).slice(8));
  const known = lastKnown === null || monthOf(lastKnown) < month
    ? 0
    : monthOf(lastKnown) > month ? length : Number(lastKnown.slice(8));
  let total = 0;
  return days.map((cents, i) => (i < known ? (total += cents) : null));
}

export function defaultMonth(db: Database): string {
  return monthOf((db.prepare("SELECT MAX(date) FROM transactions").pluck().get() as string | null) ?? today());
}

export function dashboard(db: Database, accountId: number | "all", from: string, to: string): DashboardData {
  const accounts = listAccounts(db);
  const foreign = foreignAccountIds(db);
  const scope = accountId === "all" ? accounts : accounts.filter((a) => a.id === accountId);
  const inScope = (id: number) => accountId === "all" || id === accountId;
  const periods = listStatementPeriods(db).filter((p) => inScope(p.accountId));

  const lastMonth = monthOf(to);
  const prevMonth = addMonths(lastMonth, -1);
  const previous = previousPeriod(from, to);
  const trendStart = addMonths(lastMonth, -23);

  // One fetch covers the period, the one before it and the trend.
  const earliest = [monthStart(trendStart), previous.from, from].sort()[0]!;
  const latest = [monthEnd(lastMonth), to].sort()[1]!;
  const all = queryTransactions(db, { accountId, from: earliest, to: latest, sort: "date", order: "asc" });
  const within = (a: string, b: string) => all.filter((t) => t.date >= a && t.date <= b);
  const counted = (list: Transaction[]) => list.filter((t) => !foreign.has(t.accountId));
  const rows = counted(within(from, to));

  const hasPrevious = within(previous.from, previous.to).length > 0
    || periods.some((p) => p.periodStart <= previous.to && p.periodEnd >= previous.from);
  const headline = {
    ...headlines(rows),
    previous: hasPrevious ? { ...previous, ...headlines(counted(within(previous.from, previous.to))) } : null,
  };

  const perAccount = scope.map((a) => {
    const closing = periods.filter((p) => p.accountId === a.id && p.periodEnd <= to)
      .sort((x, y) => x.periodEnd.localeCompare(y.periodEnd) || x.importId - y.importId).at(-1);
    return { accountId: a.id, balanceCents: closing?.closingCents ?? null, asOf: closing?.periodEnd ?? null };
  });

  // Months still to come are not missing. Over several months, neither is anything before the first statement.
  const everyPeriod = listStatementPeriods(db);
  const firstStatement = everyPeriod.map((p) => monthOf(p.periodStart)).sort()[0];
  let wanted = monthsBetween(monthOf(from), lastMonth).filter((m) => m <= monthOf(today()));
  if (monthOf(from) !== lastMonth && firstStatement) wanted = wanted.filter((m) => m >= firstStatement);
  const missingIn = (list: string[]) => list.flatMap((month) =>
    scope.filter((a) => !periods.some((p) =>
      p.accountId === a.id && p.periodStart <= monthEnd(month) && p.periodEnd >= monthStart(month)))
      .map((a) => ({ accountId: a.id, month })));
  const missingStatements = missingIn(wanted);

  const unreviewed = { count: 0, outCents: 0, inCents: 0 };
  let unlinkedPaybackCents = 0;
  const moved = { inCents: 0, outCents: 0 };
  for (const tx of within(from, to)) {
    if (tx.status === "unreviewed") unreviewed.count += 1;
    if (foreign.has(tx.accountId)) continue;
    if (tx.status === "unreviewed") unreviewed[tx.direction === "out" ? "outCents" : "inCents"] += tx.amountCents;
    if (tx.treatment === "payback") {
      unlinkedPaybackCents += tx.amountCents
        - tx.paybacks.filter((l) => l.paybackTxId === tx.id).reduce((sum, l) => sum + l.amountCents, 0);
    }
    if (tx.treatment === "own_transfer") moved[tx.direction === "out" ? "outCents" : "inCents"] += tx.amountCents;
  }

  const firstDate = db.prepare("SELECT MIN(date) FROM transactions WHERE @id IS NULL OR account_id = @id").pluck()
    .get({ id: accountId === "all" ? null : accountId }) as string | null;
  const firstMonth = firstDate ? [monthOf(firstDate), trendStart].sort()[1]! : null;
  const months = firstMonth === null ? [] : monthsBetween(firstMonth, lastMonth).map((month) => {
    const list = within(monthStart(month), monthEnd(month));
    const imported = list.filter((t) => t.importId !== null).length;
    const auto = db.prepare(`SELECT COUNT(*) FROM transactions WHERE auto_filed_at_import = 1
        AND import_id IS NOT NULL AND date BETWEEN @from AND @to AND (@id IS NULL OR account_id = @id)`).pluck()
      .get({ from: monthStart(month), to: monthEnd(month), id: accountId === "all" ? null : accountId }) as number;
    return {
      month,
      ...headlines(counted(list)),
      byCategory: byCategory(counted(list), "spent").map(({ categoryId, cents }) => ({ categoryId, cents })),
      autoFiledPercent: imported ? Math.round((auto * 1000) / imported) / 10 : null,
    };
  });

  const dataDates = [...all.map((t) => t.date), ...periods.map((p) => p.periodEnd)].sort();
  const lastKnown = dataDates.at(-1) ?? null;
  const knownIn = (month: string) =>
    dataDates.some((d) => monthOf(d) === month) ? lastKnown : null;
  const thisRun = running(counted(all), lastMonth, knownIn(lastMonth));
  const lastRun = running(counted(all), prevMonth, knownIn(prevMonth));

  const daily = new Map<string, Tally>();
  const merchants = new Map<number, Tally & { name: string }>();
  const perSpendingAccount = new Map<number, Tally>();
  const paymentTypes = new Map<string, Tally>();
  for (const tx of rows) {
    if (headlineOf(tx) !== "spent") continue;
    bump(daily, tx.date, tx.countedCents);
    bump(perSpendingAccount, tx.accountId, tx.countedCents);
    bump(paymentTypes, tx.paymentType, tx.countedCents);
    if (tx.merchantId !== null) {
      const m = merchants.get(tx.merchantId) ?? { name: tx.merchantName, cents: 0, count: 0 };
      m.cents += tx.countedCents;
      m.count += 1;
      merchants.set(tx.merchantId, m);
    }
  }

  return {
    trendMissingStatements: missingIn(months.map((m) => m.month).filter((m) => m <= monthOf(today()))),
    accountId, from, to, accounts, headline,
    balance: {
      combinedCents: perAccount.filter((a) => !foreign.has(a.accountId))
        .reduce((sum, a) => sum + (a.balanceCents ?? 0), 0),
      perAccount,
    },
    missingStatements,
    unreviewed,
    unlinkedPaybackCents,
    movedBetweenAccounts: accountId === "all" ? null : moved,
    byCategory: byCategory(rows, "spent"),
    incomeByCategory: byCategory(rows, "in"),
    months,
    runningTotal: thisRun.map((thisCents, i) => ({ day: i + 1, thisCents, lastCents: lastRun[i]! })),
    dailySpend: [...daily].map(([date, t]) => ({ date, ...t })).sort((a, b) => a.date.localeCompare(b.date)),
    topMerchants: largestFirst([...merchants].map(([merchantId, m]) => ({ merchantId, ...m }))).slice(0, 10),
    byAccount: largestFirst([...perSpendingAccount].map(([id, t]) => ({ accountId: id, cents: t.cents }))),
    byPaymentType: largestFirst([...paymentTypes].map(([paymentType, t]) => ({ paymentType, ...t }))),
  };
}
