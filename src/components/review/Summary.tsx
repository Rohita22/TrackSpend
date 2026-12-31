"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, CategoryIcon, Dialog, Dropdown, ErrorState, Icon, Skeleton, TREATMENT_NAMES } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { amount, dayLabel, flow, money, monthName, percentText, plural } from "@/lib/client/format";
import { useAccounts, useImportSummaries } from "@/lib/client/queries";
import type { ReviewController } from "@/lib/client/reviewController";
import { canUndo, type ReviewState } from "@/lib/client/reviewSession";
import { brokerAdded, combineSummaries } from "@/lib/client/uploadSession";
import type { Transaction, TransferSuggestion } from "@/shared/types";
import { accountLabels, categoryMap } from "../dashboard/labels";
import { releaseFocus } from "./releaseFocus";
import { Recategorise } from "./Recategorise";

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-6">
    <h3 className="mb-1">{title}</h3>
    <ul aria-label={title}>{children}</ul>
  </section>
);

function Row({ tx, icon, title, note, amountText, children }: {
  tx?: Transaction; icon: ReactNode; title: ReactNode; note?: ReactNode; amountText?: ReactNode; children?: ReactNode;
}) {
  return (
    <li data-tx={tx?.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-hairline py-2">
      {icon}
      <span className="min-w-40 flex-1">
        <span className="block wrap-anywhere">{title}</span>
        {note && <span className="block text-small text-muted">{note}</span>}
      </span>
      {amountText && <span className="font-medium">{amountText}</span>}
      {children}
    </li>
  );
}

export function Summary({ bodyRef, ids, state, controller, onClose, onCards }: {
  bodyRef: RefObject<HTMLDivElement | null>;
  ids: number[];
  state: ReviewState;
  controller: ReviewController;
  onClose: () => void;
  onCards: () => void;
}) {
  const router = useRouter();
  const loaded = useImportSummaries(ids);
  const accounts = accountLabels(useAccounts().data ?? []);
  const categories = categoryMap(state.categories);
  const [error, setError] = useState("");
  const data = loaded.data && combineSummaries(loaded.data);
  const added = brokerAdded(loaded.data ?? []);
  const hasBroker = !!loaded.data?.some((s) => s.import.type === "tiger");
  const end = loaded.data?.map((s) => s.import.periodEnd).sort().at(-1);
  const month = end ? monthName(end) : null;

  // A skipped row stays listed after it is filed, with what it was filed as.
  const skipped = useRef(new Map<number, Transaction>());
  data?.skipped.forEach((tx) => skipped.current.set(tx.id, tx));
  const stillSkipped = new Set(data?.skipped.map((tx) => tx.id));
  const [filedAs, setFiledAs] = useState<Record<number, number>>({});

  // Pairs confirmed here are no longer suggestions, so they are kept to be shown as moved.
  const [confirmed, setConfirmed] = useState<TransferSuggestion[]>([]);

  const attempt = async (job: () => Promise<unknown>) => {
    setError("");
    try {
      await job();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };
  const fileSkipped = (tx: Transaction, categoryId: number) => attempt(async () => {
    const investment = categories.get(categoryId)?.systemKey === "investment";
    await api.editTransaction(tx.id, { categoryId, treatment: investment ? "investment" : "normal" });
    setFiledAs((now) => ({ ...now, [tx.id]: categoryId }));
  });
  const transfer = (pair: TransferSuggestion, action: "confirm" | "dismiss") => attempt(async () => {
    await api.decideTransfer(pair.outTx.id, pair.inTx.id, action);
    setConfirmed((now) => [...now.filter((p) => p.outTx.id !== pair.outTx.id), ...(action === "confirm" ? [pair] : [])]);
    await controller.load();
    if (action === "dismiss") onCards();
  });
  const pairText = ({ outTx, inTx }: TransferSuggestion) =>
    `${money(outTx.amountCents)} from ${accounts[outTx.accountId] ?? "one account"} to ${accounts[inTx.accountId] ?? "another"}, ${dayLabel(outTx.date)}`;
  const moved = [
    ...(data?.ownTransfers ?? []),
    ...confirmed.filter((c) => !data?.ownTransfers.some((p) => p.outTx.id === c.outTx.id)),
  ];
  const icon = (tx: Transaction) => (
    <CategoryIcon category={tx.categoryId === null ? null : categories.get(tx.categoryId) ?? null} treatment={tx.treatment} />
  );

  // A Tiger statement alone changes nothing on the dashboard.
  const investmentsOnly = hasBroker && data?.rows === 0;
  const done = () => {
    onClose();
    router.push(investmentsOnly ? "/investments" : end ? `/?month=${end.slice(0, 7)}` : "/");
  };

  return (
    <Dialog open onClose={onClose} size="large" title={loaded.error ? "Summary" : data?.unreviewed && month ? `${month} so far` : month && !investmentsOnly ? `All done, ${month} is sorted` : "All done"}
      footer={
        <div className="contents" onMouseDown={releaseFocus}>
          <Button variant="quiet" kbd="U" disabled={!canUndo(state)}
            onClick={() => void controller.run({ type: "undo" }).then(onCards)}>Undo last card</Button>
          <span className="mr-auto" />
          <Button variant="primary" data-autofocus onClick={done}>{investmentsOnly ? "See investments" : month ? `See ${month}` : "Done"}</Button>
        </div>
      }>
      <div ref={bodyRef} onMouseDown={releaseFocus}>
        {(error || state.error) && <p role="alert" className="text-warn">{error || state.error}</p>}
        {!ids.length && <p className="py-4 text-muted">No cards wait for you.</p>}
        {ids.length > 0 && loaded.loading && <div aria-busy className="grid gap-2 py-3"><Skeleton /><Skeleton className="h-32" /></div>}
        {loaded.error && <ErrorState message={loaded.error} onRetry={loaded.refresh} />}
        {data && (
          <>
            {data.rows > 0
              ? <p><b>{data.autoCount} of {data.rows}</b> transactions filed themselves ({percentText(data.autoCount, data.rows)}).</p>
              : !hasBroker && <p>Saved.</p>}
            {hasBroker && (
              <p className={data.rows > 0 ? "mt-2" : undefined}>
                Saved your Tiger statement
                {added === null ? "." : added.length ? `. Added ${new Intl.ListFormat("en-GB").format(added)}.` : ". Everything in it was already recorded, so nothing new was added."}
              </p>
            )}
            {state.aside > 0 && state.waiting.length === 0 && state.left > 0 ? (
              <p className="mt-2">{plural(state.left, "card")} left for later. <Button variant="link" onClick={() => void controller.doLater().then(onCards)}>Do them now</Button></p>
            ) : data.unreviewed > 0 && state.left > 0 && (
              <p className="mt-2">{plural(state.left, "card")} still to answer. <Button variant="link" onClick={() => void controller.load().then(onCards)}>Finish them</Button></p>
            )}
            {skipped.current.size > 0 && (
              <Section title={`You skipped ${skipped.current.size}`}>
                {[...skipped.current.values()].map((tx) => {
                  const filed = !stillSkipped.has(tx.id) && filedAs[tx.id];
                  const category = categories.get(filed || tx.categoryId || 0) ?? null;
                  return (
                    <Row key={tx.id} tx={tx} icon={<CategoryIcon category={category} />} title={tx.merchantName}
                      amountText={flow(tx.amountCents, tx.direction)}
                      note={<>{dayLabel(tx.date)}. {filed ? <><Icon name="tick" size={10} /> Filed as {category?.name}</> : "In Miscellaneous"}</>}>
                      <Dropdown label={`File ${tx.merchantName}`} value={category?.id ?? null} className="w-52! max-md:ml-10 max-md:w-[calc(100%-2.5rem)]!"
                        options={state.categories.filter((c) => !c.archived && c.kind === (tx.direction === "in" ? "income" : "spending"))
                          .map((c) => ({ value: c.id, label: c.name, icon: <CategoryIcon category={c} size={24} /> }))}
                        onChange={(id) => void fileSkipped(tx, id)} />
                      <Button onClick={() => { controller.reopen(tx); onCards(); }}>Open card</Button>
                    </Row>
                  );
                })}
              </Section>
            )}
            {moved.length + data.transferSuggestions.length > 0 && (
              <Section title="Moved between your accounts">
                {moved.map((pair) => (
                  <Row key={pair.outTx.id} icon={<CategoryIcon category={null} treatment="own_transfer" />} title={pairText(pair)}>
                    <Button onClick={() => void transfer(pair, "dismiss")}>Not a transfer</Button>
                  </Row>
                ))}
                {data.transferSuggestions.map((pair) => (
                  <Row key={`${pair.outTx.id} ${pair.inTx.id}`} icon={<CategoryIcon category={null} />} title={`${pairText(pair)}?`}>
                    <Button onClick={() => void transfer(pair, "confirm")}>Yes, a transfer</Button>
                    <Button variant="quiet" onClick={() => void transfer(pair, "dismiss")}>Not a transfer</Button>
                  </Row>
                ))}
              </Section>
            )}
            {data.autoFiled.length > 0 && (
              <Section title="Filed by the app">
                {data.autoFiled.map((tx) => (
                  <Row key={tx.id} tx={tx} icon={icon(tx)} title={tx.merchantName} amountText={flow(tx.amountCents, tx.direction)}
                    note={`${dayLabel(tx.date)}. ${tx.reason ?? ""}`}>
                    {tx.categoryId !== null && !tx.splits.length
                      ? <Recategorise tx={tx} categories={state.categories} label={`Category of ${tx.merchantName}, ${dayLabel(tx.date)}, ${amount(tx.amountCents)}`} />
                      : <span className="w-52 text-muted max-md:ml-10 max-md:w-full">{TREATMENT_NAMES[tx.treatment]}</span>}
                  </Row>
                ))}
              </Section>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
