"use client";

import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { categoryColor, Icon, SidePanel, } from "@/components/ui";
import { TransactionDetails, TransactionList } from "@/components/transactions";
import { money, monthName, percentText, plural, previousName } from "@/lib/client/format";
import { useDashboard, useTransactions } from "@/lib/client/queries";
import type { Category, DashboardData, TxFilter } from "@/shared/types";

export interface Drill {
  title: string;
  filter: TxFilter;
  /** For a category: its share, change and last months are shown above the rows. */
  categoryId?: number | null;
}

const noChange = () => () => {};

/** The transactions behind a number: beside the page from 1280px, over it below. */
export function DrillPanel({ drill, data, categories, onClose }: {
  drill: Drill;
  data: DashboardData;
  categories: Map<number, Category>;
  onClose: () => void;
}) {
  const slot = useSyncExternalStore(noChange, () => document.getElementById("dock"), () => null);
  const [txId, setTxId] = useState<number | null>(null);
  const totals = useTransactions(drill.filter, { limit: 1 }).data;
  const summary = totals && [
    plural(totals.total, "transaction"),
    drill.filter.counts ? money(totals.countedCents) : null,
  ].filter(Boolean).join(", ");
  if (!slot) return null;
  return createPortal(
    <>
      <SidePanel open dock onClose={onClose} title={drill.title} subtitle={summary ?? " "}>
        {drill.categoryId != null && drill.filter.counts === "spent" && (
          <CategoryAbout data={data} categoryId={drill.categoryId} color={categories.get(drill.categoryId)?.color} />
        )}
        <TransactionList filter={drill.filter} onOpen={(tx) => setTxId(tx.id)} />
      </SidePanel>
      {txId !== null && <TransactionDetails txId={txId} onClose={() => setTxId(null)} />}
    </>,
    slot,
  );
}

function CategoryAbout({ data, categoryId, color }: { data: DashboardData; categoryId: number; color?: string }) {
  const previous = data.headline.previous;
  const before = useDashboard({
    account: data.accountId, ...(previous ? { from: previous.from, to: previous.to } : { from: data.from, to: data.to }),
  }).data;
  const of = (list: { categoryId: number | null; cents: number }[] | undefined) =>
    list?.find((c) => c.categoryId === categoryId)?.cents ?? 0;
  const now = of(data.byCategory);
  const difference = previous && before ? now - of(before.byCategory) : null;
  const months = data.months.slice(-12).map((m) => ({ month: m.month, cents: of(m.byCategory) }));
  const max = Math.max(1, ...months.map((m) => m.cents));
  return (
    <div className="mb-4 border-b border-hairline pb-4">
      <p><b>{percentText(now, data.headline.spentCents)}</b> of spending</p>
      {previous && difference !== null && (
        <p className="flex items-center gap-1.5">
          {difference !== 0 && <Icon name={difference > 0 ? "up" : "down"} size={10} />}
          <b>{difference === 0 ? "Same" : money(Math.abs(difference))}</b> {difference === 0 ? "as" : "than"} {previousName(previous, data.from, data.to)}
        </p>
      )}
      {months.length > 1 && (
        <div className="mt-3 w-60" role="img" aria-label={`The last ${months.length} months`}>
          <div className="flex h-10 items-end gap-0.5">
            {months.map((m, i) => (
              <i key={m.month} className="flex-1 rounded-[2px]" style={{
                height: `${Math.max(m.cents ? 6 : 0, (100 * m.cents) / max)}%`,
                background: i === months.length - 1 && color ? categoryColor(color) : "var(--ghost)",
              }} />
            ))}
          </div>
          <p className="flex justify-between text-caption text-muted">
            <span>{monthName(months[0]!.month)}</span><span>{monthName(months.at(-1)!.month)}</span>
          </p>
        </div>
      )}
    </div>
  );
}
