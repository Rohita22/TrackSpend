/** The shape of a corrected statement sent back from the preview. Account numbers are never taken from it. */
import Decimal from "decimal.js";
import { z } from "zod";
import { isDate } from "./dates";

const date = z.string().refine(isDate, "Use a date like 2026-11-30.");
const cents = z.number().int().min(-1e15).max(1e15);
const amount = z.number().int().positive("Give an amount above zero.").max(1e15);
const seq = z.number().int().min(0);
const text = z.string().max(5000);
const decimal = z.string().refine((s) => {
  try {
    return new Decimal(s).isFinite();
  } catch {
    return false;
  }
}, "That is not a number.");

const unique = <T extends { seq: number }>(row: z.ZodType<T>) =>
  z.array(row).max(5000).refine((rows) => new Set(rows.map((r) => r.seq)).size === rows.length,
    "Two rows have the same number.");

const bankRow = z.object({
  seq, page: z.number().int().min(0), date, valueDate: date.nullable(), purchaseDate: date.nullable(), bankType: text,
  knownType: z.boolean(), rawText: text, direction: z.enum(["in", "out"]), amountCents: amount, balanceCents: cents,
  originalCurrency: z.string().max(10).nullable(), originalAmount: decimal.nullable(), feeForSeq: seq.nullable(),
});

const bankAccount = z.object({
  periodStart: date, periodEnd: date, openingCents: cents, closingCents: cents,
  printedWithdrawalsCents: cents.nullable(), printedDepositsCents: cents.nullable(), rows: unique(bankRow),
});

const bank = z.object({ type: z.enum(["ocbc", "dbs"]), accounts: z.array(bankAccount).min(1).max(20) });

const fees = {
  commissionCents: cents, platformFeeCents: cents, settlementFeeCents: cents, otherFeeCents: cents, gstCents: cents,
};
const currency = z.string().min(1).max(10);
const ticker = z.string().min(1).max(20);

const broker = z.object({
  type: z.literal("tiger"),
  periodStart: date,
  periodEnd: date,
  cash: z.array(z.object({
    currency, startingCents: cents, endingCents: cents, lines: z.array(z.object({ label: text, cents })).max(200),
  })).max(20),
  trades: unique(z.object({
    seq, tradedAt: z.iso.datetime(), usDate: date, settleDate: date.nullable(), ticker, name: text,
    side: z.enum(["buy", "sell"]), shares: decimal, price: decimal, currency, amountCents: cents.min(0), ...fees,
  })),
  fx: unique(z.object({
    seq, tradedAt: z.iso.datetime(), usDate: date, sgdOutCents: cents, usdInCents: cents, usdQuantity: decimal,
    rate: decimal,
  })),
  cashMoves: unique(z.object({
    seq, date, kind: z.enum(["deposit", "withdrawal"]), currency, amountCents: cents.refine((n) => n !== 0, "Give an amount."),
  })),
  rebates: unique(z.object({ seq, date, type: text, currency, amountCents: cents })),
  dividends: unique(z.object({ seq, date, ticker, currency, grossCents: cents, taxCents: cents, netCents: cents })),
  holdings: z.array(z.object({ ticker, name: text, shares: decimal, currency })).max(1000),
});

export const correctedStatement = z.discriminatedUnion("type", [
  bank.extend({ type: z.literal("ocbc") }), bank.extend({ type: z.literal("dbs") }), broker,
]);
export type CorrectedStatement = z.output<typeof correctedStatement>;
