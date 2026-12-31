"use client";
import Decimal from "decimal.js";
import type { ReactNode } from "react";
import { price, rate } from "@/components/investments/format";
import { amount, dateLabel } from "@/lib/client/format";
import type {
  CheckResult, ImportPreview, InvestmentTable, ParsedCashMove, ParsedCashReport, ParsedDividend, ParsedFx, ParsedHolding,
  ParsedRebate, ParsedTigerStatement, ParsedTrade,
} from "@/shared/types";
import { RowsTable, type Draft, type Editor, type EditRow, type FieldSpec, type Values } from "./editing";

const day = (key: string, label: string): FieldSpec => ({ key, label, kind: "date" });
const text = (key: string, label: string, optional = false): FieldSpec => ({ key, label, kind: "text", optional });
const money = (key: string, label: string): FieldSpec => ({ key, label, kind: "money" });
const signed = (key: string, label: string): FieldSpec => ({ key, label, kind: "signed" });
const quantity = (key: string, label: string): FieldSpec => ({ key, label, kind: "decimal" });
const choice = (key: string, label: string, options: [string, string][]): FieldSpec =>
  ({ key, label, kind: "choice", options: options.map(([value, name]) => ({ value, label: name })) });
const CURRENCY = choice("currency", "Currency", [["SGD", "SGD"], ["USD", "USD"]]);

const TRADE = [
  day("usDate", "Date (US)"), text("ticker", "Ticker"), choice("side", "Side", [["buy", "Buy"], ["sell", "Sell"]]),
  quantity("shares", "Shares"), quantity("price", "Price"), money("amountCents", "Amount"),
  money("commissionCents", "Commission"), money("platformFeeCents", "Platform fee"),
  money("settlementFeeCents", "Settlement fee"), money("otherFeeCents", "Other fees"), money("gstCents", "GST"),
];
const FX = [day("usDate", "Date (US)"), signed("sgdOutCents", "SGD out"), signed("usdInCents", "USD in"), quantity("rate", "Rate")];
const MOVE = [day("date", "Date"), choice("kind", "Kind", [["deposit", "Deposit"], ["withdrawal", "Withdrawal"]]), CURRENCY, signed("amountCents", "Amount")];
const REBATE = [day("date", "Date"), text("type", "Type"), CURRENCY, signed("amountCents", "Amount")];
const DIVIDEND = [day("date", "Date"), text("ticker", "Ticker"), CURRENCY, signed("grossCents", "Gross"), signed("taxCents", "Tax withheld")];
const HOLDING = [text("ticker", "Ticker"), text("name", "Name", true), quantity("shares", "Shares")];
const LINE = [text("label", "Line, as printed"), signed("cents", "Amount")];
const AMOUNT = [signed("cents", "Amount")];

const blank = (fields: FieldSpec[], start: Values): Values =>
  Object.fromEntries(fields.map((f) => [f.key, start[f.key] ?? (f.kind === "text" || f.kind === "decimal" ? "" : null)]));
const pick = (fields: FieldSpec[], item: object): Values =>
  Object.fromEntries(fields.map((f) => [f.key, (item as Values)[f.key] ?? null]));
const numbered = <T extends { seq: number }>(items: T[]) => items.map((item, i) => ({ ...item, seq: i + 1 }));

/** Keeps the time of day when the date is corrected. */
function moved(instant: string, from: string, to: string): string {
  return new Date(Date.parse(instant) + Date.parse(to) - Date.parse(from)).toISOString().replace(".000Z", "Z");
}

interface List<T> {
  id: string;
  title: string;
  columns: [string, boolean?][];
  items: T[];
  fields: FieldSpec[];
  /** What a new row starts with. */
  start: (near: T | undefined) => Values;
  build: (values: Values, base: T | undefined) => T;
  put: (items: T[]) => ParsedTigerStatement;
  cells: (item: T) => ReactNode[];
  name: (item: T, index: number) => string;
  old?: (item: T) => boolean;
  bad?: (item: T) => boolean;
}

export function TigerTables({ statement: s, data, failed, editor }: {
  statement: ParsedTigerStatement; data: ImportPreview; failed: CheckResult[]; editor: Editor | null;
}) {
  const seen = (table: InvestmentTable) => {
    const set = new Set(data.brokerDuplicates.filter((d) => d.table === table).map((d) => d.seq));
    return (item: { seq: number }) => set.has(item.seq);
  };
  const wrong = (check: string) => (item: { seq: number }) => failed.some((c) => c.id === check && c.rowSeq === item.seq);
  const period = s.periodEnd;

  function table<T extends object>(list: List<T>) {
    if (!editor && !list.items.length) return null;
    const fresh = (at: number): Draft => {
      const near = list.items[at] ?? list.items[at - 1];
      return {
        name: "a new row", fields: list.fields, values: blank(list.fields, list.start(near)),
        apply: (v) => list.put(list.items.toSpliced(at, 0, list.build(v, undefined))),
      };
    };
    const rows: EditRow[] = list.items.map((item, at) => {
      const cells = list.cells(item);
      if (list.old?.(item) || list.bad?.(item)) {
        cells[0] = (
          <>
            {cells[0]}
            {list.old?.(item) && <span className="ml-2 text-small text-muted">Already uploaded</span>}
            {list.bad?.(item) && <span className="ml-2 text-small text-warn">Check this row</span>}
          </>
        );
      }
      return {
        key: at, name: list.name(item, at), cells, bad: list.bad?.(item), fields: list.fields, values: pick(list.fields, item),
        apply: (v) => list.put(list.items.toSpliced(at, 1, list.build(v, item))),
        remove: () => list.put(list.items.toSpliced(at, 1)),
        insert: () => fresh(at),
      };
    });
    return (
      <section aria-label={list.title} className="mt-11">
        <h2 className="mb-2 text-body">{list.title}</h2>
        <RowsTable id={list.id} label={list.title} columns={list.columns} rows={rows} editor={editor} add={() => fresh(list.items.length)} />
      </section>
    );
  }

  const trades = table<ParsedTrade>({
    id: "trades", title: "Trades", items: s.trades, fields: TRADE,
    columns: [["Date (US)"], ["Ticker"], ["Side"], ["Shares", true], ["Price", true], ["Amount", true]],
    start: (near) => ({
      usDate: near?.usDate ?? period, side: "buy", commissionCents: 0, platformFeeCents: 0, settlementFeeCents: 0,
      otherFeeCents: 0, gstCents: 0,
    }),
    build: (v, base) => {
      const usDate = String(v.usDate), ticker = String(v.ticker).trim().toUpperCase();
      return {
        seq: 0, settleDate: null, currency: "USD", name: s.trades.find((t) => t.ticker === ticker)?.name ?? ticker,
        ...base, ...(v as Partial<ParsedTrade>), ticker, usDate,
        tradedAt: base ? moved(base.tradedAt, base.usDate, usDate) : `${usDate}T15:00:00Z`,
      } as ParsedTrade;
    },
    put: (items) => ({ ...s, trades: numbered(items) }),
    cells: (t) => [dateLabel(t.usDate), t.ticker, t.side === "buy" ? "Buy" : "Sell", t.shares, price(t.price), amount(t.amountCents)],
    name: (t, i) => `trade ${i + 1}, ${t.ticker}`, old: seen("trades"), bad: wrong("trade-rows"),
  });

  const fx = table<ParsedFx>({
    id: "fx", title: "Currency conversions", items: s.fx, fields: FX,
    columns: [["Date (US)"], ["SGD out", true], ["USD in", true], ["Rate", true]],
    start: (near) => ({ usDate: near?.usDate ?? period }),
    build: (v, base) => {
      const usDate = String(v.usDate), usdInCents = v.usdInCents as number;
      return {
        seq: 0, ...base, ...(v as Partial<ParsedFx>), usDate,
        usdQuantity: base && base.usdInCents === usdInCents ? base.usdQuantity : new Decimal(usdInCents).div(100).toFixed(),
        tradedAt: base ? moved(base.tradedAt, base.usDate, usDate) : `${usDate}T15:00:00Z`,
      } as ParsedFx;
    },
    put: (items) => ({ ...s, fx: numbered(items) }),
    cells: (f) => [dateLabel(f.usDate), amount(f.sgdOutCents), amount(f.usdInCents), rate(f.rate)],
    name: (_, i) => `conversion ${i + 1}`, old: seen("fx"), bad: wrong("fx-rows"),
  });

  const moves = table<ParsedCashMove>({
    id: "moves", title: "Deposits and withdrawals", items: s.cashMoves, fields: MOVE,
    columns: [["Date"], ["Currency"], ["Amount", true]],
    start: (near) => ({ date: near?.date ?? period, kind: "deposit", currency: "SGD" }),
    build: (v, base) => ({ seq: 0, ...base, ...(v as Partial<ParsedCashMove>) }) as ParsedCashMove,
    put: (items) => ({ ...s, cashMoves: numbered(items) }),
    cells: (m) => [dateLabel(m.date), m.currency, amount(m.kind === "deposit" ? m.amountCents : -m.amountCents)],
    name: (_, i) => `deposit or withdrawal ${i + 1}`, old: seen("deposits"),
  });

  const rebates = table<ParsedRebate>({
    id: "rebates", title: "Rebates", items: s.rebates, fields: REBATE,
    columns: [["Date"], ["Type"], ["Currency"], ["Amount", true]],
    start: (near) => ({ date: near?.date ?? period, type: near?.type ?? "Order Rebate", currency: "USD" }),
    build: (v, base) => ({ seq: 0, ...base, ...(v as Partial<ParsedRebate>) }) as ParsedRebate,
    put: (items) => ({ ...s, rebates: numbered(items) }),
    cells: (r) => [dateLabel(r.date), r.type, r.currency, amount(r.amountCents)],
    name: (_, i) => `rebate ${i + 1}`, old: seen("rebates"),
  });

  const dividends = table<ParsedDividend>({
    id: "dividends", title: "Dividends", items: s.dividends, fields: DIVIDEND,
    columns: [["Date"], ["Ticker"], ["Gross", true], ["Tax", true], ["Net", true]],
    start: (near) => ({ date: near?.date ?? period, currency: "USD", taxCents: 0 }),
    build: (v, base) => ({
      seq: 0, ...base, ...(v as Partial<ParsedDividend>), ticker: String(v.ticker).trim().toUpperCase(),
      netCents: (v.grossCents as number) - (v.taxCents as number),
    }) as ParsedDividend,
    put: (items) => ({ ...s, dividends: numbered(items) }),
    cells: (d) => [dateLabel(d.date), d.ticker, amount(d.grossCents), amount(d.taxCents), amount(d.netCents)],
    name: (d, i) => `dividend ${i + 1}, ${d.ticker}`, old: seen("dividends"),
  });

  const holdings = table<ParsedHolding>({
    id: "holdings", title: "Holdings", items: s.holdings, fields: HOLDING,
    columns: [["Ticker"], ["Name"], ["Shares", true]],
    start: () => ({}),
    build: (v, base) => ({
      currency: "USD", ...base, ticker: String(v.ticker).trim().toUpperCase(), name: String(v.name ?? ""), shares: String(v.shares),
    }),
    put: (items) => ({ ...s, holdings: items }),
    cells: (h) => [h.ticker, h.name, h.shares],
    name: (h) => `the holding of ${h.ticker}`, bad: (h) => failed.some((c) => c.id === `shares-${h.ticker}`),
  });

  const cash = s.cash.map((report, c) => {
    const title = `Cash in ${report.currency}`;
    const put = (change: Partial<ParsedCashReport>): ParsedTigerStatement =>
      ({ ...s, cash: s.cash.map((r, i) => (i === c ? { ...r, ...change } : r)) });
    const fresh = (at: number): Draft => ({
      name: "a new row", fields: LINE, values: blank(LINE, {}),
      apply: (v) => put({ lines: report.lines.toSpliced(at, 0, { label: String(v.label).trim(), cents: v.cents as number }) }),
    });
    const end = (key: "startingCents" | "endingCents", label: string): EditRow => ({
      key, name: `${label.toLowerCase()} in ${report.currency}`, cells: [label, amount(report[key])], fields: AMOUNT,
      values: { cents: report[key] }, apply: (v) => put({ [key]: v.cents as number }),
    });
    return (
      <section key={report.currency} aria-label={title} className="mt-11">
        <h2 className="mb-2 text-body">{title}</h2>
        <RowsTable id={`cash-${c}`} label={title} columns={[["Line"], ["Amount", true]]} editor={editor}
          add={() => fresh(report.lines.length)}
          rows={[
            end("startingCents", "Starting cash"),
            ...report.lines.map((line, at): EditRow => ({
              key: at, name: `the line ${line.label} in ${report.currency}`, cells: [line.label, amount(line.cents)], fields: LINE,
              values: { label: line.label, cents: line.cents },
              apply: (v) => put({ lines: report.lines.toSpliced(at, 1, { label: String(v.label).trim(), cents: v.cents as number }) }),
              remove: () => put({ lines: report.lines.toSpliced(at, 1) }),
              insert: () => fresh(at),
            })),
            end("endingCents", "Ending cash"),
          ]} />
      </section>
    );
  });

  return (
    <>
      {trades}{fx}{moves}{rebates}{dividends}{holdings}{cash}
      {s.unknownSections.map((u, i) => (
        <section key={i} aria-label={u.title} className="mt-11">
          <h2 className="text-body">{u.title}</h2>
          <p className="text-warn">This section was not read. It is shown as printed, on page {u.page}.</p>
          <pre className="mt-2 overflow-x-auto font-mono text-small">{u.text}</pre>
        </section>
      ))}
    </>
  );
}
