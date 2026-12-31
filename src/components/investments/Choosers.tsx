"use client";
/** Picking the bank transfer of a deposit, and the ticker of a rebate. */
import { useState } from "react";
import { Button, Dialog, Dropdown, Field, toast } from "@/components/ui";
import { accountName } from "@/components/transactions";
import { Loading, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { dateLabel, money } from "@/lib/client/format";
import { useAccounts } from "@/lib/client/queries";
import { useLoad } from "@/lib/client/useLoad";
import { addDays } from "@/components/ui/format";
import type { DepositRow, RebateRow } from "@/shared/types";

export function MatchDialog({ deposit, onClose }: { deposit: DepositRow; onClose: () => void }) {
  const accounts = useAccounts();
  const save = useSave();
  const direction = deposit.amountCents > 0 ? "out" : "in";
  const size = Math.abs(deposit.amountCents);
  // Transfers of the same amount, and other money moved to the broker around that date.
  const found = useLoad(`match ${deposit.id}`, async (s) => {
    const [same, near] = await Promise.all([
      api.listTransactions({ direction, minCents: size, maxCents: size }, { limit: 100 }, s),
      api.listTransactions({ direction, treatment: "investment", from: addDays(deposit.date, -7), to: addDays(deposit.date, 7) }, { limit: 100 }, s),
    ]);
    return [...new Map([...same.rows, ...near.rows].map((t) => [t.id, t])).values()];
  });
  // Only accounts in the deposit's own currency.
  const rows = found.data?.filter((t) => accounts.data?.find((a) => a.id === t.accountId)?.currency === deposit.currency);
  const choose = async (txId: number | null) => {
    if (await save.run(() => api.matchDeposit(deposit.id, txId))) {
      toast(txId === null ? "Left without a match." : "Matched.");
      onClose();
    }
  };
  return (
    <Dialog open onClose={onClose} size="small" title="Which bank transfer is it?"
      footer={<>
        <Button variant="quiet" className="mr-auto" busy={save.busy} onClick={() => void choose(null)}>Leave without a match</Button>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
      </>}>
      <p className="mb-2 text-muted">{deposit.amountCents > 0 ? "Deposit" : "Withdrawal"} of {money(size, deposit.currency)} on {dateLabel(deposit.date)}</p>
      <Problem text={save.error ?? found.error} className="mb-2" />
      {!rows || !accounts.data ? <Loading rows={3} /> : !rows.length ? <p>No bank transfer fits. Upload the statement of the account it left.</p> : (
        <ul>
          {rows.map((t) => (
            <li key={t.id} className="border-t border-hairline first:border-t-0">
              <button type="button" onClick={() => void choose(t.id)} aria-pressed={t.id === deposit.match.txId}
                className="flex w-full items-center justify-between gap-3 rounded-sm px-2 py-2 text-left hover:bg-hover aria-pressed:bg-selected">
                <span>{t.merchantName}<span className="block text-small text-muted">{dateLabel(t.date)}, {accountName(accounts.data ?? [], t.accountId)}</span></span>
                <span className="font-medium">{money(t.amountCents, deposit.currency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

export function TickerDialog({ rebate, tickers, onClose }: { rebate: RebateRow; tickers: string[]; onClose: () => void }) {
  const [ticker, setTicker] = useState(rebate.ticker ?? rebate.suggestedTicker ?? "");
  const save = useSave();
  const submit = async () => {
    if (await save.run(() => api.editInvestment("rebates", rebate.id, { ticker: ticker || null }))) {
      toast(ticker ? `Filed the rebate under ${ticker}.` : "Removed the ticker.");
      onClose();
    }
  };
  return (
    <Dialog open onClose={onClose} size="small" title="Which trade is this rebate for?"
      footer={<>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.busy} onClick={() => void submit()}>Save</Button>
      </>}>
      <p className="mb-3 text-muted">{rebate.type} of {money(rebate.amountCents, rebate.currency)} on {dateLabel(rebate.date)}</p>
      <Field label="Ticker" htmlFor="rebate-ticker">
        <Dropdown id="rebate-ticker" label="Ticker" className="w-full" value={ticker} onChange={setTicker}
          options={[{ value: "", label: "None" }, ...tickers.map((t) => ({ value: t, label: t, hint: t === rebate.suggestedTicker ? "Suggested" : undefined }))]} />
      </Field>
      <Problem text={save.error} className="mt-3" />
    </Dialog>
  );
}
