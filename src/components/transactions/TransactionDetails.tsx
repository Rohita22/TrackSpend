"use client";
import { useState } from "react";
import { useAppActions } from "@/components/shell";
import {
  Amount, BankSlip, Button, CategoryIcon, Dialog, Dropdown, ErrorState, Field, SidePanel, TREATMENT_NAMES,
} from "@/components/ui";
import { api } from "@/lib/client/api";
import { dateLabel, money, plural } from "@/lib/client/format";
import {
  useAccounts, useCategories, usePastCount, useReviewQueue, useTransaction, useTransferSuggestions,
} from "@/lib/client/queries";
import { useLoad } from "@/lib/client/useLoad";
import type { Account, Category, Transaction, Treatment } from "@/shared/types";
import { EditForm } from "./EditForm";
import { categoryOptions, foreignAmount, Loading, Problem, useSave } from "./parts";
import { PaybackEditor, PaidBackBy } from "./Paybacks";
import { SplitEditor } from "./SplitEditor";
import { accountName } from "./TransactionList";

/** Everything about one transaction, in the panel at the side. */
export function TransactionDetails({ txId, onClose }: { txId: number; onClose: () => void }) {
  // Links inside (a conversion fee, a payback) move to another transaction; this keeps the way back.
  const [trail, setTrail] = useState<{ from: number; ids: number[] }>({ from: txId, ids: [] });
  const ids = trail.from === txId ? trail.ids : [];
  const shown = ids.at(-1) ?? txId;
  return (
    <Panel key={shown} txId={shown} onClose={onClose}
      onBack={ids.length ? () => setTrail({ from: txId, ids: ids.slice(0, -1) }) : undefined}
      onShow={(id) => setTrail({ from: txId, ids: [...ids, id] })} />
  );
}

interface PanelProps { txId: number; onClose: () => void; onBack?: () => void; onShow: (id: number) => void }

function Panel({ txId, onClose, onBack, onShow }: PanelProps) {
  // Once it is being deleted, stop asking for it.
  const [removing, setRemoving] = useState(false);
  const tx = useTransaction(removing ? null : txId);
  const categories = useCategories();
  const accounts = useAccounts();
  const data = tx.data;
  const error = tx.error ?? categories.error ?? accounts.error;
  return (
    <SidePanel open onClose={onClose} title={data?.merchantName ?? "Transaction"}
      subtitle={data && accounts.data
        ? [dateLabel(data.date), accountName(accounts.data, data.accountId), data.paymentType].filter(Boolean).join(", ")
        : undefined}>
      {onBack && <Button variant="link" icon="back" onClick={onBack} className="mb-3">Back</Button>}
      {error ? <ErrorState message={error} onRetry={() => { tx.refresh(); categories.refresh(); accounts.refresh(); }} />
        : data && categories.data && accounts.data
          ? <Body tx={data} categories={categories.data} accounts={accounts.data} onClose={onClose} onShow={onShow} onRemoving={setRemoving} />
          : <Loading rows={5} />}
    </SidePanel>
  );
}

interface BodyProps {
  tx: Transaction;
  categories: Category[];
  accounts: Account[];
  onClose: () => void;
  onShow: (id: number) => void;
  onRemoving: (removing: boolean) => void;
}

interface Choice { categoryId: number | null; treatment: Treatment }

function Body({ tx, categories, accounts, onClose, onShow, onRemoving }: BodyProps) {
  const { openReview } = useAppActions();
  const queue = useReviewQueue();
  const save = useSave();
  const [saved, setSaved] = useState("");
  const [pending, setPending] = useState<Choice | null>(null);
  /** A category is still needed: the row had a treatment without one. */
  const [picking, setPicking] = useState(false);
  const [paybackOpen, setPaybackOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const account = accounts.find((a) => a.id === tx.accountId);
  const currency = account?.currency ?? "SGD";
  const manual = tx.importId === null;
  const unreviewed = tx.status === "unreviewed";
  const category = categories.find((c) => c.id === tx.categoryId) ?? null;
  const paidBack = tx.paybacks.filter((l) => l.expenseTxId === tx.id).reduce((sum, l) => sum + l.amountCents, 0);
  const treatment: Treatment = pending?.treatment ?? (paybackOpen ? "payback" : picking ? "normal" : tx.treatment);
  const chosen = pending ? pending.categoryId : picking ? null : tx.categoryId;
  const hasCategory = treatment === "normal" || treatment === "investment";
  const investmentId = categories.find((c) => c.systemKey === "investment")?.id ?? null;

  const done = (text: string) => {
    setSaved(text);
    setPending(null);
    setPicking(false);
  };
  const apply = async (choice: Choice, scope: "once" | "always", updatePast = false) => {
    setSaved("");
    let older = 0;
    const ok = await save.run(async () => {
      const result = await api.editTransaction(tx.id, {
        ...(choice.categoryId === null ? {} : { categoryId: choice.categoryId }),
        treatment: choice.treatment, scope, updatePast,
      });
      older = result.updatedPast;
    });
    if (ok) done(older ? `Saved, and fixed ${plural(older, "other transaction")}.` : "Saved.");
  };

  const chooseCategory = (categoryId: number) => {
    setSaved("");
    save.setError(null);
    const next: Treatment = categoryId === investmentId ? "investment" : "normal";
    setPending(categoryId === tx.categoryId && next === tx.treatment && !unreviewed ? null : { categoryId, treatment: next });
  };

  const chooseTreatment = (next: Treatment) => {
    setSaved("");
    save.setError(null);
    setPending(null);
    setPicking(false);
    setPaybackOpen(false);
    if (next === tx.treatment && !unreviewed) return;
    if (next === "normal") setPicking(true);
    else if (next === "payback") setPaybackOpen(true);
    else if (next === "investment") setPending({ categoryId: investmentId, treatment: next });
    else if (next === "pass_through") setPending({ categoryId: null, treatment: next });
    else void apply({ categoryId: null, treatment: next }, "once");
  };

  const treatments = (["normal", "investment", "pass_through", "own_transfer", "payback"] as const)
    .filter((t) => t !== "payback" || tx.direction === "in")
    .map((t) => ({ value: t, label: TREATMENT_NAMES[t] }));

  return (
    <div className="space-y-4">
      {tx.rawText ? <BankSlip text={tx.rawText} /> : <p className="text-muted">Added by hand</p>}

      <div>
        <Amount cents={tx.amountCents} direction={tx.direction} currency={currency} arrow
          className="text-title font-semibold tracking-tight" />
        {paidBack > 0 && (
          <p className="text-small text-muted">
            {money(paidBack, currency)} was paid back, so {money(tx.amountCents - paidBack, currency)} counts as spent.
          </p>
        )}
        {tx.purchaseDate && tx.purchaseDate !== tx.date && (
          <p className="text-small text-muted">Bought {dateLabel(tx.purchaseDate)}</p>
        )}
        {tx.originalCurrency && tx.originalAmount && (
          <p className="text-small text-muted">Paid {tx.originalCurrency} {foreignAmount(tx.originalCurrency, tx.originalAmount)}</p>
        )}
        <FeeLink tx={tx} currency={currency} onShow={onShow} />
      </div>

      {unreviewed && (
        <div>
          <p>Not reviewed yet.</p>
          {!!queue.data?.left && (
            <Button variant="primary" className="mt-2"
              onClick={() => { onClose(); openReview(); }}>
              Finish {plural(queue.data.left, "card")}
            </Button>
          )}
        </div>
      )}

      {hasCategory && !tx.splits.length && (
        <Field label="Category" htmlFor="tx-category">
          <Dropdown id="tx-category" label="Category" placeholder="Choose a category" className="w-full"
            options={categoryOptions(categories, tx.direction, tx.categoryId)}
            value={chosen} onChange={chooseCategory} />
        </Field>
      )}
      <Field label="Treatment" htmlFor="tx-treatment">
        <Dropdown id="tx-treatment" label="Treatment" className="w-full" options={treatments}
          value={unreviewed && !pending && !paybackOpen && !picking ? null : treatment}
          placeholder="Normal" onChange={chooseTreatment} />
      </Field>

      {pending && (
        <div role="group" aria-label="How far this goes" className="rounded-lg bg-selected p-3">
          <p className="font-medium">
            Use {pending.treatment === "pass_through" ? "Pass-through" : categories.find((c) => c.id === pending.categoryId)?.name} for
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button busy={save.busy} onClick={() => void apply(pending, "once")} className="bg-surface">Just this one</Button>
            {tx.merchantKind !== "person" && tx.merchantId !== null && (
              <AlwaysButtons tx={tx} choice={pending} busy={save.busy} onAlways={(past) => void apply(pending, "always", past)} />
            )}
            <Button variant="quiet" onClick={() => setPending(null)}>Cancel</Button>
          </div>
        </div>
      )}
      <Problem text={save.error} />
      <p role="status" className="text-small text-ok empty:hidden">{saved}</p>

      {tx.reason && !pending && <p className="text-small text-muted">{tx.reason}</p>}
      {category === null && !unreviewed && tx.treatment === "own_transfer" && (
        <OwnTransfer tx={tx} accounts={accounts} onShow={onShow}
          onPick={() => { setPicking(true); setSaved(""); }} />
      )}
      <Suggested tx={tx} accounts={accounts} />

      {(paybackOpen || tx.treatment === "payback") && !pending && !picking && tx.direction === "in" && (
        <PaybackEditor tx={tx} categories={categories} accounts={accounts} currency={currency}
          onSaved={() => { setPaybackOpen(false); done("Saved."); }} />
      )}
      {tx.direction === "out" && tx.treatment === "normal" && (
        <>
          <SplitEditor key={tx.splits.map((s) => `${s.categoryId}:${s.amountCents}`).join()} tx={tx}
            categories={categories} currency={currency} onSaved={done} />
          <PaidBackBy tx={tx} currency={currency} onShow={onShow} />
        </>
      )}

      <EditForm tx={tx} accounts={accounts} onSaved={() => done("Saved.")} />

      {manual && (
        <Button variant="quiet" onClick={() => setConfirmDelete(true)}>Delete this transaction</Button>
      )}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} size="small" title="Delete this transaction?"
        footer={<>
          <Button variant="quiet" onClick={() => setConfirmDelete(false)}>Keep it</Button>
          <Button variant="danger" busy={save.busy}
            onClick={async () => {
              onRemoving(true);
              if (await save.run(() => api.deleteTransaction(tx.id))) onClose();
              else onRemoving(false);
            }}>
            Delete
          </Button>
        </>}>
        <p className="flex items-center gap-2.5">
          <CategoryIcon category={category} treatment={tx.treatment} />
          {tx.merchantName}, {dateLabel(tx.date)}, {money(tx.amountCents, currency)}
        </p>
        <Problem text={save.error} className="mt-3" />
      </Dialog>
    </div>
  );
}

/** "Always from now on", and with it the merchant's other rows that are filed another way. */
function AlwaysButtons({ tx, choice, busy, onAlways }: {
  tx: Transaction; choice: Choice; busy: boolean; onAlways: (updatePast: boolean) => void;
}) {
  const count = usePastCount(tx.id, choice);
  return (
    <>
      <Button busy={busy} onClick={() => onAlways(false)} className="bg-surface">Always from now on</Button>
      {count > 0 && <Button busy={busy} onClick={() => onAlways(true)} className="bg-surface">Always, and fix {plural(count, "other")}</Button>}
    </>
  );
}

/** A conversion fee points at its purchase, and the purchase at its fee. */
function FeeLink({ tx, currency, onShow }: { tx: Transaction; currency: string; onShow: (id: number) => void }) {
  const purchase = useTransaction(tx.feeForTxId);
  const fees = useLoad(tx.originalCurrency ? `fees of ${tx.id}` : null, (signal) =>
    api.listTransactions({ accountId: tx.accountId, from: tx.date, direction: "out" }, { limit: 10000 }, signal));
  const fee = fees.data?.rows.find((row) => row.feeForTxId === tx.id);
  if (tx.feeForTxId !== null) {
    return (
      <Button variant="link" className="text-small" onClick={() => onShow(tx.feeForTxId!)}>
        Conversion fee for {purchase.data?.merchantName ?? "a purchase"}
      </Button>
    );
  }
  if (!fee) return null;
  return (
    <Button variant="link" className="text-small" onClick={() => onShow(fee.id)}>
      Conversion fee {money(fee.amountCents, currency)}
    </Button>
  );
}

function OwnTransfer({ tx, accounts, onShow, onPick }: {
  tx: Transaction; accounts: Account[]; onShow: (id: number) => void; onPick: () => void;
}) {
  const save = useSave();
  const pairs = useLoad(tx.importId === null ? null : `pairs ${tx.importId}`, async (signal) =>
    (await api.getSummary(tx.importId!, signal)).ownTransfers);
  const pair = pairs.data?.find((p) => p.outTx.id === tx.id || p.inTx.id === tx.id);
  const other = pair && (pair.outTx.id === tx.id ? pair.inTx : pair.outTx);
  return (
    <div>
      {other && (
        <Button variant="link" className="text-small" onClick={() => onShow(other.id)}>
          {tx.direction === "out" ? "Arrived in" : "Came from"} {accountName(accounts, other.accountId)} on {dateLabel(other.date)}
        </Button>
      )}
      <div>
        <Button busy={save.busy}
          onClick={() => (pair ? void save.run(() => api.decideTransfer(pair.outTx.id, pair.inTx.id, "dismiss")) : onPick())}>
          Not a transfer
        </Button>
      </div>
      <Problem text={save.error} />
    </div>
  );
}

/** Two rows that may be one move between the user's own accounts, still to be decided. */
function Suggested({ tx, accounts }: { tx: Transaction; accounts: Account[] }) {
  const save = useSave();
  const suggestions = useTransferSuggestions();
  const mine = suggestions.data?.filter((p) => p.outTx.id === tx.id || p.inTx.id === tx.id) ?? [];
  if (!mine.length) return null;
  return (
    <div className="space-y-3">
      {mine.map((pair) => {
        const other = pair.outTx.id === tx.id ? pair.inTx : pair.outTx;
        const decide = (action: "confirm" | "dismiss") =>
          void save.run(() => api.decideTransfer(pair.outTx.id, pair.inTx.id, action));
        return (
          <div key={other.id} className="rounded-lg bg-selected p-3">
            <p>
              Moved between your accounts? {money(other.amountCents)} {tx.direction === "out" ? "reached" : "left"}{" "}
              {accountName(accounts, other.accountId)} on {dateLabel(other.date)}.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button busy={save.busy} className="bg-surface" onClick={() => decide("confirm")}>Yes, a transfer</Button>
              <Button busy={save.busy} className="bg-surface" onClick={() => decide("dismiss")}>Not a transfer</Button>
            </div>
          </div>
        );
      })}
      <Problem text={save.error} />
    </div>
  );
}
