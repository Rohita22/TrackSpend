"use client";
/** The five tables. Totals come first, and each currency has its own table, so none are ever added together. */
import type { ReactNode } from "react";
import { Button, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { amount, dateLabel, dayLabel, singaporeTime } from "@/lib/client/format";
import type {
  DepositRow, DividendRow, FxRow, InvestmentsData, InvestmentTable, RebateRow, TradeRow, Transaction,
} from "@/shared/types";
import { price, rate, shares, sum } from "./format";

export interface Records {
  trades: TradeRow[]; deposits: DepositRow[]; rebates: RebateRow[]; fx: FxRow[]; dividends: DividendRow[];
}

export interface TableActions {
  color: (ticker: string) => string;
  onEdit: (table: InvestmentTable, id: number) => void;
  onMatch: (deposit: DepositRow) => void;
  onTicker: (rebate: RebateRow) => void;
  onBankRow: (txId: number) => void;
  /** Bank rows behind the matched deposits, to name them. */
  bankRows: ReadonlyMap<number, Transaction>;
}

export const Dot = ({ color }: { color: string }) =>
  <i aria-hidden className="mr-1.5 inline-block size-2.5 rounded-[3px]" style={{ background: color }} />;

const byCurrency = <T extends { currency: string }>(rows: T[]) =>
  [...new Set(rows.map((r) => r.currency))].sort().reverse().map((currency) => [currency, rows.filter((r) => r.currency === currency)] as const);
const newest = <T extends { id: number }>(rows: T[], when: (r: T) => string) =>
  [...rows].sort((a, b) => when(b).localeCompare(when(a)) || b.id - a.id);

export function hasRows(records: Records, table: InvestmentTable) {
  return records[table].length > 0;
}

export function RecordTable({ table, records, actions, action }: {
  table: InvestmentTable; records: Records; actions: TableActions; action?: ReactNode;
}) {
  if (!records[table].length) {
    return (
      <>
        {action && <div className="flex justify-end">{action}</div>}
        <p className="py-6 text-muted">Nothing here yet.</p>
      </>
    );
  }
  const head = (unit: string, index: number) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-muted">{unit}</p>
      {index === 0 && action}
    </div>
  );
  const edit = (id: number, label: string) => (
    <Button variant="link" onClick={() => actions.onEdit(table, id)} aria-label={`Edit ${label}`}>{label}</Button>
  );
  const ticker = (name: string) => <><Dot color={actions.color(name)} /><b>{name}</b></>;

  if (table === "fx") {
    const rows = newest(records.fx, (r) => r.tradedAt);
    return (
      <>
        {head("SGD to USD", 0)}
        <Table label="Currency conversions">
          <THead><Th>Date</Th><Th num>SGD out</Th><Th num>USD in</Th><Th num>SGD per USD</Th></THead>
          <TBody>
            <Tr total>
              <Td>Total</Td><Td num>{amount(sum(rows, (r) => r.sgdOutCents))}</Td>
              <Td num>{amount(sum(rows, (r) => r.usdInCents))}</Td><Td />
            </Tr>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td>{edit(r.id, dateLabel(singaporeTime(r.tradedAt).date))}</Td><Td num>{amount(r.sgdOutCents)}</Td>
                <Td num>{amount(r.usdInCents)}</Td><Td num>{rate(r.rate)}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      </>
    );
  }

  return (
    <div className="space-y-7">
      {table === "trades" && byCurrency(records.trades).map(([currency, list], i) => {
        const rows = newest(list, (r) => r.tradedAt);
        const sells = rows.some((r) => r.side === "sell");
        const other = rows.some((r) => r.otherFeeCents !== 0);
        const signed = (value: (r: TradeRow) => number) => sum(rows, (r) => (r.side === "buy" ? value(r) : -value(r)));
        const fees = (value: (r: TradeRow) => number) => amount(sum(rows, value));
        return (
          <div key={currency}>
            {head(`${currency}. Times are Singapore time.${sells ? " Sales are taken off the shares, amount and total cost." : ""}`, i)}
            <Table label={`Trades in ${currency}`}>
              <THead>
                <Th>Date</Th><Th>Ticker</Th><Th>Side</Th><Th num>Shares</Th><Th num>Price</Th><Th num>Amount</Th>
                <Th num>Commission</Th><Th num>Platform</Th><Th num>Settlement</Th>{other && <Th num>Other</Th>}
                <Th num>GST</Th><Th num>Total fees</Th><Th num>Total cost</Th>
              </THead>
              <TBody>
                <Tr total>
                  <Td>Total</Td><Td /><Td /><Td num>{shares(rows)}</Td><Td /><Td num>{amount(signed((r) => r.amountCents))}</Td>
                  <Td num>{fees((r) => r.commissionCents)}</Td><Td num>{fees((r) => r.platformFeeCents)}</Td>
                  <Td num>{fees((r) => r.settlementFeeCents)}</Td>{other && <Td num>{fees((r) => r.otherFeeCents)}</Td>}
                  <Td num>{fees((r) => r.gstCents)}</Td><Td num>{fees((r) => r.totalFeesCents)}</Td>
                  <Td num>{amount(signed((r) => r.totalCostCents))}</Td>
                </Tr>
                {rows.map((r) => {
                  const at = singaporeTime(r.tradedAt);
                  return (
                    <Tr key={r.id}>
                      <Td>{edit(r.id, dateLabel(at.date))}<span className="ml-2 text-small text-muted">{at.time}</span></Td>
                      <Td>{ticker(r.ticker)}</Td><Td>{r.side === "buy" ? "Buy" : "Sell"}</Td><Td num>{r.shares}</Td>
                      <Td num>{price(r.price)}</Td><Td num>{amount(r.amountCents)}</Td><Td num>{amount(r.commissionCents)}</Td>
                      <Td num>{amount(r.platformFeeCents)}</Td><Td num>{amount(r.settlementFeeCents)}</Td>
                      {other && <Td num>{amount(r.otherFeeCents)}</Td>}
                      <Td num>{amount(r.gstCents)}</Td><Td num>{amount(r.totalFeesCents)}</Td><Td num>{amount(r.totalCostCents)}</Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </div>
        );
      })}

      {table === "deposits" && byCurrency(records.deposits).map(([currency, list], i) => {
        const rows = newest(list, (r) => r.date);
        return (
          <div key={currency}>
            {head(currency, i)}
            <Table label={`Deposits in ${currency}`}>
              <THead><Th>Date</Th><Th num>Amount</Th><Th>Bank transfer</Th></THead>
              <TBody>
                <Tr total><Td>Total</Td><Td num>{amount(sum(rows, (r) => r.amountCents))}</Td><Td /></Tr>
                {rows.map((r) => {
                  const bank = r.match.txId === null ? undefined : actions.bankRows.get(r.match.txId);
                  return (
                    <Tr key={r.id}>
                      <Td>{edit(r.id, dateLabel(r.date))}{r.amountCents < 0 && <span className="ml-2 text-small text-muted">Withdrawal</span>}</Td>
                      <Td num>{amount(r.amountCents)}</Td>
                      <Td>
                        {r.match.status === "matched" && r.match.txId !== null ? (
                          <span className="inline-flex items-center gap-3">
                            <Button variant="link" onClick={() => actions.onBankRow(r.match.txId!)}>
                              {bank ? `Matched, ${dayLabel(bank.date)}` : "Matched"}
                            </Button>
                            <Button variant="quiet" className="min-h-0!" onClick={() => actions.onMatch(r)} aria-label={`Change the match of ${dateLabel(r.date)}`}>Change</Button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-3">
                            <span className="text-warn">No match</span>
                            <Button variant="link" onClick={() => actions.onMatch(r)} aria-label={`Choose a bank transfer for ${dateLabel(r.date)}`}>Choose</Button>
                          </span>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </div>
        );
      })}

      {table === "rebates" && byCurrency(records.rebates).map(([currency, list], i) => {
        const rows = newest(list, (r) => r.date);
        return (
          <div key={currency}>
            {head(currency, i)}
            <Table label={`Rebates in ${currency}`}>
              <THead><Th>Date</Th><Th>Type</Th><Th>For trade</Th><Th num>Amount</Th></THead>
              <TBody>
                <Tr total><Td>Total</Td><Td /><Td /><Td num>{amount(sum(rows, (r) => r.amountCents))}</Td></Tr>
                {rows.map((r) => (
                  <Tr key={r.id}>
                    <Td>{edit(r.id, dateLabel(r.date))}</Td><Td>{r.type}</Td>
                    <Td>
                      <span className="inline-flex items-center gap-3">
                        {r.ticker ? <span>{ticker(r.ticker)}</span>
                          : r.suggestedTicker ? <span className="text-muted">Maybe {r.suggestedTicker}</span> : <span className="text-muted">None</span>}
                        <Button variant="link" onClick={() => actions.onTicker(r)}
                          aria-label={`${r.ticker ? "Change" : "Choose"} the trade of the ${dateLabel(r.date)} rebate`}>
                          {r.ticker ? "Change" : "Choose"}
                        </Button>
                      </span>
                    </Td>
                    <Td num>{amount(r.amountCents)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        );
      })}

      {table === "dividends" && byCurrency(records.dividends).map(([currency, list], i) => {
        const rows = newest(list, (r) => r.date);
        return (
          <div key={currency}>
            {head(currency, i)}
            <Table label={`Dividends in ${currency}`}>
              <THead><Th>Date</Th><Th>Ticker</Th><Th num>Gross</Th><Th num>Tax withheld</Th><Th num>Net</Th></THead>
              <TBody>
                <Tr total>
                  <Td>Total</Td><Td /><Td num>{amount(sum(rows, (r) => r.grossCents))}</Td>
                  <Td num>{amount(sum(rows, (r) => r.taxCents))}</Td><Td num>{amount(sum(rows, (r) => r.netCents))}</Td>
                </Tr>
                {rows.map((r) => (
                  <Tr key={r.id}>
                    <Td>{edit(r.id, dateLabel(r.date))}</Td><Td>{ticker(r.ticker)}</Td><Td num>{amount(r.grossCents)}</Td>
                    <Td num>{amount(r.taxCents)}</Td><Td num>{amount(r.netCents)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        );
      })}
    </div>
  );
}

export const allRecords = (data: InvestmentsData): Records =>
  ({ trades: data.trades, deposits: data.deposits, rebates: data.rebates, fx: data.fx, dividends: data.dividends });
export const noRecords: Records = { trades: [], deposits: [], rebates: [], fx: [], dividends: [] };
