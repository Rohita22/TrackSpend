/** What the dashboard works out from the transactions behind a period. */
import { allocate } from "@/shared/money";
import type { Transaction } from "@/shared/types";
import type { DayData } from "../charts/Calendar";
import type { CategoryLook } from "@/components/ui";

/** How much of a row's counted amount goes to each category. */
export function categoryParts(tx: Transaction): { categoryId: number | null; cents: number }[] {
  if (!tx.splits.length) return [{ categoryId: tx.categoryId, cents: tx.countedCents }];
  const shares = allocate(tx.countedCents, tx.splits.map((s) => s.amountCents));
  return tx.splits.map((s, i) => ({ categoryId: s.categoryId, cents: shares[i]! }));
}

const largest = (totals: Map<number | null, number>) =>
  [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

/** For each value of `key`: what was spent and the category most of it went to. */
export function spendBy<K>(rows: Transaction[], categories: Map<number, CategoryLook>, key: (tx: Transaction) => K) {
  const groups = new Map<K, { cents: number; by: Map<number | null, number> }>();
  for (const tx of rows) {
    const group = groups.get(key(tx)) ?? { cents: 0, by: new Map() };
    for (const part of categoryParts(tx)) {
      group.cents += part.cents;
      group.by.set(part.categoryId, (group.by.get(part.categoryId) ?? 0) + part.cents);
    }
    groups.set(key(tx), group);
  }
  return new Map<K, DayData>([...groups].map(([k, g]) => {
    const id = largest(g.by);
    return [k, { cents: g.cents, top: id === null ? null : categories.get(id) ?? null }];
  }));
}
