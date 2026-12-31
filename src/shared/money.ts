import Decimal from "decimal.js";

/** Integer cents. Always whole numbers; the currency is known from context. */
export type Cents = number;
/** A decimal number as text, e.g. "1.28373". Used for quantities, prices and rates. */
export type DecimalString = string;

/** "1,234.56" | "-1,234.5" | "(12.00)" -> cents. Throws when the text is not an exact amount of cents. */
export function toCents(text: string): Cents {
  const t = text.trim();
  const negative = /^\(.*\)$/.test(t) || t.startsWith("-") || t.startsWith("−");
  const digits = t.replace(/[(),\s−-]/g, "");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(digits)) throw new Error(`Not an amount: "${text}"`);
  const cents = new Decimal(digits).times(100);
  if (!cents.isInteger()) throw new Error(`More than 2 decimal places: "${text}"`);
  const n = cents.toNumber();
  if (!Number.isSafeInteger(n)) throw new Error(`Amount too large: "${text}"`);
  return negative && n !== 0 ? -n : n;
}

/** 123456 -> "1,234.56"; negative values get a leading "-". */
export function formatCents(cents: Cents): string {
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${cents < 0 ? "-" : ""}${whole}.${(abs % 100).toString().padStart(2, "0")}`;
}

/** Split `total` in proportion to `weights` so the parts add up to `total` exactly (largest remainder). */
export function allocate(total: Cents, weights: Cents[]): Cents[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) return weights.map(() => 0);
  const exact = weights.map((w) => new Decimal(total).times(w).div(sum));
  const parts = exact.map((e) => e.trunc().toNumber());
  let left = total - parts.reduce((a, b) => a + b, 0);
  const step = Math.sign(left);
  const order = exact
    .map((e, i) => ({ i, rest: e.minus(e.trunc()).abs() }))
    .sort((a, b) => b.rest.comparedTo(a.rest) || a.i - b.i);
  for (let k = 0; left !== 0; k = (k + 1) % order.length) {
    parts[order[k]!.i]! += step;
    left -= step;
  }
  return parts;
}
