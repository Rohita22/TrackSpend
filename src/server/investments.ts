import Decimal from "decimal.js";
import type { Database } from "@/db";
import {
  deleteInvestment, insertInvestment, listInvestments, setDepositMatch, tradedTickers, updateInvestment,
  type InvestmentRows,
} from "@/db/repo/investments";
import { getTransaction } from "@/db/repo/transactions";
import { RepoError } from "@/db/repo/util";
import type { Cents } from "@/shared/money";
import type {
  DepositRow, InvestmentsData, InvestmentTable, RebateRow, TickerSummary, TradeRow,
} from "@/shared/types";
import { monthOf, singaporeDate } from "./dates";
import { matchDeposits } from "./deposits";

const cents = (d: Decimal) => d.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : 0);
const total = <T>(list: T[], value: (x: T) => number) => list.reduce((sum, x) => sum + value(x), 0);

interface Lot { shares: Decimal; cost: Decimal }

/** Takes the oldest shares first and gives up their share of the cost. Returns what there were no shares for. */
function sell(lots: Lot[], shares: Decimal): Decimal {
  let left = shares;
  while (left.gt(0) && lots.length) {
    const lot = lots[0]!;
    if (lot.shares.lte(left)) {
      left = left.minus(lot.shares);
      lots.shift();
    } else {
      lot.cost = lot.cost.minus(lot.cost.times(left).div(lot.shares));
      lot.shares = lot.shares.minus(left);
      left = new Decimal(0);
    }
  }
  return left;
}

/** USD trades only. `invested` is what the shares still held cost, without fees. */
function holdings(trades: TradeRow[]) {
  const lots = new Map<string, Lot[]>();
  const overTime = new Map<string, Cents>();
  // Sold more than was ever bought: an earlier statement is missing.
  const oversold = new Set<string>();
  for (const t of [...trades].sort((a, b) => a.tradedAt.localeCompare(b.tradedAt) || a.id - b.id)) {
    const list = lots.get(t.ticker) ?? [];
    lots.set(t.ticker, list);
    if (t.side === "buy") list.push({ shares: new Decimal(t.shares), cost: new Decimal(t.amountCents) });
    else if (sell(list, new Decimal(t.shares)).gt(0)) oversold.add(t.ticker);
    const invested = [...lots.values()].flat().reduce((sum, l) => sum.plus(l.cost), new Decimal(0));
    overTime.set(singaporeDate(t.tradedAt), cents(invested));
  }
  return { lots, overTime, oversold: [...oversold].sort() };
}

/**
 * The statement does not say which trade a rebate belongs to. The ticker is filled in when it was the only one
 * traded that day; otherwise a guess is offered. Worked out on reading, so it follows the trades.
 */
function withTickers(db: Database, rebates: RebateRow[]): RebateRow[] {
  const traded = tradedTickers(db);
  return rebates.map((r) => {
    if (r.ticker) return { ...r, suggestedTicker: null };
    const sameDay = traded.filter((t) => t.usDate === r.date);
    if (sameDay.length === 1 && !r.edited) return { ...r, ticker: sameDay[0]!.ticker, suggestedTicker: null };
    const guess = sameDay[0] ?? traded.filter((t) => t.usDate < r.date).at(-1);
    return { ...r, suggestedTicker: guess?.ticker ?? null };
  });
}

export function investments(db: Database): InvestmentsData {
  const trades = listInvestments(db, "trades");
  const deposits = listInvestments(db, "deposits");
  const rebates = withTickers(db, listInvestments(db, "rebates"));
  const fx = listInvestments(db, "fx");
  const dividends = listInvestments(db, "dividends");

  const only = <T extends { currency: string }>(list: T[], currency: string) =>
    list.filter((r) => r.currency === currency);
  const usdTrades = only(trades, "USD");
  const sgdTrades = only(trades, "SGD");
  const usdRebates = only(rebates, "USD");
  const usdDividends = only(dividends, "USD");
  const sgdDeposits = only(deposits, "SGD");

  const deposited = total(sgdDeposits, (d) => d.amountCents);
  const converted = total(fx, (f) => f.sgdOutCents);
  const rebatesUsd = total(usdRebates, (r) => r.amountCents);
  const feesUsd = total(usdTrades, (t) => t.totalFeesCents);

  const { lots, overTime, oversold } = holdings(usdTrades);
  const rows = [...new Set([...usdTrades.map((t) => t.ticker), ...usdDividends.map((d) => d.ticker)])].map((ticker) => {
    const held = lots.get(ticker) ?? [];
    const shares = held.reduce((sum, l) => sum.plus(l.shares), new Decimal(0));
    const invested = held.reduce((sum, l) => sum.plus(l.cost), new Decimal(0));
    const mine = usdTrades.filter((t) => t.ticker === ticker);
    return {
      ticker,
      shares: shares.toString(),
      avgPrice: shares.gt(0) ? invested.div(shares).div(100).toFixed(2, Decimal.ROUND_HALF_UP) : "0.00",
      investedCents: cents(invested),
      feesCents: total(mine, (t) => t.totalFeesCents),
      dividendsCents: total(usdDividends.filter((d) => d.ticker === ticker), (d) => d.netCents),
      buys: mine.filter((t) => t.side === "buy").length,
    };
  });
  const invested = total(rows, (r) => r.investedCents);
  const tickers: TickerSummary[] = rows.map((r) => ({ ...r, percent: percent(r.investedCents, invested) }))
    .sort((a, b) => b.investedCents - a.investedCents || a.ticker.localeCompare(b.ticker));

  const perMonth = <T>(list: T[], date: (x: T) => string, value: (x: T) => number) => {
    const map = new Map<string, number>();
    for (const x of list) map.set(monthOf(date(x)), (map.get(monthOf(date(x))) ?? 0) + value(x));
    return map;
  };
  const feeMonths = perMonth(usdTrades, (t) => singaporeDate(t.tradedAt), (t) => t.totalFeesCents);
  const rebateMonths = perMonth(usdRebates, (r) => r.date, (r) => r.amountCents);

  return {
    oversoldTickers: oversold,
    summary: {
      depositedSgdCents: deposited,
      convertedSgdCents: converted,
      convertedUsdCents: total(fx, (f) => f.usdInCents),
      sgdCashLeftCents: deposited - converted
        + total(only(rebates, "SGD"), (r) => r.amountCents)
        + total(only(dividends, "SGD"), (d) => d.netCents)
        - total(sgdTrades, (t) => (t.side === "buy" ? t.totalCostCents : -t.totalCostCents)),
      rebatesUsdCents: rebatesUsd,
      feesUsdCents: feesUsd,
      netFeesUsdCents: feesUsd - rebatesUsd,
      dividendsUsdCents: total(usdDividends, (d) => d.netCents),
    },
    tickers, trades, deposits, rebates, fx, dividends,
    charts: {
      investedOverTime: [...overTime].map(([date, cents]) => ({ date, cents })),
      depositsPerMonth: [...perMonth(sgdDeposits, (d) => d.date, (d) => d.amountCents)]
        .map(([month, sgdCents]) => ({ month, sgdCents })).sort((a, b) => a.month.localeCompare(b.month)),
      feesVsRebates: [...new Set([...feeMonths.keys(), ...rebateMonths.keys()])].sort()
        .map((month) => ({ month, feesCents: feeMonths.get(month) ?? 0, rebatesCents: rebateMonths.get(month) ?? 0 })),
      fxRates: fx.map((f) => ({ date: singaporeDate(f.tradedAt), rate: new Decimal(f.rate).toNumber(), sgdOutCents: f.sgdOutCents })),
    },
  };
}

const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});

/** Fills in what follows from the typed values. */
function derived(table: InvestmentTable, fields: Record<string, unknown>): Record<string, unknown> {
  const out = { ...fields };
  if ((table === "trades" || table === "fx") && typeof out.tradedAt === "string") {
    out.usDate = eastern.format(new Date(out.tradedAt));
  }
  if (table === "fx") {
    const { sgdOutCents, usdInCents } = out as { sgdOutCents?: number; usdInCents?: number };
    if (usdInCents !== undefined) out.usdQuantity = new Decimal(usdInCents).div(100).toString();
    if (out.rate === undefined && sgdOutCents && usdInCents) {
      out.rate = new Decimal(sgdOutCents).div(usdInCents).toDecimalPlaces(6).toString();
    }
  }
  return out;
}

export function investmentRow<K extends InvestmentTable>(db: Database, table: K, id: number): InvestmentRows[K] {
  const [row] = listInvestments(db, table, id);
  if (!row) throw new RepoError("Not found.", "not_found");
  if (table === "rebates") return withTickers(db, [row as RebateRow])[0] as InvestmentRows[K];
  return row;
}

export function addInvestment(db: Database, table: InvestmentTable, fields: Record<string, unknown>) {
  const values = derived(table, fields);
  if (table !== "fx") values.currency ??= table === "deposits" ? "SGD" : "USD";
  if (table === "trades" && values.amountCents === undefined) {
    values.amountCents = cents(new Decimal(values.shares as string).times(values.price as string).times(100));
  }
  if (table === "fx" && values.rate === undefined) throw new RepoError("Give the rate or both amounts.");
  if (table === "dividends" && values.netCents === undefined) {
    values.netCents = (values.grossCents as number) - (values.taxCents as number);
  }
  const id = db.transaction(() => {
    const id = insertInvestment(db, table, values);
    if (table === "deposits") matchDeposits(db);
    return id;
  })();
  return investmentRow(db, table, id);
}

export function editInvestment(db: Database, table: InvestmentTable, id: number, patch: Record<string, unknown>) {
  db.transaction(() => {
    investmentRow(db, table, id);
    updateInvestment(db, table, id, derived(table, patch));
    if (table === "deposits") {
      // A match made for the old amount or date no longer says anything.
      if (patch.amountCents !== undefined || patch.date !== undefined) {
        db.prepare("DELETE FROM deposit_matches WHERE deposit_id = ?").run(id);
      }
      matchDeposits(db);
    }
  })();
  return investmentRow(db, table, id);
}

export function removeInvestment(db: Database, table: InvestmentTable, id: number): void {
  db.transaction(() => {
    deleteInvestment(db, table, id);
    if (table === "deposits") matchDeposits(db);
  })();
}

/** The user's own choice; null means "leave this one unmatched". */
export function matchByHand(db: Database, depositId: number, txId: number | null): DepositRow {
  db.transaction(() => {
    const deposit = investmentRow(db, "deposits", depositId);
    if (txId !== null) {
      const tx = getTransaction(db, txId);
      if (tx.direction !== (deposit.amountCents > 0 ? "out" : "in")) {
        throw new RepoError(deposit.amountCents > 0 ? "A deposit matches money out." : "A withdrawal matches money in.");
      }
      db.prepare("DELETE FROM deposit_matches WHERE tx_id = ? AND manual = 0").run(txId);
      const taken = db.prepare("SELECT 1 FROM deposit_matches WHERE tx_id = ? AND deposit_id <> ?").get(txId, depositId);
      if (taken) throw new RepoError("That transfer is already matched to another deposit.", "conflict");
    }
    setDepositMatch(db, depositId, txId, true);
    matchDeposits(db);
  })();
  return investmentRow(db, "deposits", depositId);
}
