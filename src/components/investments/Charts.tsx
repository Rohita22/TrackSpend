"use client";
import Decimal from "decimal.js";
import type { KeyboardEvent, ReactNode } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import * as theme from "@/components/charts/theme";
import { EmptyState, TooltipCard } from "@/components/ui";
import { dateLabel, dayLabel, money, monthLabel, monthShort } from "@/lib/client/format";
import type { InvestmentsData } from "@/shared/types";
import { rate } from "./format";
import { Dot, noRecords, type Records } from "./RecordTable";

export type ChartId = "invested" | "split" | "deposits" | "fees" | "fx";
export const CHARTS: { value: ChartId; label: string }[] = [
  { value: "invested", label: "Invested over time" }, { value: "split", label: "Split by ticker" },
  { value: "deposits", label: "Deposits" }, { value: "fees", label: "Fees and rebates" }, { value: "fx", label: "Exchange rate" },
];

type Open = (title: string, records: Records) => void;
interface Props { data: InvestmentsData; color: (ticker: string) => string; onOpen: Open }

/** Every mark can be pressed, with the pointer or the keyboard. */
const mark = (label: string, run: () => void) => ({
  role: "button", tabIndex: 0, "aria-label": label, onClick: run, className: "cursor-pointer",
  onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); run(); } },
});

const months = (dates: string[]) => new Set(dates.map((d) => d.slice(0, 7))).size;
const OneMonth = () => (
  <EmptyState compact title="One month so far. The trend starts with your second statement." className="flex h-60 items-center" />
);
const NoData = ({ title }: { title: string }) => <EmptyState compact title={title} className="flex h-60 items-center" />;

function Frame({ label, unit, legend, children }: { label: string; unit: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-muted">{unit}</p>
      {legend}
      {children}
    </div>
  );
}

/** The dot drawn under the pointer lies on top of a mark, so it must let the press through. */
const activeDot = { ...theme.line.activeDot, pointerEvents: "none" };

const tip = (title: (row: never) => string, rows: (row: never) => { label: string; value: string; color?: string }[]) =>
  <Tooltip {...theme.tooltip} content={({ active, payload }) => {
    const row = payload?.[0]?.payload as never;
    return active && row ? <TooltipCard title={title(row)} rows={rows(row)} /> : null;
  }} />;

/** A bar that can be reached and pressed. */
const barShape = (label: (row: never) => string, run: (row: never) => void) => (props: object) => {
  const p = props as { payload: never; height: number; x: number; y: number; width: number };
  return (
    <g {...mark(label(p.payload), () => run(p.payload))}>
      <Rectangle {...(props as object)} />
      <rect x={p.x} y={p.y + Math.min(0, p.height - 24)} width={p.width} height={Math.max(24, p.height)} fill="transparent" />
    </g>
  );
};

const amountAxis = (max: number) => {
  const ticks = theme.niceTicks(max);
  return <YAxis {...theme.yAxis} ticks={ticks} domain={[0, ticks.at(-1)!]} tickFormatter={theme.wholeAmount} />;
};

function Invested({ data, onOpen }: Props) {
  const points = data.charts.investedOverTime.map((p) => ({ ...p, t: Date.parse(`${p.date}T00:00:00Z`) }));
  if (!points.length) return <NoData title="Your trades will be drawn here." />;
  if (months(points.map((p) => p.date)) < 2) return <OneMonth />;
  const first = points[0]!.date;
  const ticks: number[] = [];
  for (let month = first.slice(0, 7); ; ) {
    const [y, m] = month.split("-").map(Number) as [number, number];
    const next = Date.UTC(y, m, 1);
    if (next > points.at(-1)!.t) break;
    ticks.push(next);
    month = new Date(next).toISOString().slice(0, 7);
  }
  const open = (date: string) => onOpen(`Trades on ${dateLabel(date)}`,
    { ...noRecords, trades: data.trades.filter((t) => t.tradedAt.slice(0, 10) === date) });
  return (
    <Frame label="Invested over time, in USD" unit="USD">
      <ResponsiveContainer width="100%" height={theme.HEIGHT.normal}>
        <AreaChart data={points} margin={theme.margin} accessibilityLayer={false}>
          <CartesianGrid {...theme.grid} />
          <XAxis {...theme.xAxis} dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={ticks}
            tickFormatter={(t: number) => monthShort(new Date(t).toISOString().slice(0, 7))} />
          {amountAxis(Math.max(...points.map((p) => p.cents)))}
          {tip((p: { date: string }) => dateLabel(p.date), (p: { cents: number }) => [{ label: "Invested", value: money(p.cents, "USD") }])}
          <Area {...theme.area} stroke="var(--money-invested)" fill="var(--money-invested)" type="stepAfter" dataKey="cents" activeDot={activeDot}
            dot={(props: object) => {
              const p = props as { cx: number; cy: number; index: number; payload: { date: string; cents: number } };
              return (
                <g key={p.index} {...mark(`${dateLabel(p.payload.date)}, ${money(p.payload.cents, "USD")} invested`, () => open(p.payload.date))}>
                  <circle cx={p.cx} cy={p.cy} r={9} fill="transparent" />
                  <circle cx={p.cx} cy={p.cy} r={3} fill="var(--money-invested)" />
                </g>
              );
            }} />
        </AreaChart>
      </ResponsiveContainer>
    </Frame>
  );
}

function Split({ data, color, onOpen }: Props) {
  const rows = data.tickers.filter((t) => t.investedCents > 0);
  if (!rows.length) return <NoData title="Your tickers will be shown here." />;
  const open = (ticker: string) => onOpen(`${ticker} trades`, { ...noRecords, trades: data.trades.filter((t) => t.ticker === ticker) });
  const label = (t: (typeof rows)[number]) => `${t.ticker}, ${money(t.investedCents, "USD")}, ${t.percent.toFixed(1)}%`;
  return (
    <Frame label="Split by ticker, by amount invested in USD" unit="USD">
      <div aria-hidden className="fade-parts mt-3 flex h-4 gap-0.5 overflow-hidden rounded-sm">
        {rows.map((t) => (
          <div key={t.ticker} title={label(t)} onClick={() => open(t.ticker)} className="min-w-0.5 cursor-pointer"
            style={{ flexGrow: t.investedCents, flexBasis: 0, background: color(t.ticker) }} />
        ))}
      </div>
      <ul className="mt-3 max-w-xl">
        {rows.map((t) => (
          <li key={t.ticker} className="border-t border-hairline first:border-t-0">
            <button type="button" onClick={() => open(t.ticker)} aria-label={label(t)}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto_4rem] gap-4 rounded-sm py-1.75 text-left hover:bg-hover">
              <span><Dot color={color(t.ticker)} />{t.ticker}</span>
              <span className="text-right font-medium">{money(t.investedCents, "USD")}</span>
              <span className="text-right text-muted">{t.percent.toFixed(1)}%</span>
            </button>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

function Deposits({ data, onOpen }: Props) {
  const rows = data.charts.depositsPerMonth;
  if (!rows.length) return <NoData title="Your deposits will be drawn here." />;
  if (rows.length < 2) return <OneMonth />;
  const open = (r: { month: string }) => onOpen(`Deposits, ${monthLabel(r.month)}`,
    { ...noRecords, deposits: data.deposits.filter((d) => d.date.startsWith(r.month) && d.currency === "SGD") });
  return (
    <Frame label="Deposits per month, in SGD" unit="SGD">
      <ResponsiveContainer width="100%" height={theme.HEIGHT.normal}>
        <BarChart data={rows} margin={theme.margin} accessibilityLayer={false}>
          <CartesianGrid {...theme.grid} />
          <XAxis {...theme.xAxis} dataKey="month" tickFormatter={monthShort} />
          {amountAxis(Math.max(...rows.map((r) => r.sgdCents)))}
          {tip((r: { month: string }) => monthLabel(r.month), (r: { sgdCents: number }) => [{ label: "Deposited", value: money(r.sgdCents) }])}
          <Bar {...theme.bar} dataKey="sgdCents" fill="var(--accent)"
            shape={barShape((r: { month: string; sgdCents: number }) => `${monthLabel(r.month)}, ${money(r.sgdCents)} deposited`, open)} />
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

function Fees({ data, onOpen }: Props) {
  const rows = data.charts.feesVsRebates;
  if (!rows.length) return <NoData title="Fees and rebates will be drawn here." />;
  if (rows.length < 2) return <OneMonth />;
  const open = (r: { month: string }) => onOpen(`Fees and rebates, ${monthLabel(r.month)}`, {
    ...noRecords,
    trades: data.trades.filter((t) => t.tradedAt.startsWith(r.month) && t.currency === "USD"),
    rebates: data.rebates.filter((x) => x.date.startsWith(r.month) && x.currency === "USD"),
  });
  const values = (r: { month: string; feesCents: number; rebatesCents: number }) =>
    `${monthLabel(r.month)}, fees ${money(r.feesCents, "USD")}, rebates ${money(r.rebatesCents, "USD")}`;
  return (
    <Frame label="Fees and rebates per month, in USD" unit="USD" legend={
      <p className="mt-1 flex gap-4 text-small text-muted">
        <span><Dot color="var(--series-1)" />Fees (left)</span><span><Dot color="var(--series-2)" />Rebates (right)</span>
      </p>
    }>
      <ResponsiveContainer width="100%" height={theme.HEIGHT.normal}>
        <BarChart data={rows} margin={theme.margin} barGap={2} accessibilityLayer={false}>
          <CartesianGrid {...theme.grid} />
          <XAxis {...theme.xAxis} dataKey="month" tickFormatter={monthShort} />
          {amountAxis(Math.max(...rows.map((r) => Math.max(r.feesCents, r.rebatesCents))))}
          {tip((r: { month: string }) => monthLabel(r.month), (r: { feesCents: number; rebatesCents: number }) => [
            { label: "Fees", value: money(r.feesCents, "USD"), color: "var(--series-1)" },
            { label: "Rebates", value: money(r.rebatesCents, "USD"), color: "var(--series-2)" },
          ])}
          <Bar {...theme.pairedBar} dataKey="feesCents" fill="var(--series-1)" shape={barShape(values, open)} />
          <Bar {...theme.pairedBar} dataKey="rebatesCents" fill="var(--series-2)" shape={barShape(values, open)} />
        </BarChart>
      </ResponsiveContainer>
    </Frame>
  );
}

function Rates({ data, onOpen }: Props) {
  const rows = data.charts.fxRates.map((r, index) => ({ ...r, index }));
  if (!rows.length) return <NoData title="The rate of each conversion will be drawn here." />;
  if (months(rows.map((r) => r.date)) < 2) return <OneMonth />;
  const step = new Decimal("0.01");
  const low = new Decimal(Math.min(...rows.map((r) => r.rate))).div(step).floor().minus(1).times(step);
  const high = new Decimal(Math.max(...rows.map((r) => r.rate))).div(step).ceil().plus(1).times(step);
  const open = (date: string) => onOpen(`Conversions on ${dateLabel(date)}`,
    { ...noRecords, fx: data.fx.filter((f) => f.tradedAt.slice(0, 10) === date) });
  return (
    <Frame label="Exchange rate at each conversion, SGD per USD" unit={`SGD per USD, scale starts at ${low.toFixed(2)}`}>
      <ResponsiveContainer width="100%" height={theme.HEIGHT.normal}>
        <LineChart data={rows} margin={{ ...theme.margin, left: 0, right: 16 }} accessibilityLayer={false}>
          <CartesianGrid {...theme.grid} />
          <XAxis {...theme.xAxis} dataKey="index" tickFormatter={(i: number) => (rows[i] ? dayLabel(rows[i].date) : "")} />
          <YAxis {...theme.yAxis} domain={[low.toNumber(), high.toNumber()]} tickFormatter={(v: number) => v.toFixed(2)} />
          {tip((r: { date: string }) => dateLabel(r.date), (r: { rate: number; sgdOutCents: number }) => [
            { label: "SGD per USD", value: rate(r.rate) }, { label: "Converted", value: money(r.sgdOutCents) },
          ])}
          <Line {...theme.dottedLine} dataKey="rate" activeDot={activeDot} dot={(props: object) => {
            const p = props as { cx: number; cy: number; index: number; payload: { date: string; rate: number } };
            return (
              <g key={p.index} {...mark(`${dateLabel(p.payload.date)}, ${rate(p.payload.rate)} SGD per USD`, () => open(p.payload.date))}>
                <circle cx={p.cx} cy={p.cy} r={9} fill="transparent" />
                <circle cx={p.cx} cy={p.cy} r={3.5} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
              </g>
            );
          }} />
        </LineChart>
      </ResponsiveContainer>
    </Frame>
  );
}

export function InvestmentChart({ chart, ...props }: Props & { chart: ChartId }) {
  const View = { invested: Invested, split: Split, deposits: Deposits, fees: Fees, fx: Rates }[chart];
  return <View {...props} />;
}
