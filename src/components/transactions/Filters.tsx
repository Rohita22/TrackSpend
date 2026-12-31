"use client";
import { useState } from "react";
import { AmountField, Combobox, Dropdown, Field, TREATMENT_NAMES } from "@/components/ui";
import { PAYMENT_TYPES } from "@/components/charts/theme";
import { useMerchants } from "@/lib/client/queries";
import { useLoad } from "@/lib/client/useLoad";
import { api } from "@/lib/client/api";
import type { TxFilter } from "@/shared/types";

/** How many of the filters behind "More filters" are on. */
export const hiddenFilters = (filter: Omit<TxFilter, "accountId" | "from" | "to">) =>
  (["personId", "tagId", "merchantId", "treatment", "direction", "paymentType", "status", "filedBy", "minCents",
    "maxCents", "counts", "importId"] as const).filter((key) => filter[key] !== undefined).length;

interface Props { filter: TxFilter; setFilter: (patch: Partial<TxFilter>, how?: "push" | "replace") => void }

/** A dropdown whose first choice takes the filter off again. */
function Choice<V extends string | number>({ id, label, all, value, options, onChange }: {
  id: string; label: string; all: string; value: V | undefined; options: { value: V; label: string }[];
  onChange: (value: V | undefined) => void;
}) {
  return (
    <Field label={label} htmlFor={id}>
      <Dropdown<string> id={id} label={label} className="w-full" value={value === undefined ? "" : String(value)}
        options={[{ value: "", label: all }, ...options.map((o) => ({ value: String(o.value), label: o.label }))]}
        onChange={(v) => onChange(options.find((o) => String(o.value) === v)?.value)} />
    </Field>
  );
}

/** A person or tag, found by typing its name. */
function NameFilter({ type, label, value, onChange }: {
  type: "people" | "tags"; label: string; value: number | undefined; onChange: (id: number | undefined) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // Back and links change the address under the field, so what was typed is dropped.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (value !== undefined) setTyped(null);
  }
  const found = useLoad(`names ${type} ${typed ?? ""}`, (s) => api.suggest(type, typed ?? "", s));
  // The name of an id that came with the address: found among the rows it filters.
  const chosen = useLoad(value === undefined ? null : `name ${type} ${value}`, async (s) => {
    const { rows } = await api.listTransactions(type === "people" ? { personId: value } : { tagId: value }, { limit: 1 }, s);
    return (type === "people" ? rows[0]?.personName : rows[0]?.tags.find((t) => t.id === value)?.name) ?? "";
  });
  const id = `filter-${type}`;
  return (
    <Field label={label} htmlFor={id}>
      <Combobox id={id} label={label} allowAdd={false} placeholder="Anyone"
        {...(type === "tags" ? { placeholder: "Any tag" } : {})}
        value={typed ?? (value === undefined ? "" : chosen.data ?? "")}
        suggestions={found.data?.map((f) => f.name) ?? []}
        onChange={(name) => {
          const match = found.data?.find((f) => f.name.toLowerCase() === name.toLowerCase());
          setTyped(match ? null : name);
          if (match) onChange(match.id);
          else if (!name) onChange(undefined);
        }} />
    </Field>
  );
}

export function FilterPanel({ filter, setFilter }: Props) {
  const merchants = useMerchants();
  return (
    <div id="more-filters" role="group" aria-label="More filters" className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-y border-hairline py-4 lg:grid-cols-4">
      <NameFilter type="people" label="Person" value={filter.personId} onChange={(personId) => setFilter({ personId })} />
      <NameFilter type="tags" label="Tag" value={filter.tagId} onChange={(tagId) => setFilter({ tagId })} />
      <Choice id="filter-merchant" label="Merchant" all="Any merchant" value={filter.merchantId}
        options={[...(merchants.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ value: m.id, label: m.name }))}
        onChange={(merchantId) => setFilter({ merchantId })} />
      <Choice id="filter-treatment" label="Treatment" all="Any treatment" value={filter.treatment}
        options={(["normal", "investment", "pass_through", "own_transfer", "payback"] as const).map((v) => ({ value: v, label: TREATMENT_NAMES[v] }))}
        onChange={(treatment) => setFilter({ treatment })} />
      <Choice id="filter-direction" label="Direction" all="In and out" value={filter.direction}
        options={[{ value: "out", label: "Money out" }, { value: "in", label: "Money in" }]}
        onChange={(direction) => setFilter({ direction })} />
      <Choice id="filter-payment" label="Payment type" all="Any payment type" value={filter.paymentType}
        options={PAYMENT_TYPES.map((v) => ({ value: v as string, label: v }))}
        onChange={(paymentType) => setFilter({ paymentType })} />
      <Choice id="filter-status" label="Reviewed" all="All" value={filter.status}
        options={[{ value: "filed", label: "Reviewed" }, { value: "unreviewed", label: "Not reviewed yet" }]}
        onChange={(status) => setFilter({ status })} />
      <Choice id="filter-filedby" label="Filed by" all="Anyone" value={filter.filedBy}
        options={[{ value: "user", label: "You" }, { value: "auto", label: "The app" }]}
        onChange={(filedBy) => setFilter({ filedBy })} />
      <AmountField label="Amount from" value={filter.minCents ?? null} placeholder="0.00"
        onChange={(cents) => setFilter({ minCents: cents ?? undefined }, "replace")} />
      <AmountField label="Amount to" value={filter.maxCents ?? null} placeholder="Any"
        onChange={(cents) => setFilter({ maxCents: cents ?? undefined }, "replace")} />
      <Choice id="filter-counts" label="Counts towards" all="Everything" value={filter.counts}
        options={[{ value: "spent", label: "Spent" }, { value: "in", label: "Money in" }, { value: "invested", label: "Invested" }]}
        onChange={(counts) => setFilter({ counts })} />
      {filter.importId !== undefined && (
        <Choice id="filter-upload" label="Upload" all="Any upload" value={filter.importId}
          options={[{ value: filter.importId, label: "One upload" }]} onChange={(importId) => setFilter({ importId })} />
      )}
    </div>
  );
}
