"use client";
import { useEffect, useState } from "react";
import { PageHeader, useAppActions } from "@/components/shell";
import { Button, cx, EmptyState, ErrorState, SearchField, Segmented, Dropdown, MonthPicker, DateField } from "@/components/ui";
import { api } from "@/lib/client/api";
import { money, periodName, plural } from "@/lib/client/format";
import { useAccounts, useCategories, useTransactions } from "@/lib/client/queries";
import { periodRange, toTxFilter, withMode, type Period, parseUrlState } from "@/lib/client/urlState";
import { useDataRange, useUrlState } from "@/lib/client/useUrlState";
import type { TxFilter } from "@/shared/types";
import { AddByHand } from "./AddByHand";
import { BulkBar } from "./BulkBar";
import { FilterPanel, hiddenFilters } from "./Filters";
import { categoryOption, Loading } from "./parts";
import { TransactionDetails } from "./TransactionDetails";
import { countsParts, TransactionRows } from "./TransactionList";

const PAGE = 200;
const SORTS = [
  { value: "date desc", label: "Newest first" }, { value: "date asc", label: "Oldest first" },
  { value: "amount desc", label: "Largest first" }, { value: "amount asc", label: "Smallest first" },
  { value: "merchant asc", label: "Merchant A to Z" }, { value: "merchant desc", label: "Merchant Z to A" },
  { value: "category asc", label: "Category A to Z" }, { value: "category desc", label: "Category Z to A" },
];

export function TransactionsScreen() {
  const { state, setState } = useUrlState();
  const { openUpload } = useAppActions();
  const range = useDataRange();
  const categories = useCategories();
  const accounts = useAccounts();

  // A link to one merchant, category, person, tag or upload, without a period, shows all of it.
  const linked = (["merchantId", "categoryId", "personId", "tagId", "importId"] as const)
    .some((key) => state.filter[key] !== undefined);
  const period: Period | null = state.period ?? (!range.data ? null
    : linked ? { mode: "range", from: range.data.first, to: range.data.last }
      : { mode: "month", month: range.data.last.slice(0, 7) });
  const filter: TxFilter | null = period ? toTxFilter({ ...state, period }) : null;
  const filterKey = JSON.stringify(filter);

  const [more, setMore] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number> | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const list = useTransactions(filter, { limit });
  useEffect(() => { setLimit(PAGE); setSelected((s) => (s ? new Set() : s)); }, [filterKey]);

  // The search box answers at once; the address and the list follow a moment later.
  const urlQ = state.filter.q ?? "";
  const [search, setSearch] = useState({ url: urlQ, text: urlQ });
  if (search.url !== urlQ) setSearch({ url: urlQ, text: urlQ === search.text.trim() ? search.text : urlQ });
  const setFilter = (patch: Partial<TxFilter>, how: "push" | "replace" = "push") =>
    setState({ filter: { ...state.filter, ...patch }, period }, how);
  useEffect(() => {
    if (search.text.trim() === urlQ) return;
    // Only the search is changed, in the address as it is when the time is up: other filters may have been chosen since.
    const timer = setTimeout(() => {
      const current = parseUrlState(window.location.search);
      setState({ filter: { ...current.filter, q: search.text.trim() || undefined } }, "replace");
    }, 200);
    return () => clearTimeout(timer);
  }, [search.text, urlQ]);

  const emptyApp = !range.loading && !range.error && !range.data;
  const error = list.error ?? categories.error ?? accounts.error ?? range.error;
  const retry = () => { list.refresh(); categories.refresh(); accounts.refresh(); range.refresh(); };
  const data = list.data;
  const active = Object.keys(state.filter).filter((k) => k !== "sort" && k !== "order").length > 0;
  const clear = () => {
    setSearch({ url: urlQ, text: "" });
    setState({ filter: { sort: state.filter.sort, order: state.filter.order }, period });
  };

  if (emptyApp) {
    return (
      <>
        <PageHeader title="Transactions" />
        <EmptyState title="Your transactions will be here" action={<Button variant="primary" onClick={() => openUpload()}>Upload</Button>}>
          Upload a bank statement to see every payment in it.
        </EmptyState>
      </>
    );
  }

  const counts = state.filter.counts;
  const chosen = accounts.data?.find((a) => a.id === state.account);
  const summary = data && (chosen && chosen.currency !== "SGD"
    ? `${plural(data.total, "transaction")} in ${chosen.currency}, not added to your SGD totals`
    : counts
    ? `${plural(data.total, "transaction")}, ${money(data.countedCents)} ${counts === "spent" ? "spent" : counts === "in" ? "in" : "invested"}`
    : `${plural(data.total, "transaction")}, ${money(data.outCents)} spent and ${money(data.inCents)} in`);
  const years = range.data
    ? Array.from({ length: Number(range.data.last.slice(0, 4)) - Number(range.data.first.slice(0, 4)) + 1 },
      (_, i) => String(Number(range.data!.last.slice(0, 4)) - i))
    : [];
  const bounds = period && periodRange(period);
  const hidden = hiddenFilters(state.filter);

  return (
    <>
      <PageHeader title="Transactions">
        {period && range.data && (
          <>
            <Segmented label="Period" value={period.mode}
              onChange={(mode) => setState({ period: withMode(mode, period) })}
              options={[{ value: "month", label: "Month" }, { value: "range", label: "Range" }, { value: "year", label: "Year" }]} />
            {period.mode === "month" && (
              <MonthPicker look="field" value={period.month} onChange={(month) => setState({ period: { mode: "month", month } })}
                min={min(range.data.first.slice(0, 7), period.month)} max={max(range.data.last.slice(0, 7), period.month)} />
            )}
            {period.mode === "range" && (
              <span className="flex flex-wrap items-center gap-2">
                <span className="w-36"><DateField label="From" value={period.from} max={period.to} className="w-full"
                  onChange={(from) => setState({ period: { ...period, from } })} /></span>
                <span className="text-muted">to</span>
                <span className="w-36"><DateField label="To" value={period.to} min={period.from} className="w-full"
                  onChange={(to) => setState({ period: { ...period, to } })} /></span>
              </span>
            )}
            {period.mode === "year" && (
              <span className="w-28"><Dropdown label="Year" value={period.year} className="w-full"
                options={[...new Set([...years, period.year])].sort().reverse().map((y) => ({ value: y, label: y }))}
                onChange={(year) => setState({ period: { mode: "year", year } })} /></span>
            )}
          </>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SearchField label="Search merchant or person" value={search.text} className="w-full md:w-auto md:min-w-52 md:flex-1"
          onChange={(text) => setSearch({ url: urlQ, text })} />
        <div className="w-full min-w-0 md:w-56">
        <Dropdown label="Category" className="w-full"
          options={[{ value: 0, label: "All categories" }, ...(categories.data ?? [])
            .filter((c) => !c.archived || c.id === state.filter.categoryId)
            .map((c) => ({ ...categoryOption(c), hint: c.kind === "income" ? "Money in" : undefined }))]}
          value={state.filter.categoryId ?? 0} onChange={(id) => setFilter({ categoryId: id || undefined })} />
        </div>
        <div className="w-full min-w-0 md:w-44">
        <Dropdown label="Sort" className="w-full"
          options={SORTS} value={`${state.filter.sort ?? "date"} ${state.filter.order ?? (state.filter.sort && state.filter.sort !== "date" && state.filter.sort !== "amount" ? "asc" : "desc")}`}
          onChange={(value) => {
            const [sort, order] = value.split(" ") as [TxFilter["sort"], TxFilter["order"]];
            setFilter({ sort, order });
          }} />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
        <Button variant="link" aria-expanded={more} aria-controls="more-filters" onClick={() => setMore(!more)}>
          {more ? "Fewer filters" : hidden ? `More filters (${hidden} on)` : "More filters"}
        </Button>
        {active && <Button variant="link" onClick={clear}>Clear filters</Button>}
        <span className="flex-1" />
        <Button variant="link" aria-pressed={selected !== null} onClick={() => setSelected(selected ? null : new Set())}>
          {selected ? "Done selecting" : "Select"}
        </Button>
        {filter && (
          <a href={api.exportTransactionsUrl(filter)} download className="inline-flex min-h-9 items-center text-accent-ink underline-offset-3 hover:underline">
            Export CSV
          </a>
        )}
        <Button variant="link" onClick={() => setAdding(true)}>Add by hand</Button>
      </div>
      {more && <FilterPanel filter={state.filter} setFilter={setFilter} />}

      {error ? <ErrorState message={error} onRetry={retry} />
        : !data || !categories.data || !accounts.data ? <Loading rows={10} className="mt-4" />
          : (
            <div aria-busy={list.refreshing || undefined}>
              <p role="status" className="mt-3 mb-2 text-muted">
                {summary}{period && period.mode !== "month" && bounds ? `, ${periodName(bounds.from, bounds.to)}` : ""}
              </p>
              {selected && data.rows.length > 0 && (
                <Button variant="link" className="mb-1"
                  onClick={() => setSelected(selected.size === data.rows.length ? new Set() : new Set(data.rows.map((r) => r.id)))}>
                  {selected.size === data.rows.length ? "Select none" : `Select all ${data.rows.length}`}
                </Button>
              )}
              {data.total === 0 ? (
                <EmptyState compact title="Nothing matches. Try another word or month."
                  action={active ? <Button onClick={clear}>Clear filters</Button> : undefined} />
              ) : (
                <TransactionRows rows={data.rows} categories={categories.data} accounts={accounts.data} counted={!!filter && countsParts(filter)}
                  onOpen={(tx) => setOpenId(tx.id)} withYear={bounds?.from.slice(0, 4) !== bounds?.to.slice(0, 4)}
                  selected={selected ?? undefined}
                  onToggle={(id) => setSelected((old) => {
                    const next = new Set(old);
                    if (!next.delete(id)) next.add(id);
                    return next;
                  })} />
              )}
              {data.total > data.rows.length && (
                <Button variant="link" busy={list.refreshing} onClick={() => setLimit(limit + PAGE)} className="mt-3">
                  Show more ({data.total - data.rows.length} left)
                </Button>
              )}
            </div>
          )}

      {selected && selected.size > 0 && categories.data && (
        <BulkBar ids={[...selected]} categories={categories.data} onClear={() => setSelected(new Set())}
          rows={data?.rows.filter((r) => selected.has(r.id)) ?? []} />
      )}
      <div className={cx(selected && selected.size > 0 && "h-4")} />

      {openId !== null && <TransactionDetails txId={openId} onClose={() => setOpenId(null)} />}
      {adding && accounts.data && categories.data && (
        <AddByHand accounts={accounts.data} categories={categories.data} onClose={() => setAdding(false)} />
      )}
    </>
  );
}

const min = (a: string, b: string) => (a < b ? a : b);
const max = (a: string, b: string) => (a > b ? a : b);
