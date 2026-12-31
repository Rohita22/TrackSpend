import type { Cents } from "../shared/money";
import type { ParsedBankRow, ParseWarning } from "../shared/types";
import { parseAmount, parseDecimal } from "./layout";

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/** A line that is only a currency and an amount: "MYR 25.00", "25.00 MYR", "FOR: 11.00 SGD". */
export function moneyLine(line: string): { currency: string; amount: string } | null {
  const m = /^(?:FOR\s*:?\s*)?(?:([A-Z]{3})\s*([\d,]+\.\d{1,3})|([\d,]+\.\d{1,3})\s*([A-Z]{3}))$/.exec(line.trim());
  if (!m) return null;
  const currency = (m[1] ?? m[4])!;
  const amount = parseDecimal((m[2] ?? m[3])!);
  return amount !== null && CURRENCIES.has(currency) ? { currency, amount } : null;
}

const isFee = (r: ParsedBankRow) => /CONVERSION FEE/i.test(r.bankType);

/** Fills in the original currency, and links a conversion fee to its purchase when there is no doubt. */
export function finishRows(rows: ParsedBankRow[], currency: string): void {
  const named = rows.map((r) => r.rawText.split("\n").slice(1).map(moneyLine).find(Boolean) ?? null);
  rows.forEach((r, i) => {
    const m = named[i];
    if (m && !isFee(r) && m.currency !== currency) {
      r.originalCurrency = m.currency;
      r.originalAmount = m.amount;
    }
  });
  rows.forEach((fee, i) => {
    const m = named[i];
    if (!m || !isFee(fee)) return;
    const matches = [rows[i - 1], rows[i + 1]].filter((p) => {
      if (!p || p.direction !== "out" || isFee(p) || p.date !== fee.date) return false;
      if (m.currency === currency) return p.amountCents === parseAmount(m.amount);
      return p.originalCurrency === m.currency && p.originalAmount === m.amount;
    });
    if (matches.length === 1) fee.feeForSeq = matches[0]!.seq;
  });
}

/**
 * Turns the amounts of a dated row into direction, amount and balance. A negative amount is a
 * reversal, so it counts the other way. Returns null when there is no amount at all.
 */
export function readMovement(
  found: { withdrawal: Cents | null; deposit: Cents | null; balance: Cents | null },
  previousBalance: Cents | null,
  where: { page: number; text: string },
  warnings: ParseWarning[],
): { direction: "in" | "out"; amountCents: Cents; balanceCents: Cents } | null {
  const { withdrawal, deposit } = found;
  if (withdrawal === null && deposit === null) return null;
  if (withdrawal && deposit) {
    warnings.push({ ...where, message: "This row has both a withdrawal and a deposit. Only the withdrawal was used, so please check it." });
  }
  const useDeposit = !withdrawal && deposit !== null;
  const signed = useDeposit ? deposit : -(withdrawal ?? 0);
  let balance = found.balance;
  if (balance === null) {
    balance = (previousBalance ?? 0) + signed;
    warnings.push({ ...where, message: "No balance is printed on this row, so it was worked out from the row before." });
  }
  return { direction: signed > 0 || (signed === 0 && useDeposit) ? "in" : "out", amountCents: Math.abs(signed), balanceCents: balance };
}
