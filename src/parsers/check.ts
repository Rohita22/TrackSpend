import Decimal from "decimal.js";
import { formatCents, type Cents } from "../shared/money";
import type { CheckResult, ParsedBankAccount, ParsedBankRow, ParsedCashReport, ParsedStatement, ParsedTigerStatement } from "../shared/types";

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
const signed = (r: ParsedBankRow) => (r.direction === "in" ? r.amountCents : -r.amountCents);

/** Works only from the statement itself, so it can run again after the user edits rows. */
export function checkStatement(s: ParsedStatement): CheckResult[] {
  return s.type === "tiger" ? checkTiger(s) : s.accounts.flatMap(checkAccount);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2 Feb 2025", as messages show dates. Text that is not a date is left as it is. */
export function readableDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const name = MONTHS[(month ?? 0) - 1];
  return name ? `${day} ${name} ${year}` : date;
}

/* --------------------------------------------------------------------- banks */

function rowName(r: ParsedBankRow): string {
  const text = r.rawText.split("\n").filter(Boolean).slice(0, 3).join(" ") || r.bankType || "no description";
  return `Row ${r.seq} on ${readableDate(r.date)} (${text.length > 60 ? `${text.slice(0, 57)}...` : text})`;
}

interface Culprit { row: ParsedBankRow; expected: string; actual: string; message: string }

/** The first row that does not fit. Later rows start from the printed balance, so one mistake does not cascade. */
function firstBadRow(a: ParsedBankAccount): Culprit | null {
  let before = a.openingCents;
  for (const [i, r] of a.rows.entries()) {
    if (!Number.isSafeInteger(r.amountCents) || r.amountCents <= 0) {
      return { row: r, expected: "more than 0.00", actual: String(formatCents(r.amountCents)), message: `${rowName(r)} needs an amount above zero.` };
    }
    const reached = before + signed(r);
    if (reached !== r.balanceCents) {
      // When the next row (or the closing balance) follows from the worked-out balance, the balance is what is wrong.
      const next = a.rows[i + 1];
      const balanceIsWrong = next ? reached + signed(next) === next.balanceCents : reached === a.closingCents;
      const move = r.balanceCents - before;
      if (balanceIsWrong || move === 0) {
        return {
          row: r, expected: formatCents(reached), actual: formatCents(r.balanceCents),
          message: `${rowName(r)} should leave a balance of ${formatCents(reached)}, but its balance is ${formatCents(r.balanceCents)}.`,
        };
      }
      const word = (n: number) => `${formatCents(Math.abs(n))} ${n < 0 ? "out" : "in"}`;
      return {
        row: r, expected: word(move), actual: word(signed(r)),
        message: `${rowName(r)} says ${word(signed(r))}, but the balance goes from ${formatCents(before)} to ${formatCents(r.balanceCents)}, which is ${word(move)}. The row is wrong, or a row before it is missing.`,
      };
    }
    before = r.balanceCents;
  }
  return null;
}

function checkAccount(a: ParsedBankAccount, index: number): CheckResult[] {
  const out = sum(a.rows.filter((r) => r.direction === "out").map((r) => r.amountCents));
  const into = sum(a.rows.filter((r) => r.direction === "in").map((r) => r.amountCents));
  const bad = firstBadRow(a);
  const hint = bad ? ` Look at row ${bad.row.seq} first.` : "";
  const compare = (id: string, label: string, expected: Cents, actual: Cents, good: string, wrong: string): CheckResult => ({
    id: `${id}-${index}`, label, ok: expected === actual, expected: formatCents(expected), actual: formatCents(actual),
    accountIndex: index, rowSeq: null, message: expected === actual ? good : wrong + hint,
  });

  const last = a.rows.at(-1)?.balanceCents ?? a.openingCents;
  const results = [
    compare("balance", "Opening - withdrawals + deposits = closing", a.closingCents, a.openingCents - out + into,
      "The opening balance, withdrawals and deposits add up to the closing balance.",
      `The rows lead to ${formatCents(a.openingCents - out + into)}, but the closing balance is ${formatCents(a.closingCents)}.`),
    {
      id: `rows-${index}`, label: "Running balance of every row", ok: !bad,
      expected: bad?.expected ?? formatCents(a.closingCents), actual: bad?.actual ?? formatCents(last),
      accountIndex: index, rowSeq: bad?.row.seq ?? null,
      message: bad?.message ?? `All ${a.rows.length} running balances agree.`,
    },
    compare("closing", "Last row's balance = closing", a.closingCents, last,
      "The last balance is the closing balance.",
      `The last balance is ${formatCents(last)}, but the closing balance is ${formatCents(a.closingCents)}. A row may be missing at the end.`),
  ];
  if (a.printedWithdrawalsCents !== null) {
    results.push(compare("withdrawals", "Total withdrawals", a.printedWithdrawalsCents, out, "Withdrawals match the printed total.",
      `Withdrawals add up to ${formatCents(out)}, but the statement prints ${formatCents(a.printedWithdrawalsCents)}.`));
  }
  if (a.printedDepositsCents !== null) {
    results.push(compare("deposits", "Total deposits", a.printedDepositsCents, into, "Deposits match the printed total.",
      `Deposits add up to ${formatCents(into)}, but the statement prints ${formatCents(a.printedDepositsCents)}.`));
  }
  return results;
}

/* --------------------------------------------------------------------- Tiger */

/** Each kind of Cash Report line, and what the detailed tables say it should be. */
const LINES: { id: string; label: string; match: RegExp; from: (s: ParsedTigerStatement, currency: string) => Cents }[] = [
  { id: "moves", label: "Deposits and withdrawals", match: /^(deposits?|withdrawals?|deposits? (&|and) withdrawals?)$/i,
    from: (s, c) => sum(s.cashMoves.filter((m) => m.currency === c).map((m) => (m.kind === "deposit" ? m.amountCents : -m.amountCents))) },
  { id: "fx", label: "Currency conversions", match: /^(fx|forex) trades?$/i,
    from: (s, c) => (c === "SGD" ? -sum(s.fx.map((f) => f.sgdOutCents)) : c === "USD" ? sum(s.fx.map((f) => f.usdInCents)) : 0) },
  { id: "rebates", label: "Rebates", match: /^allowances?$/i,
    from: (s, c) => sum(s.rebates.filter((r) => r.currency === c).map((r) => r.amountCents)) },
  { id: "dividends", label: "Dividends", match: /^(cash )?dividends?$/i,
    from: (s, c) => sum(s.dividends.filter((d) => d.currency === c).map((d) => d.grossCents)) },
  { id: "tax", label: "Withholding tax", match: /withholding tax/i,
    from: (s, c) => -sum(s.dividends.filter((d) => d.currency === c).map((d) => d.taxCents)) },
  { id: "trades", label: "Trade amounts", match: /^net trades?\b/i,
    from: (s, c) => sum(s.trades.filter((t) => t.currency === c).map((t) => (t.side === "buy" ? -t.amountCents : t.amountCents))) },
  { id: "commission", label: "Commissions", match: /^commissions?$/i, from: (s, c) => fee(s, c, "commissionCents") },
  { id: "platform", label: "Platform fees", match: /^platform fees?$/i, from: (s, c) => fee(s, c, "platformFeeCents") },
  { id: "settlement", label: "Settlement fees", match: /^settlement fees?$/i, from: (s, c) => fee(s, c, "settlementFeeCents") },
  { id: "gst", label: "GST", match: /^gst$/i, from: (s, c) => fee(s, c, "gstCents") },
];
/** Regulatory and similar trade fees; "Other Fees" itself is for IPO, withdrawal and custody fees. */
const TRADE_FEE = /fees?$/i;
const OTHER_FEES = /^other fees?$/i;

function fee(s: ParsedTigerStatement, currency: string, key: "commissionCents" | "platformFeeCents" | "settlementFeeCents" | "otherFeeCents" | "gstCents"): Cents {
  return 0 - sum(s.trades.filter((t) => t.currency === currency).map((t) => t[key]));
}

function checkTiger(s: ParsedTigerStatement): CheckResult[] {
  const results = s.cash.flatMap((c) => checkCash(s, c));

  // Anything in a currency that has no Cash Report could not be reconciled at all.
  const reported = new Set(s.cash.map((c) => c.currency));
  const used = new Set([...s.trades, ...s.cashMoves, ...s.rebates, ...s.dividends].map((x) => x.currency));
  if (s.fx.length) used.add("SGD").add("USD");
  for (const c of [...used].filter((x) => !reported.has(x))) {
    results.push(make(`cash-${c}`, `Cash Report for ${c}`, false, "a Cash Report", "none", `There are ${c} rows, but the statement has no ${c} Cash Report to check them against.`));
  }

  const trade = s.trades.find((t) => !fits(t.shares, t.price, t.amountCents));
  if (s.trades.length) {
    const should = trade ? product(trade.shares, trade.price) : "";
    results.push(make("trade-rows", "Shares x price = amount, every trade", !trade,
      trade ? should : "all match", trade ? formatCents(trade.amountCents) : "all match",
      trade ? `Trade ${trade.seq} on ${readableDate(trade.usDate)} (${trade.ticker}): ${trade.shares} x ${trade.price} is ${should}, but its amount is ${formatCents(trade.amountCents)}.`
        : `All ${s.trades.length} trades match.`, trade?.seq ?? null));
  }
  const fx = s.fx.find((f) => Math.sign(f.sgdOutCents) !== Math.sign(f.usdInCents) || !fits(new Decimal(f.usdInCents).div(100).abs().toFixed(), f.rate, Math.abs(f.sgdOutCents)));
  if (s.fx.length) {
    const should = fx ? product(new Decimal(fx.usdInCents).div(100).toFixed(), fx.rate) : "";
    results.push(make("fx-rows", "USD x rate = SGD, every conversion", !fx,
      fx ? should : "all match", fx ? formatCents(fx.sgdOutCents) : "all match",
      fx ? `Conversion ${fx.seq} on ${readableDate(fx.usDate)}: ${formatCents(fx.usdInCents)} USD x ${fx.rate} is ${should} SGD, but the row says ${formatCents(fx.sgdOutCents)}.`
        : `All ${s.fx.length} conversions match.`, fx?.seq ?? null));
  }
  return [...results, ...checkHoldings(s)];
}

function make(id: string, label: string, ok: boolean, expected: string, actual: string, message: string, rowSeq: number | null = null): CheckResult {
  return { id, label, ok, expected, actual, accountIndex: null, rowSeq, message };
}

const product = (a: string, b: string) => formatCents(new Decimal(a).times(b).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());

/** Prices are printed to 5 decimals, so allow for that rounding plus one cent. */
function fits(quantity: string, price: string, cents: Cents): boolean {
  const q = new Decimal(quantity).abs();
  const room = new Decimal("0.01").plus(q.times("0.000005"));
  return q.times(price).minus(new Decimal(cents).div(100)).abs().lte(room);
}

function checkCash(s: ParsedTigerStatement, cash: ParsedCashReport): CheckResult[] {
  const c = cash.currency;
  const results: CheckResult[] = [];
  const compare = (id: string, label: string, expected: Cents, actual: Cents, wrong: string) => {
    results.push(make(`${id}-${c}`, `${label} (${c})`, expected === actual, formatCents(expected), formatCents(actual),
      expected === actual ? `${label} in ${c} agree with the Cash Report.` : wrong));
  };
  const lines = cash.lines.filter((l) => !/settled cash|^(starting|ending) cash/i.test(l.label));

  let rows = 0;
  for (const kind of LINES) {
    const printed = lines.filter((l) => kind.match.test(l.label));
    const actual = kind.from(s, c);
    rows += actual;
    if (!printed.length && actual === 0) continue;
    const expected = sum(printed.map((l) => l.cents));
    compare(kind.id, kind.label, expected, actual,
      `${kind.label} add up to ${formatCents(actual)} ${c} in the tables, but the Cash Report says ${formatCents(expected)}.`);
  }

  const rest = lines.filter((l) => !LINES.some((k) => k.match.test(l.label)));
  const other = fee(s, c, "otherFeeCents");
  const tradeFees = rest.filter((l) => TRADE_FEE.test(l.label) && !OTHER_FEES.test(l.label));
  if (other !== 0) {
    const expected = sum(tradeFees.map((l) => l.cents));
    compare("other-fees", "Other trade fees", expected, other,
      `Other trade fees add up to ${formatCents(other)} ${c}, but the Cash Report says ${formatCents(expected)}.`);
  }
  // Lines with no table of their own, such as interest, are taken from the Cash Report as they are.
  const asPrinted = other !== 0 ? rest.filter((l) => !tradeFees.includes(l)) : rest;
  const extra = asPrinted.filter((l) => l.cents !== 0);
  const total = cash.startingCents + rows + other + sum(extra.map((l) => l.cents));
  const ok = total === cash.endingCents;
  const note = extra.length ? ` This includes ${extra.map((l) => `${l.label} ${formatCents(l.cents)}`).join(", ")} straight from the Cash Report.` : "";
  results.unshift(make(`reconcile-${c}`, `Starting cash plus everything that moved = ending cash (${c})`, ok, formatCents(cash.endingCents), formatCents(total),
    (ok ? `All ${c} rows add up to the ending cash.` : `The ${c} rows lead to ${formatCents(total)}, but the ending cash is ${formatCents(cash.endingCents)}.`) + note));
  return results;
}

/**
 * Holdings = shares held before the period + bought - sold. The parsed statement does not say what
 * was held before, so Holdings above the period's trades is accepted and explained. Holdings below
 * them can never be right.
 */
function checkHoldings(s: ParsedTigerStatement): CheckResult[] {
  const tickers = [...new Set([...s.trades.map((t) => t.ticker), ...s.holdings.map((h) => h.ticker)])];
  return tickers.map((ticker) => {
    const trades = s.trades.filter((t) => t.ticker === ticker);
    const traded = trades.reduce((n, t) => (t.side === "buy" ? n.plus(t.shares) : n.minus(t.shares)), new Decimal(0));
    const held = Decimal.sum(0, ...s.holdings.filter((h) => h.ticker === ticker).map((h) => h.shares));
    const before = held.minus(traded);
    const ok = before.gte(0);
    const message = !ok
      ? `The ${ticker} trades add up to ${traded.toFixed()} shares, but Holdings shows only ${held.toFixed()}.`
      : before.isZero()
        ? `The ${ticker} trades match Holdings.`
        : `Holdings shows ${held.toFixed()} ${ticker}. This month's trades come to ${traded.toFixed()}, so ${before.toFixed()} must have been held before.`;
    return make(`shares-${ticker}`, `Shares of ${ticker}`, ok, held.toFixed(), (ok ? before.plus(traded) : traded).toFixed(), message);
  });
}
