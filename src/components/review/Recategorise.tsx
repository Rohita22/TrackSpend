"use client";

import { useState } from "react";
import { Button, CategoryIcon, Dropdown } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { usePastCount } from "@/lib/client/queries";
import type { Category, Transaction } from "@/shared/types";

/** A category dropdown that asks in place how far the change should reach. */
export function Recategorise({ tx, categories, label }: { tx: Transaction; categories: Category[]; label: string }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [error, setError] = useState("");
  const kind = tx.direction === "in" ? "income" : "spending";
  const options = categories.filter((c) => c.kind === kind && (!c.archived || c.id === tx.categoryId))
    .map((c) => ({ value: c.id, label: c.name, icon: <CategoryIcon category={c} size={24} /> }));
  const name = categories.find((c) => c.id === chosen)?.name;

  const treatment = categories.find((c) => c.id === chosen)?.systemKey === "investment" ? "investment" as const : "normal" as const;
  const others = usePastCount(tx.id, chosen === null || tx.merchantId === null || tx.merchantKind === "person"
    ? null : { categoryId: chosen, treatment });

  const choose = (id: number) => {
    setError("");
    setChosen(id === tx.categoryId ? null : id);
  };

  const apply = async (scope: "once" | "always", updatePast = false) => {
    try {
      await api.editTransaction(tx.id, {
        categoryId: chosen, treatment, scope, updatePast,
      });
      setChosen(null);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <>
      <Dropdown label={label} options={options} value={chosen ?? tx.categoryId} onChange={choose} className="w-52! max-md:ml-10 max-md:w-[calc(100%-2.5rem)]!" />
      {chosen !== null && (
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <span className="text-small">Use {name} for</span>
          <Button onClick={() => void apply("once")}>Just this one</Button>
          {tx.merchantKind !== "person" && <Button onClick={() => void apply("always")}>Always from now on</Button>}
          {others > 0 && <Button onClick={() => void apply("always", true)}>Always, and fix {plural(others, "other")}</Button>}
        </div>
      )}
      {error && <p role="alert" className="w-full text-right text-warn">{error}</p>}
    </>
  );
}
