"use client";
import { useState } from "react";
import { Amount, Button, CategoryIcon, Checkbox, cx, EmptyState, ErrorState } from "@/components/ui";
import { amount, classLabel, dateLabel, dayLabel, money } from "@/lib/client/format";
import { useAccounts, useCategories, useTransactions } from "@/lib/client/queries";
import type { Account, Category, Transaction, TxFilter } from "@/shared/types";
import { accountLabel, Loading } from "./parts";

export interface RowsProps {
  rows: Transaction[];
  categories: Category[];
  accounts: Account[];
  onOpen: (tx: Transaction) => void;
  /** Dates carry the year when the rows can come from more than one. */
  withYear?: boolean;
  /** Show what each row adds to the number behind the list, where that is not its bank amount. */
  counted?: boolean;
  /** Ids ticked; giving it shows a checkbox per row, and a press on the row ticks it. */
  selected?: ReadonlySet<number>;
  onToggle?: (id: number) => void;
}

/** Whether a filter is that of a number, so rows show their part of it. */
export const countsParts = (filter: TxFilter) => filter.counts !== undefined || filter.categoryId !== undefined;

export function accountName(accounts: Account[], id: number): string {
  const account = accounts.find((a) => a.id === id);
  if (!account) return "";
  const twin = accounts.some((a) => a.id !== id && a.bank === account.bank);
  return twin ? accountLabel(account) : account.bank;
}

/** The rows themselves. They fold into two lines when their box is narrow, so they fit a side panel too. */
export function TransactionRows({ rows, categories, accounts, onOpen, withYear, counted, selected, onToggle }: RowsProps) {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return (
    <ul className="@container">
      {rows.map((tx) => {
        const category = tx.categoryId === null || tx.status === "unreviewed" ? null : byId.get(tx.categoryId) ?? null;
        const label = classLabel(tx, (id) => byId.get(id)?.name ?? "");
        const account = accountName(accounts, tx.accountId);
        const date = withYear ? dateLabel(tx.date) : dayLabel(tx.date);
        const currency = accounts.find((a) => a.id === tx.accountId)?.currency ?? "SGD";
        // Other currencies are never added up, so they keep their bank amount.
        const part = counted && currency === "SGD" && Math.abs(tx.countedCents) !== tx.amountCents;
        const picked = selected?.has(tx.id) ?? false;
        return (
          <li key={tx.id} className={cx("flex items-center gap-2 border-t border-hairline first:border-t-0", picked && "bg-selected")}>
            {selected && (
              <Checkbox hideLabel label={`Select ${tx.merchantName}, ${date}, ${money(tx.amountCents, currency)}`}
                checked={picked} onChange={() => onToggle?.(tx.id)} className="pl-1" />
            )}
            <button type="button" onClick={() => (selected ? onToggle?.(tx.id) : onOpen(tx))}
              className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-sm py-1.75 text-left hover:bg-hover @xl:grid-cols-[auto_minmax(0,1fr)_6.5rem_6.5rem_7rem]">
              <CategoryIcon category={category} treatment={tx.status === "unreviewed" ? undefined : tx.treatment} />
              <span className="min-w-0 leading-tight">
                <span className="block truncate">{tx.merchantName}</span>
                <span className="block truncate text-small text-muted">
                  {label}<span className="@xl:hidden">, {date}, {account}</span>
                </span>
              </span>
              <span className="hidden text-muted @xl:block">{date}</span>
              <span className="hidden truncate text-muted @xl:block">{account}</span>
              <span className="text-right leading-tight">
                <Amount cents={part ? Math.abs(tx.countedCents) : tx.amountCents} direction={part && tx.countedCents === 0 ? undefined : tx.direction}
                  currency={currency === "SGD" ? undefined : currency}
                  className={cx("font-medium", tx.direction === "in" && "text-money-in")} />
                {part && <span className="block text-small text-muted">of {amount(tx.amountCents)}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const PAGE = 200;

/** The transactions behind a filter, for the dashboard's side panel. */
export function TransactionList({ filter, onOpen }: { filter: TxFilter; onOpen: (tx: Transaction) => void }) {
  const [limit, setLimit] = useState(PAGE);
  const list = useTransactions(filter, { limit });
  const categories = useCategories();
  const accounts = useAccounts();
  const error = list.error ?? categories.error ?? accounts.error;
  if (error) {
    return <ErrorState message={error} onRetry={() => { list.refresh(); categories.refresh(); accounts.refresh(); }} />;
  }
  if (!list.data || !categories.data || !accounts.data) return <Loading rows={6} />;
  if (!list.data.total) return <EmptyState compact title="No transactions here." />;
  return (
    <>
      <TransactionRows rows={list.data.rows} categories={categories.data} accounts={accounts.data} onOpen={onOpen}
        counted={countsParts(filter)}
        withYear={filter.from?.slice(0, 4) !== filter.to?.slice(0, 4) || !filter.from} />
      {list.data.total > list.data.rows.length && (
        <Button variant="link" busy={list.refreshing} onClick={() => setLimit(limit + PAGE)} className="mt-3">
          Show more ({list.data.total - list.data.rows.length} left)
        </Button>
      )}
    </>
  );
}
