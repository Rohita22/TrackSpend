"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import {
  categoryColor, CategoryIcon, Dropdown, Skeleton, TabPanel, Tabs,
} from "@/components/ui";
import { amount, money, monthLabel, monthShort, periodName, plural } from "@/lib/client/format";
import { useDashboard, useTransactions } from "@/lib/client/queries";
import { drill, type Base } from "@/lib/client/urlState";
import type { Category, DashboardData, Transaction, TxFilter } from "@/shared/types";
import { Calendar, DayStrip } from "../charts/Calendar";
import { DividedBar } from "../charts/DividedBar";
import { MoneyFlow, type FlowEnd } from "../charts/MoneyFlow";
import { MonthBars } from "../charts/MonthBars";
import { OneMonth } from "../charts/OneMonth";
import { chart, HEIGHT, monthBar, paymentColor, PAYMENT_TYPES, seriesColor } from "../charts/theme";
import { spendBy } from "./data";
import { accountLabels } from "./labels";

const TABS = [
  { value: "months", label: "Months" },
  { value: "inout", label: "In and out" },
  { value: "flow", label: "Money flow" },
  { value: "days", label: "Every day" },
  { value: "merchants", label: "Merchants" },
  { value: "ways", label: "Accounts and payment" },
  { value: "auto", label: "Auto-filing" },
] as const;

type Tab = (typeof TABS)[number]["value"];

interface Props {
  data: DashboardData;
  base: Base;
  categories: Map<number, Category>;
  firstDate: string;
  open: (title: string, filter: TxFilter, categoryId?: number | null) => void;
}

/** The months with anything in them, from the first one on. */
function filledMonths(data: DashboardData) {
  const first = data.months.findIndex((m) => m.spentCents || m.inCents || m.investedCents || m.autoFiledPercent !== null);
  return first < 0 ? [] : data.months.slice(first);
}

export function MoreCharts(props: Props) {
  const [chosen, setTab] = useState<Tab | null>(null);
  const asked = useSearchParams().get("tab");
  // With one month the trends are empty, so the first tab with something to show opens.
  const { spentCents, inCents, investedCents } = props.data.headline;
  const first: Tab = filledMonths(props.data).length < 2 && (spentCents || inCents || investedCents) ? "flow" : "months";
  const tab = chosen ?? TABS.find((t) => t.value === asked)?.value ?? first;
  return (
    <section aria-label="More charts" className="mt-11">
      <Tabs id="more" label="More charts" tabs={TABS} value={tab} onChange={setTab} />
      <TabPanel id="more" value={tab}>
        {tab === "months" && <Months {...props} />}
        {tab === "inout" && <InOut {...props} />}
        {tab === "flow" && <Flow {...props} />}
        {tab === "days" && <Days {...props} />}
        {tab === "merchants" && <Merchants {...props} />}
        {tab === "ways" && <Ways {...props} />}
        {tab === "auto" && <AutoFiling {...props} />}
      </TabPanel>
    </section>
  );
}

/** The accounts with no statement for a month the trend shows. */
const missingFor = (data: DashboardData, month: string) => {
  const names = accountLabels(data.accounts);
  return data.trendMissingStatements.filter((m) => m.month === month).map((m) => names[m.accountId] ?? "An account");
};

const monthName = (data: DashboardData, month: string) =>
  `${monthShort(month)}${missingFor(data, month).length ? "*" : ""}`;

/** For the tooltip of an incomplete month. */
const missingRows = (data: DashboardData, month: string) => {
  const names = missingFor(data, month);
  return names.length ? [{ label: "No statement", value: names.join(", ") }] : [];
};

/** One line under the chart for the months marked with *. */
function MissingNote({ data, months }: { data: DashboardData; months: { month: string }[] }) {
  const names = accountLabels(data.accounts);
  const list = (items: string[]) => new Intl.ListFormat("en-GB").format(items);
  const lines = data.accounts.flatMap((a) => {
    const short = months.filter((m) => data.trendMissingStatements.some((x) => x.accountId === a.id && x.month === m.month));
    return short.length ? [`${names[a.id]} has no statement for ${list(short.map((m) => monthLabel(m.month)))}`] : [];
  });
  if (!lines.length) return null;
  return <p className="mt-1 text-small text-muted">* {lines.join("; ")}. Marked months are incomplete.</p>;
}

function Months({ data, base, categories, open }: Props) {
  const [chosen, setChosen] = useState<number>(0);
  const months = filledMonths(data);
  const category = categories.get(chosen);
  const name = category?.name ?? "Spent";
  const value = (m: DashboardData["months"][number]) =>
    chosen ? m.byCategory.find((c) => c.categoryId === chosen)?.cents ?? 0 : m.spentCents;
  const options = [
    { value: 0, label: "Total spent" },
    ...[...categories.values()]
      .filter((c) => months.some((m) => m.byCategory.some((b) => b.categoryId === c.id)))
      .map((c) => ({ value: c.id, label: c.name, icon: <CategoryIcon category={c} size={24} /> })),
  ];
  return (
    <>
      <div className="flex justify-end">
        <Dropdown label="Show in the trend" options={options} value={chosen} onChange={setChosen} className="w-52! max-md:w-full!" />
      </div>
      {months.length < 2 ? <OneMonth height={HEIGHT.normal} /> : (
        <MonthBars label={`${name} per month`} valueLabels
          data={months.map((m, i) => {
            const before = i ? value(months[i - 1]!) : null;
            return {
              label: monthName(data, m.month),
              values: { value: value(m) },
              tip: {
                title: monthLabel(m.month),
                rows: [
                  { label: name, value: money(value(m)) },
                  ...(before === null ? [] : [{ label: "Change", value: `${value(m) > before ? "+" : ""}${money(value(m) - before)}` }]),
                  ...missingRows(data, m.month),
                ],
              },
            };
          })}
          series={[{
            key: "value", name,
            color: (i) => monthBar(i, months.length, category ? categoryColor(category.color) : chart.accent),
            open: (i) => {
              const month = months[i]!.month;
              open(`${name}, ${monthLabel(month)}`, chosen
                ? drill.month(base, month, { counts: "spent", categoryId: chosen })
                : drill.month(base, month, { counts: "spent" }));
            },
          }]} />
      )}
      <MissingNote data={data} months={months} />
    </>
  );
}

function InOut({ data, base, open }: Props) {
  const months = filledMonths(data);
  if (months.length < 2) return <OneMonth height={HEIGHT.normal} />;
  const series = (key: "in" | "spent" | "invested", name: string, color: string, counts: "in" | "spent" | "invested", stack: string) => ({
    key, name, stack, color: () => color,
    open: (i: number) => {
      const month = months[i]!.month;
      open(`${name}, ${monthLabel(month)}`, drill.month(base, month, { counts }));
    },
  });
  return (
    <>
      <p className="mb-2 flex flex-wrap gap-4 text-small text-muted">
        {[["Money in, left bar", chart.moneyIn], ["Spent, right bar", chart.moneyOut], ["Invested, on top of spent", chart.invested]].map(([label, color]) => (
          <span key={label} className="flex items-center gap-1.5"><i aria-hidden className="size-2.5 rounded-[2px]" style={{ background: color }} />{label}</span>
        ))}
      </p>
      <MonthBars label="Money in and money out per month"
        data={months.map((m) => ({
          label: monthName(data, m.month),
          values: { in: m.inCents, spent: m.spentCents, invested: m.investedCents },
          tip: {
            title: monthLabel(m.month),
            rows: [
              { label: "Money in", value: money(m.inCents) },
              { label: "Spent", value: money(m.spentCents) },
              { label: "Invested", value: money(m.investedCents) },
              ...missingRows(data, m.month),
            ],
          },
        }))}
        series={[
          series("in", "Money in", chart.moneyIn, "in", "in"),
          series("spent", "Spent", chart.moneyOut, "spent", "out"),
          series("invested", "Invested", chart.invested, "invested", "out"),
        ]} />
      <MissingNote data={data} months={months} />
    </>
  );
}

function Flow({ data, base, categories, open }: Props) {
  const name = periodName(data.from, data.to);
  const end = (id: number | null, cents: number, counts: "in" | "spent", prefix: string): FlowEnd => {
    const category = id === null ? undefined : categories.get(id);
    const label = category?.name ?? "Not reviewed yet";
    return {
      id: `${prefix}${id}`, label, cents,
      color: category ? categoryColor(category.color) : chart.unreviewed,
      open: () => open(`${label}, ${counts === "in" ? "money in, " : ""}${name}`, drill.category(base, id, counts), id),
    };
  };
  const investment = [...categories.values()].find((c) => c.systemKey === "investment");
  const sources = data.incomeByCategory.map((c) => end(c.categoryId, c.cents, "in", "i"));
  const targets = data.byCategory.map((c) => end(c.categoryId, c.cents, "spent", "s"));
  if (data.headline.investedCents > 0) {
    targets.push({
      id: "invested", label: "Investment", cents: data.headline.investedCents,
      color: investment ? categoryColor(investment.color) : chart.invested,
      open: () => open(`Investment, ${name}`, drill.invested(base)),
    });
  }
  const left = sources.reduce((n, s) => n + s.cents, 0) - targets.reduce((n, t) => n + t.cents, 0);
  if (left > 0) targets.push({ id: "kept", label: "Kept in the bank", cents: left, color: chart.kept });
  if (left < 0) sources.push({ id: "balance", label: "Taken from balance", cents: -left, color: chart.kept });
  return <MoneyFlow sources={sources} targets={targets} onTotal={() => open(`Money in, ${name}`, drill.moneyIn(base))} />;
}

/** The spent rows behind the period: what was spent on, per day and per merchant. */
function useSpentRows(base: Base) {
  return useTransactions(drill.spent(base), { limit: 10000 });
}

function Days({ data, base, categories, firstDate, open }: Props) {
  const month = data.to.slice(0, 7);
  const rows = useSpentRows(base).data?.rows;
  const months = filledMonths(data);
  const start = months.length ? `${months[0]!.month}-01` : data.from;
  const from = start < firstDate ? firstDate : start;
  const history = useDashboard({ account: base.accountId, from, to: data.to }).data;
  const open_ = (date: string) => open(`Spent on ${periodName(date, date)}`, drill.day(base, date));
  if (!rows) return <Skeleton className="h-100" />;
  const byDay = Object.fromEntries(spendBy(rows, categories, (tx: Transaction) => tx.date));
  return (
    <>
      <p className="mb-3 text-muted">Darker means more. The icon shows what you spent most on.</p>
      <Calendar month={month} days={byDay} onOpen={open_} />
      {history && months.length > 1 && (
        <>
          <h3 className="mt-8 mb-3 text-body">The last {months.length} months</h3>
          <DayStrip from={from} to={data.to} cents={Object.fromEntries(history.dailySpend.map((d) => [d.date, d.cents]))} onOpen={open_} />
        </>
      )}
    </>
  );
}

function Merchants({ data, base, categories, open }: Props) {
  const rows = useSpentRows(base).data?.rows;
  if (!data.topMerchants.length) return <p className="text-muted">Nothing spent in this period.</p>;
  const spent = spendBy(rows ?? [], categories, (tx: Transaction) => tx.merchantId);
  const max = Math.max(1, ...data.topMerchants.map((m) => m.cents));
  return (
    <ul aria-label="Top merchants">
      {data.topMerchants.map((m) => {
        const top = spent.get(m.merchantId)?.top ?? null;
        return (
          <li key={m.merchantId}>
            <button type="button" onClick={() => open(`${m.name}, ${periodName(data.from, data.to)}`, drill.merchant(base, m.merchantId))}
              className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 rounded-md py-1.75 text-left hover:bg-hover">
              <CategoryIcon category={top} />
              <span className="min-w-0">
                <span className="block truncate">{m.name}<span className="ml-2 text-small text-muted">{plural(m.count, "time")}</span></span>
                <i aria-hidden className="mt-1 block h-1 rounded-full" style={{ width: `${(100 * m.cents) / max}%`, background: top ? categoryColor(top.color) : "var(--ghost)" }} />
              </span>
              <span className="font-medium">{amount(m.cents)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Ways({ data, base, open }: Props) {
  const names = accountLabels(data.accounts);
  const period = periodName(data.from, data.to);
  const accountIds = data.accounts.map((a) => String(a.id));
  return (
    <div className="grid gap-9 md:grid-cols-2 xl:gap-16">
      <div>
        <h3 className="mb-3 text-body">By account</h3>
        <DividedBar label="Spending by account" items={data.byAccount.map((a) => ({
          key: String(a.accountId), label: names[a.accountId] ?? "Account", cents: a.cents,
          color: seriesColor(String(a.accountId), accountIds),
          open: () => open(`Spent from ${names[a.accountId]}, ${period}`, drill.account(base, a.accountId)),
        }))} />
      </div>
      <div>
        <h3 className="mb-3 text-body">By payment type</h3>
        <DividedBar label="Spending by payment type" items={data.byPaymentType.map((p) => ({
          key: p.paymentType, label: p.paymentType || "Not known", cents: p.cents,
          color: paymentColor(p.paymentType as (typeof PAYMENT_TYPES)[number]),
          open: () => open(`Paid by ${p.paymentType}, ${period}`, drill.paymentType(base, p.paymentType)),
        }))} />
      </div>
    </div>
  );
}

function AutoFiling({ data, base, open }: Props) {
  const months = filledMonths(data).filter((m) => m.autoFiledPercent !== null);
  if (months.length < 2) return <OneMonth height={HEIGHT.normal} />;
  return (
    <>
      <p className="mb-2 text-muted">Transactions that filed themselves, per month</p>
      <MonthBars label="Percentage filed by the app per month" percent valueLabels
        data={months.map((m) => ({
          label: monthShort(m.month),
          values: { value: m.autoFiledPercent! },
          tip: { title: monthLabel(m.month), rows: [{ label: "Filed by the app", value: `${m.autoFiledPercent}%` }] },
        }))}
        series={[{
          key: "value", name: "Filed by the app", color: (i) => monthBar(i, months.length),
          open: (i) => {
            const month = months[i]!.month;
            open(`Filed by the app, ${monthLabel(month)}`, drill.autoFiled(base, month));
          },
        }]} />
    </>
  );
}
