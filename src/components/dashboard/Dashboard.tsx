"use client";

import { useState } from "react";
import {
  Button, DateField, Dropdown, EmptyState, ErrorState, MonthPicker, Segmented, Skeleton,
} from "@/components/ui";
import { useAppActions } from "@/components/shell";
import { api } from "@/lib/client/api";
import { amount, monthLabel, money, periodName, plural } from "@/lib/client/format";
import { useCategories, useDashboard, useReviewQueue, useTransactions } from "@/lib/client/queries";
import { drill, periodOf, periodRange, stepMonth, withMode, type Base, type Period } from "@/lib/client/urlState";
import { useLoad } from "@/lib/client/useLoad";
import { useDataRange, useUrlState } from "@/lib/client/useUrlState";
import type { DashboardData, TxFilter } from "@/shared/types";
import { RunningTotal } from "../charts/RunningTotal";
import { Categories } from "./Categories";
import { DrillPanel, type Drill } from "./DrillPanel";
import { Headlines } from "./Headlines";
import { accountLabels, categoryMap } from "./labels";
import { MoreCharts } from "./MoreCharts";

export function Dashboard() {
  const { state: url, setState } = useUrlState();
  const { openUpload, openReview } = useAppActions();
  const range = useDataRange();
  const loaded = useDashboard({ account: url.account, ...(url.period ? periodRange(url.period) : {}) });
  const data = loaded.data;
  const categories = categoryMap(useCategories().data);
  const waiting = useReviewQueue().data?.left ?? 0;
  const [opened, setOpened] = useState<(Drill & { for: string }) | null>(null);

  if (loaded.error) return <ErrorState message={loaded.error} onRetry={loaded.refresh} />;
  if (!data || range.loading) return <Loading />;
  if (!range.data) {
    return (
      <EmptyState title="Drop your first statement" action={<Button variant="primary" onClick={() => openUpload()}>Upload</Button>}>
        OCBC, DBS and Tiger Brokers PDFs.
      </EmptyState>
    );
  }

  const base: Base = { accountId: url.account, from: data.from, to: data.to };
  const name = periodName(data.from, data.to);
  const key = `${url.account} ${data.from} ${data.to}`;
  const open = (title: string, filter: TxFilter, categoryId?: number | null) =>
    setOpened({ title, filter, categoryId, for: key });
  // A panel about other numbers than the ones on screen closes itself.
  const panel = opened?.for === key ? opened : null;
  const names = accountLabels(data.accounts);

  return (
    <>
      <h1 className="sr-only">Dashboard, {name}</h1>
      <PeriodPicker period={url.period ?? periodOf(data.from, data.to)} first={range.data.first} last={range.data.last}
        onChange={(period) => setState({ period })} />
      {data.accounts.map((account) => {
        // One line for each account, however many months it is short of.
        const months = data.missingStatements.filter((m) => m.accountId === account.id).map((m) => monthLabel(m.month));
        return months.length > 0 && (
          <p key={account.id} className="mb-3 text-warn">
            {names[account.id]} has no statement for {new Intl.ListFormat("en-GB").format(months)}.{" "}
            <Button variant="link" onClick={() => openUpload()}>Upload it</Button>
          </p>
        );
      })}
      {waiting > 0 && (
        <p className="mb-4 md:hidden">
          <Button variant="link" onClick={() => openReview()}>Finish {plural(waiting, "card")}</Button>
        </p>
      )}
      <Headlines data={data} onOpen={(key) => {
        if (key === "spentCents") open(`Spent, ${name}`, drill.spent(base));
        else if (key === "inCents") open(`Money in, ${name}`, drill.moneyIn(base));
        else open(`Invested, ${name}`, drill.invested(base));
      }} />
      <div className="mt-11 grid gap-x-9 gap-y-11 md:grid-cols-2 xl:gap-x-16">
        <section aria-label="Spending" className="min-w-0">
          <h2 className="mb-3 text-body">Spending</h2>
          <Categories data={data} categories={categories}
            onOpen={(id) => open(`${id === null ? "Not reviewed yet" : categories.get(id)?.name}, ${name}`, drill.category(base, id), id)}
            onInvested={() => open(`Investment, ${name}`, drill.invested(base))} />
        </section>
        <section aria-label="Running total" className="min-w-0">
          <h2 className="mb-3 text-body">Running total</h2>
          <Running data={data} base={base} open={open} />
        </section>
      </div>
      <MoreCharts data={data} base={base} categories={categories} firstDate={range.data.first} open={open} />
      <NotCounted data={data} base={base} open={open} />
      {panel && <DrillPanel drill={panel} data={data} categories={categories} onClose={() => setOpened(null)} />}
    </>
  );
}

/** The period's last month against the one before; for a year or range, the last month that has spending. */
function Running({ data, base, open }: { data: DashboardData; base: Base; open: (title: string, filter: TxFilter) => void }) {
  const end = data.to.slice(0, 7);
  const spent = data.dailySpend.at(-1)?.date.slice(0, 7);
  const earlier = data.runningTotal.every((d) => d.thisCents === null) && spent && spent < end ? spent : null;
  const range = earlier ? periodRange({ mode: "month", month: earlier }) : null;
  const loaded = useLoad(earlier && `running ${base.accountId} ${earlier}`,
    (signal) => api.getDashboard({ account: base.accountId, ...range! }, signal));
  if (earlier && loaded.error) return <ErrorState message={loaded.error} onRetry={loaded.refresh} />;
  const shown = earlier ? loaded.data : data;
  // Data kept from another month must not be drawn under this one.
  if (!shown || (earlier && shown.to.slice(0, 7) !== earlier)) return <Skeleton className="h-75" />;
  const month = earlier ?? end;
  return (
    <RunningTotal days={shown.runningTotal} month={month} previousMonth={stepMonth(month, -1)}
      onOpen={(day) => open(`Spent up to ${day} ${monthLabel(month)}`, drill.upToDay(base, month, day))} />
  );
}

function Loading() {
  return (
    <div aria-busy className="grid gap-6">
      <Skeleton className="h-10 w-72" />
      <div className="grid gap-6 md:grid-cols-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
      <div className="grid gap-9 md:grid-cols-2"><Skeleton className="h-75" /><Skeleton className="h-75" /></div>
    </div>
  );
}

function PeriodPicker({ period, first, last, onChange }: {
  period: Period;
  first: string;
  last: string;
  onChange: (period: Period) => void;
}) {
  const range = periodRange(period);
  const years = [];
  for (let y = Number(last.slice(0, 4)); y >= Number(first.slice(0, 4)); y--) years.push({ value: String(y), label: String(y) });
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      {period.mode === "month" && (
        <MonthPicker value={period.month} min={first.slice(0, 7) < period.month ? first.slice(0, 7) : period.month}
          max={last.slice(0, 7) > period.month ? last.slice(0, 7) : period.month}
          onChange={(month) => onChange({ mode: "month", month })} />
      )}
      {period.mode === "year" && (
        <Dropdown label="Year" options={years} value={period.year} onChange={(year) => onChange({ mode: "year", year })} className="w-32!" />
      )}
      {period.mode === "range" && (
        <div className="flex flex-wrap items-center gap-2">
          <DateField label="From" className="w-40!" value={range.from} max={range.to} onChange={(from) => onChange({ mode: "range", from, to: range.to })} />
          <span className="text-muted">to</span>
          <DateField label="To" className="w-40!" value={range.to} min={range.from} onChange={(to) => onChange({ mode: "range", from: range.from, to })} />
        </div>
      )}
      <Segmented label="Period" value={period.mode}
        options={[{ value: "month", label: "Month" }, { value: "range", label: "Range" }, { value: "year", label: "Year" }]}
        onChange={(mode) => onChange(withMode(mode, period))} />
    </div>
  );
}

/** What is left out of the three numbers, with the rows behind it. */
function NotCounted({ data, base, open }: { data: DashboardData; base: Base; open: (title: string, filter: TxFilter) => void }) {
  const whole = { accountId: base.accountId, from: base.from, to: base.to };
  const moved = useTransactions({ ...whole, treatment: "own_transfer" }, { limit: 10000 }).data?.rows ?? [];
  const passed = useTransactions({ ...whole, treatment: "pass_through" }, { limit: 10000 }).data?.rows ?? [];
  const sum = (rows: typeof moved, direction: "in" | "out") =>
    rows.reduce((n, r) => n + (r.direction === direction ? r.amountCents : 0), 0);
  const between = data.movedBetweenAccounts;
  const items: { text: string; title: string; filter: TxFilter }[] = [];
  if (between && (between.inCents || between.outCents)) {
    items.push({
      text: `Moved between your accounts: ${money(between.inCents)} in, ${money(between.outCents)} out`,
      title: "Moved between your accounts", filter: { ...whole, treatment: "own_transfer" },
    });
  } else if (!between && moved.length) {
    items.push({
      text: `Moved between your accounts: ${money(Math.max(sum(moved, "in"), sum(moved, "out")))}`,
      title: "Moved between your accounts", filter: { ...whole, treatment: "own_transfer" },
    });
  }
  if (passed.length) {
    items.push({
      text: `Passed through you: ${money(Math.max(sum(passed, "in"), sum(passed, "out")))}`,
      title: "Passed through you", filter: { ...whole, treatment: "pass_through" },
    });
  }
  if (data.unlinkedPaybackCents) {
    items.push({
      text: `Paid back to you, not linked to an expense: S$${amount(data.unlinkedPaybackCents)}`,
      title: "Paybacks", filter: { ...whole, treatment: "payback" },
    });
  }
  if (!items.length) return null;
  return (
    <p className="mt-6 text-small text-muted">
      Not counted: {items.map((i) => (
        <span key={i.title}>
          <button type="button" className="text-left underline-offset-3 hover:text-ink hover:underline" onClick={() => open(i.title, i.filter)}>{i.text}</button>.{" "}
        </span>
      ))}
    </p>
  );
}
