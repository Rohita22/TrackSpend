"use client";
import { Fragment, useState } from "react";
import { AmountField, Button, CategoryIcon, Icon, IconButton, SearchField } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dateLabel, money } from "@/lib/client/format";
import { useLoad } from "@/lib/client/useLoad";
import type { Account, Category, Transaction } from "@/shared/types";
import { MoreRow, PaidLine, startsBefore, usePaybackList } from "./PaidLine";
import { Loading, Problem, useSave } from "./parts";

/** `expense` is kept when picked from the search, so its name shows at once. */
interface Link { expenseTxId: number; amountCents: number | null; expense?: Transaction }

/** Money received as a payback, and the expenses it covers. Only the user links them. */
export function PaybackEditor({ tx, categories, accounts, currency, onSaved }: {
  tx: Transaction; categories: Category[]; accounts: Account[]; currency: string; onSaved: () => void;
}) {
  const own = tx.paybacks.filter((l) => l.paybackTxId === tx.id);
  const [links, setLinks] = useState<Link[]>(() => own.map((l) => ({ expenseTxId: l.expenseTxId, amountCents: l.amountCents })));
  const [q, setQ] = useState("");
  const [dirty, setDirty] = useState(tx.treatment !== "payback");
  const found = usePaybackList(tx, q);
  // Names of the linked expenses stay while the search shows other ones.
  const linked = useLoad(links.length ? `linked ${links.map((l) => l.expenseTxId).join()}` : null,
    (signal) => Promise.all(links.map((l) => api.getTransaction(l.expenseTxId, signal))));
  const save = useSave();

  const left = tx.amountCents - links.reduce((sum, l) => sum + (l.amountCents ?? 0), 0);
  const change = (next: Link[]) => { setLinks(next); setDirty(true); save.setError(null); };
  const submit = async () => {
    if (left < 0 || links.some((l) => !l.amountCents)) {
      return save.setError("Each linked amount must be above zero, and together no more than what was received.");
    }
    const paybackLinks = links.map((l) => ({ expenseTxId: l.expenseTxId, amountCents: l.amountCents! }));
    if (await save.run(() => api.editTransaction(tx.id, { treatment: "payback", paybackLinks }))) {
      setDirty(false);
      onSaved();
    }
  };
  const colour = (row: Transaction) => categories.find((c) => c.id === row.categoryId) ?? null;
  // Money in one currency never pays back an expense in another.
  const open = found.rows?.filter((c) => !links.some((l) => l.expenseTxId === c.tx.id)
    && accounts.find((a) => a.id === c.tx.accountId)?.currency === currency) ?? [];

  return (
    <section aria-label="Payback" className="space-y-2">
      <h3 className="font-semibold">Pays back</h3>
      {links.map((link) => {
        const expense = linked.data?.find((t) => t.id === link.expenseTxId) ?? link.expense;
        const name = expense?.merchantName ?? "Expense";
        return (
          <div key={link.expenseTxId} className="flex items-start gap-2">
            <p className="min-w-0 flex-1 leading-tight">
              <span className="block truncate">{name}</span>
              <span className="text-small text-muted">{expense && `${dateLabel(expense.date)}, ${money(expense.amountCents, currency)}`}</span>
            </p>
            <AmountField hideLabel label={`Paid back for ${name}`} value={link.amountCents} className="w-24 flex-none"
              onChange={(amountCents) => change(links.map((l) => (l === link ? { ...l, amountCents } : l)))} />
            <IconButton icon="close" label={`Unlink ${name}`} onClick={() => change(links.filter((l) => l !== link))} />
          </div>
        );
      })}
      <p role="status" className={left === 0 ? "text-small text-ok" : "text-small text-warn"}>
        {left === 0 ? <><Icon name="tick" className="mr-1.5" />Fully linked</>
          : left > 0 ? `${money(left, currency)} not linked yet` : `${money(-left, currency)} more than was received`}
      </p>
      {left > 0 && (
        <>
          <SearchField label="Search expenses" value={q} onChange={setQ} />
          {found.error ? <Problem text={found.error} /> : !found.rows ? <Loading rows={3} /> : (
            <ul ref={found.list} className="relative max-h-72 overflow-y-auto [overflow-anchor:none]">
              {found.showLater && <MoreRow onClick={found.showLater}>Show later</MoreRow>}
              {open.map(({ tx: row, availableCents }, i) => (
                <Fragment key={row.id}>
                {startsBefore(open, i, tx.date) && <PaidLine date={tx.date} />}
                <li className="border-t border-hairline first:border-t-0">
                  <button type="button" className="flex w-full items-center gap-2.5 rounded-sm py-1.5 text-left hover:bg-hover"
                    onClick={() => change([...links, { expenseTxId: row.id, amountCents: Math.min(left, availableCents), expense: row }])}>
                    <CategoryIcon category={colour(row)} treatment={row.treatment} size={24} />
                    <span className="min-w-0 flex-1 truncate">{row.merchantName}<span className="ml-2 text-small text-muted">{dateLabel(row.date)}</span></span>
                    <span>{money(availableCents, currency)}</span>
                  </button>
                </li>
                </Fragment>
              ))}
              {found.showEarlier && <MoreRow onClick={found.showEarlier}>Show earlier</MoreRow>}
              {!open.length && <li className="py-2 text-muted">No expense matches.</li>}
            </ul>
          )}
        </>
      )}
      <Problem text={save.error} />
      {dirty && <Button busy={save.busy} onClick={() => void submit()}>Save payback</Button>}
    </section>
  );
}

/** On the expense: who paid part of it back. */
export function PaidBackBy({ tx, currency, onShow }: { tx: Transaction; currency: string; onShow: (id: number) => void }) {
  const links = tx.paybacks.filter((l) => l.expenseTxId === tx.id);
  const from = useLoad(links.length ? `paid by ${links.map((l) => l.paybackTxId).join()}` : null,
    (signal) => Promise.all(links.map((l) => api.getTransaction(l.paybackTxId, signal))));
  if (!links.length) return null;
  return (
    <section aria-label="Paid back by" className="space-y-1">
      <h3 className="font-semibold">Paid back by</h3>
      {links.map((link) => {
        const payback = from.data?.find((t) => t.id === link.paybackTxId);
        return (
          <p key={link.id} className="flex items-baseline justify-between gap-3">
            <Button variant="link" onClick={() => onShow(link.paybackTxId)}>
              {payback ? `${payback.merchantName}, ${dateLabel(payback.date)}` : "Payback"}
            </Button>
            <span>{money(link.amountCents, currency)}</span>
          </p>
        );
      })}
    </section>
  );
}
