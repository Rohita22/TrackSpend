"use client";
import { useState } from "react";
import { PageHeader, useAppActions } from "@/components/shell";
import { Button, EmptyState, ErrorState, SidePanel, Table, TabPanel, Tabs, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { TransactionDetails } from "@/components/transactions";
import { Loading } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { amount, money } from "@/lib/client/format";
import { useInvestments } from "@/lib/client/queries";
import { useLoad } from "@/lib/client/useLoad";
import type { DepositRow, InvestmentsData, InvestmentTable, RebateRow } from "@/shared/types";
import { MatchDialog, TickerDialog } from "./Choosers";
import { CHARTS, InvestmentChart, type ChartId } from "./Charts";
import { NOUN, sum, tickerColors } from "./format";
import { RecordDialog } from "./RecordDialog";
import { allRecords, Dot, hasRows, RecordTable, type Records, type TableActions } from "./RecordTable";
import Decimal from "decimal.js";

const TABLES: { value: InvestmentTable; label: string }[] = [
  { value: "trades", label: "Trades" }, { value: "deposits", label: "Deposits" }, { value: "rebates", label: "Rebates" },
  { value: "fx", label: "Currency conversions" }, { value: "dividends", label: "Dividends" },
];

export function InvestmentsScreen() {
  const investments = useInvestments();
  const { data, error, refresh } = investments;
  return (
    <>
      <PageHeader title="Investments" />
      {error ? <ErrorState message={error} onRetry={refresh} /> : data ? <Page data={data} /> : <Loading rows={10} />}
    </>
  );
}

interface Editing { table: InvestmentTable; id: number | null }

function Page({ data }: { data: InvestmentsData }) {
  const { openUpload } = useAppActions();
  const [chart, setChart] = useState<ChartId>("invested");
  const [table, setTable] = useState<InvestmentTable>("trades");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [matching, setMatching] = useState<DepositRow | null>(null);
  const [ticking, setTicking] = useState<RebateRow | null>(null);
  const [txId, setTxId] = useState<number | null>(null);
  const [behind, setBehind] = useState<{ title: string; records: Records } | null>(null);
  const matched = useLoad(data.deposits.length ? "investment rows" : null, (s) =>
    api.listTransactions({ treatment: "investment" }, { limit: 10000 }, s));

  const color = tickerColors(data);
  const records = allRecords(data);
  const empty = !Object.values(records).some((list) => list.length);
  const actions: TableActions = {
    color, bankRows: new Map((matched.data?.rows ?? []).map((t) => [t.id, t])),
    onEdit: (name, id) => setEditing({ table: name, id }),
    onMatch: setMatching, onTicker: setTicking, onBankRow: setTxId,
  };
  const tickers = [...new Set(data.trades.map((t) => t.ticker))].sort();
  const editedRow = editing?.id == null ? null : records[editing.table].find((r) => r.id === editing.id) ?? null;

  const dialogs = (
    <>
      {editing && <RecordDialog key={`${editing.table} ${editing.id}`} table={editing.table} row={editedRow} onClose={() => setEditing(null)} />}
      {matching && <MatchDialog deposit={matching} onClose={() => setMatching(null)} />}
      {ticking && <TickerDialog rebate={ticking} tickers={tickers} onClose={() => setTicking(null)} />}
    </>
  );

  if (empty) {
    return (
      <>
        <EmptyState title="Your investments will be here"
          action={<div className="flex flex-wrap items-center justify-center gap-5">
            <Button variant="primary" onClick={() => openUpload()}>Upload</Button>
            <Button variant="link" onClick={() => setEditing({ table: "trades", id: null })}>Add a trade by hand</Button>
          </div>}>
          Upload a Tiger Brokers statement to see your trades, deposits, rebates and conversions.
        </EmptyState>
        {dialogs}
      </>
    );
  }

  return (
    <>
      <Summary data={data} />
      {data.oversoldTickers.length > 0 && (
        <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-1">
          {data.oversoldTickers.join(", ")}: more shares sold than recorded. An earlier Tiger statement may be missing.
          <Button variant="link" onClick={() => openUpload()}>Upload</Button>
        </p>
      )}
      <TickerTable data={data} color={color} onOpen={(ticker) => setBehind({
        title: `${ticker} trades`, records: { ...records, trades: data.trades.filter((t) => t.ticker === ticker), deposits: [], rebates: [], fx: [], dividends: data.dividends.filter((d) => d.ticker === ticker) },
      })} />

      <section aria-label="Charts" className="mt-11">
        <Tabs id="inv-chart" label="Charts" tabs={CHARTS} value={chart} onChange={setChart} />
        <TabPanel id="inv-chart" value={chart}>
          <InvestmentChart chart={chart} data={data} color={color} onOpen={(title, found) => setBehind({ title, records: found })} />
        </TabPanel>
      </section>

      <section aria-label="Records" className="mt-11">
        <Tabs id="inv-table" label="Records" tabs={TABLES} value={table} onChange={setTable} />
        <TabPanel id="inv-table" value={table}>
          <RecordTable table={table} records={records} actions={actions} action={
            <Button variant="link" onClick={() => setEditing({ table, id: null })}>Add a {NOUN[table]}</Button>
          } />
        </TabPanel>
      </section>

      <SidePanel open={behind !== null} onClose={() => setBehind(null)} title={behind?.title ?? ""}>
        {behind && (
          <div className="space-y-6">
            {TABLES.filter((t) => hasRows(behind.records, t.value)).map((t) => (
              <section key={t.value} aria-label={t.label}>
                <h3 className="mb-1 font-semibold">{t.label}</h3>
                {/* Kept in step with later edits. */}
                <RecordTable table={t.value} actions={actions}
                  records={{ ...behind.records, [t.value]: records[t.value].filter((r) => behind.records[t.value].some((x) => x.id === r.id)) }} />
              </section>
            ))}
            {dialogs}
            {txId !== null && <TransactionDetails txId={txId} onClose={() => setTxId(null)} />}
          </div>
        )}
      </SidePanel>
      {!behind && dialogs}
      {!behind && txId !== null && <TransactionDetails txId={txId} onClose={() => setTxId(null)} />}
    </>
  );
}

function Summary({ data }: { data: InvestmentsData }) {
  const [all, setAll] = useState(false);
  const s = data.summary;
  const figures = [
    { label: "Total deposited", value: money(s.depositedSgdCents), first: true },
    { label: "SGD converted to USD", value: money(s.convertedSgdCents), note: `${money(s.convertedUsdCents, "USD")} received` },
    { label: "SGD cash left", value: money(s.sgdCashLeftCents), first: true },
    { label: "Total rebates", value: money(s.rebatesUsdCents, "USD") },
    { label: "Total fees paid", value: money(s.feesUsdCents, "USD"), first: true },
    { label: "Net fees after rebates", value: money(s.netFeesUsdCents, "USD"), note: s.netFeesUsdCents < 0 ? "Rebates were higher than fees" : undefined },
    { label: "Total dividends", value: money(s.dividendsUsdCents, "USD"), first: true },
  ];
  return (
    <section aria-label="Summary">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-4">
        {figures.filter((f) => all || f.first).map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-small text-muted">{f.label}</dt>
            <dd className="text-stat font-semibold wrap-anywhere">{f.value}</dd>
            {all && f.note && <dd className="text-small text-muted">{f.note}</dd>}
          </div>
        ))}
      </dl>
      <Button variant="link" className="mt-2 text-small" aria-expanded={all} onClick={() => setAll(!all)}>
        {all ? "Show fewer" : `Show all ${figures.length}`}
      </Button>
    </section>
  );
}

function TickerTable({ data, color, onOpen }: { data: InvestmentsData; color: (t: string) => string; onOpen: (t: string) => void }) {
  const rows = data.tickers;
  if (!rows.length) return null;
  const shares = rows.reduce((total, r) => total.plus(r.shares), new Decimal(0)).toString();
  return (
    <section aria-label="Per ticker" className="mt-11">
      <Table label="Per ticker">
        <THead>
          <Th>Ticker</Th><Th num>Shares</Th><Th num>Avg price</Th><Th num>Invested</Th><Th num>Fees</Th>
          <Th num>Dividends</Th><Th num>Buys</Th><Th num>% of portfolio</Th>
        </THead>
        <TBody>
          <Tr total>
            <Td>Total</Td><Td num>{shares}</Td><Td /><Td num>{amount(sum(rows, (r) => r.investedCents))}</Td>
            <Td num>{amount(sum(rows, (r) => r.feesCents))}</Td><Td num>{amount(sum(rows, (r) => r.dividendsCents))}</Td>
            <Td num>{sum(rows, (r) => r.buys)}</Td><Td num>{sum(rows, (r) => r.investedCents) > 0 ? "100.0" : "0.0"}</Td>
          </Tr>
          {rows.map((r) => (
            <Tr key={r.ticker}>
              <Td><Dot color={color(r.ticker)} /><Button variant="link" className="font-semibold" onClick={() => onOpen(r.ticker)}>{r.ticker}</Button></Td>
              <Td num>{r.shares}</Td><Td num>{r.avgPrice}</Td><Td num>{amount(r.investedCents)}</Td><Td num>{amount(r.feesCents)}</Td>
              <Td num>{amount(r.dividendsCents)}</Td><Td num>{r.buys}</Td><Td num>{r.percent.toFixed(1)}</Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <p className="mt-3 text-small text-muted">In USD. Average price leaves out fees.</p>
    </section>
  );
}
