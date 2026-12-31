"use client";

import { useState } from "react";
import { Button, categoryColor, CategoryIcon, } from "@/components/ui";
import { amount } from "@/lib/client/format";
import type { Category, DashboardData } from "@/shared/types";

const TOP = 6;

/** Spending by category, largest first, with Investment on its own below. */
export function Categories({ data, categories, onOpen, onInvested }: {
  data: DashboardData;
  categories: Map<number, Category>;
  onOpen: (categoryId: number | null) => void;
  onInvested: () => void;
}) {
  const [all, setAll] = useState(false);
  const known = data.byCategory.filter((c) => c.categoryId !== null);
  const unreviewed = data.byCategory.filter((c) => c.categoryId === null);
  const max = Math.max(1, ...data.byCategory.map((c) => c.cents));
  const investment = [...categories.values()].find((c) => c.systemKey === "investment") ?? null;

  const row = (id: number | null, cents: number) => {
    const category = id === null ? null : categories.get(id) ?? null;
    return (
      <button key={id ?? "none"} type="button" onClick={() => onOpen(id)}
        className="grid w-full grid-cols-[auto_minmax(0,1.8fr)_minmax(0,1fr)_5rem] items-center gap-3.5 rounded-md py-1.75 text-left hover:bg-hover max-md:grid-cols-[auto_minmax(0,1fr)_3rem_4.5rem] max-md:gap-2.5">
        <CategoryIcon category={category} />
        <span className="leading-tight wrap-break-word">{category?.name ?? "Not reviewed yet"}</span>
        <span aria-hidden className="h-1">
          <i className="grow-right block h-1 rounded-full" style={{ width: `${Math.max(2, (100 * cents) / max)}%`, background: category ? categoryColor(category.color) : "var(--ghost)" }} />
        </span>
        <span className="text-right font-medium">{amount(cents)}</span>
      </button>
    );
  };

  return (
    <div>
      {!data.byCategory.length && <p className="py-2 text-muted">Nothing spent in this period.</p>}
      {(all ? known : known.slice(0, TOP)).map((c) => row(c.categoryId, c.cents))}
      {unreviewed.map((c) => row(c.categoryId, c.cents))}
      {known.length > TOP && (
        <Button variant="link" aria-expanded={all} className="py-1.5" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${known.length}`}
        </Button>
      )}
      <div className="mt-3 border-t border-hairline pt-3">
        <button type="button" onClick={onInvested}
          className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-md py-1.75 text-left hover:bg-hover">
          <CategoryIcon category={investment} treatment="investment" />
          <span>Investment</span>
          <span className="text-right font-medium">{amount(data.headline.investedCents)}</span>
        </button>
      </div>
    </div>
  );
}
