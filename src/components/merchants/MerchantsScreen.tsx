"use client";
import { useState } from "react";
import { PageHeader, useAppActions } from "@/components/shell";
import { Button, CategoryIcon, EmptyState, ErrorState, SearchField, Switch, toast } from "@/components/ui";
import { Loading, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { useCategories, useMerchants } from "@/lib/client/queries";
import type { Category, MerchantRow } from "@/shared/types";
import { MerchantPanel, merchantLabel } from "./MerchantPanel";

const ruleName = (rule: MerchantRow["rules"][number], categories: Category[]) =>
  rule.treatment === "pass_through" ? "Pass-through" : rule.treatment === "own_transfer" ? "Own transfer"
    : rule.treatment === "payback" ? "Payback" : categories.find((c) => c.id === rule.categoryId)?.name ?? null;

export function MerchantsScreen() {
  const merchants = useMerchants();
  const categories = useCategories();
  const { openUpload } = useAppActions();
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const save = useSave();
  const error = merchants.error ?? categories.error;
  const all = merchants.data;
  const find = q.trim().toLowerCase();
  const rows = (all ?? [])
    .filter((m) => [m.name, ...m.aliases].some((n) => n.toLowerCase().includes(find)))
    .sort((a, b) => b.txCount - a.txCount || a.name.localeCompare(b.name));
  const open = all?.find((m) => m.id === openId);

  return (
    <>
      <PageHeader title="Merchants" />
      {error ? <ErrorState message={error} onRetry={() => { merchants.refresh(); categories.refresh(); }} />
        : !all || !categories.data ? <Loading rows={10} />
          : !all.length ? (
            <EmptyState title="Your merchants will be here" action={<Button variant="primary" onClick={() => openUpload()}>Upload</Button>}>
              Every shop and person you pay is listed here, with how it is filed.
            </EmptyState>
          ) : (
            <>
              <SearchField label="Search merchants" value={q} onChange={setQ} className="mb-3 max-w-105" />
              <Problem text={save.error} className="mb-2" />
              {!rows.length ? (
                <EmptyState compact title="Nothing matches. Try another word." action={<Button onClick={() => setQ("")}>Clear filters</Button>} />
              ) : (
                <ul>
                  {rows.map((m) => {
                    const names = [...new Set(m.rules.map((r) => ruleName(r, categories.data!)).filter(Boolean))];
                    const category = categories.data!.find((c) => c.id === m.rules.find((r) => r.categoryId !== null)?.categoryId) ?? null;
                    return (
                      <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 border-t border-hairline first:border-t-0">
                        <button type="button" onClick={() => setOpenId(m.id)}
                          className="flex min-w-48 flex-1 items-center gap-3 rounded-sm py-1.75 text-left hover:bg-hover">
                          <CategoryIcon category={category} />
                          <span className="min-w-0 leading-tight">
                            <span className="block wrap-anywhere">{merchantLabel(m, all)}</span>
                            <span className="block text-small text-muted">
                              {names.join(" or ") || "Not filed yet"}, {plural(m.txCount, "time")}
                            </span>
                          </span>
                        </button>
                        {m.kind === "person" ? <span className="text-muted">Always asked</span>
                          : m.kind === "system" ? <span className="text-muted">Automatic</span>
                            : <Switch checked={m.alwaysAsk} label={<>Always ask me<span className="sr-only"> about {merchantLabel(m, all)}</span></>}
                              onChange={(alwaysAsk) => void save.run(async () => {
                                await api.editMerchant(m.id, { alwaysAsk });
                                toast(alwaysAsk ? `You will be asked about ${m.name}.` : `${m.name} can file itself again.`);
                              })} />}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
      {open && categories.data && (
        <MerchantPanel key={open.id} merchant={open} merchants={all!} categories={categories.data}
          onClose={() => setOpenId(null)} onMerged={setOpenId} />
      )}
    </>
  );
}
