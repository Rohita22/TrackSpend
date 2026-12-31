"use client";
import Link from "next/link";
import { useState } from "react";
import { PageHeader, useAppActions } from "@/components/shell";
import { BankBadge, Button, Dialog, EmptyState, ErrorState } from "@/components/ui";
import { Loading, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { instantLabel, monthLabel, percent, plural } from "@/lib/client/format";
import { useImports } from "@/lib/client/queries";
import type { ImportRecord, StatementType } from "@/shared/types";
import { UndoDialog } from "./UndoDialog";

export const BANK: Record<StatementType, string> = { ocbc: "OCBC", dbs: "DBS", tiger: "Tiger" };
const TYPES = ["ocbc", "dbs", "tiger"] as const;
const monthOf = (r: ImportRecord) => r.periodEnd.slice(0, 7);

export function ImportsScreen() {
  const imports = useImports();
  const { openUpload } = useAppActions();
  const [undo, setUndo] = useState<ImportRecord | null>(null);
  const [discard, setDiscard] = useState<ImportRecord | null>(null);
  const { data, error, refresh } = imports;
  const drafts = data?.filter((r) => r.status === "draft") ?? [];
  const saved = data?.filter((r) => r.status === "saved") ?? [];
  const months = [...new Set(saved.map(monthOf))].sort().reverse();
  const since = new Map(TYPES.map((t) => [t, saved.filter((r) => r.type === t).map(monthOf).sort()[0]]));

  return (
    <>
      <PageHeader title="Past uploads" />
      {error ? <ErrorState message={error} onRetry={refresh} />
        : !data ? <Loading rows={6} />
          : !data.length ? (
            <EmptyState title="Your uploads will be here" action={<Button variant="primary" onClick={() => openUpload()}>Upload</Button>}>
              Each statement you upload is listed by month, and can be undone.
            </EmptyState>
          ) : (
            <div className="space-y-11">
              {drafts.length > 0 && (
                <section aria-label="Not saved yet">
                  <h2 className="mb-2 text-body">Not saved yet</h2>
                  <ul>
                    {drafts.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-hairline py-2 first:border-t-0">
                        <BankBadge bank={r.type} />
                        <span className="min-w-0 flex-1 leading-tight">
                          <span className="block wrap-anywhere">{BANK[r.type]}, {monthLabel(monthOf(r))}</span>
                          <span className="block text-small text-muted wrap-anywhere">{r.fileName}, read {instantLabel(r.createdAt)}</span>
                        </span>
                        <Link href={`/imports/${r.id}`} className="text-accent-ink underline-offset-3 hover:underline">Open</Link>
                        <Button variant="quiet" onClick={() => setDiscard(r)}>Discard</Button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {months.length > 0 && (
                <ul aria-label="Saved uploads">
                  {months.map((month) => (
                    <Month key={month} month={month} list={saved.filter((r) => monthOf(r) === month)}
                      expected={TYPES.filter((t) => since.get(t) !== undefined && month >= since.get(t)!)} onUndo={setUndo} />
                  ))}
                </ul>
              )}
            </div>
          )}
      {undo && <UndoDialog record={undo} onClose={() => setUndo(null)} />}
      {discard && <DiscardDialog record={discard} onClose={() => setDiscard(null)} />}
    </>
  );
}

function Month({ month, list, expected, onUndo }: {
  month: string; list: ImportRecord[]; expected: readonly StatementType[]; onUndo: (r: ImportRecord) => void;
}) {
  const { openUpload, openReview, openSummary } = useAppActions();
  const [open, setOpen] = useState(false);
  const bank = list.filter((r) => r.type !== "tiger");
  const rows = bank.reduce((sum, r) => sum + r.counts.rows, 0);
  const auto = bank.reduce((sum, r) => sum + r.counts.autoFiled, 0);
  const left = list.reduce((sum, r) => sum + r.counts.unreviewed, 0);
  const missing = expected.filter((t) => !list.some((r) => r.type === t));
  const waiting = list.filter((r) => r.counts.unreviewed > 0);
  const files = `files-${month}`;
  return (
    <li className="border-t border-hairline py-2 first:border-t-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:grid-cols-[10rem_7rem_minmax(0,1fr)_auto]">
        <button type="button" aria-expanded={open} aria-controls={files} onClick={() => setOpen(!open)}
          className="min-h-9 rounded-sm text-left font-semibold hover:bg-hover">
          {monthLabel(month)}
        </button>
        <span className="flex gap-1.5 justify-self-end md:justify-self-start">
          {TYPES.filter((t) => expected.includes(t)).map((t) => (
            <span key={t} title={missing.includes(t) ? `${BANK[t]} is missing` : BANK[t]}>
              <BankBadge bank={t} missing={missing.includes(t)} />
              <span className="sr-only">{BANK[t]}{missing.includes(t) ? " is missing" : ""}</span>
            </span>
          ))}
        </span>
        <p className="text-muted">
          {bank.length ? <>{plural(rows, "transaction")}, {percent(auto, rows)}% filed by the app</> : "Investment statement"}
          {missing.length > 0 && <>. <b className="text-warn">{missing.map((t) => BANK[t]).join(" and ")} {missing.length > 1 ? "are" : "is"} missing</b></>}
          {left > 0 && <>. <b className="text-warn">{left} left to review</b></>}
        </p>
        <span className="justify-self-end">
          {left > 0 ? <Button onClick={() => openReview(waiting.length === 1 ? waiting[0]!.id : undefined)}>Finish</Button>
            : missing.length ? <Button onClick={() => openUpload()}>Upload {BANK[missing[0]!]}</Button>
              : <Button onClick={() => (list.length === 1 ? onUndo(list[0]!) : setOpen(true))}
                aria-label={`Undo ${monthLabel(month)}`}>Undo</Button>}
        </span>
      </div>
      {open && (
        <ul id={files} className="mt-1 mb-1 md:pl-4">
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1">
              <span className="min-w-0 flex-1 basis-52 leading-tight">
                <span className="block wrap-anywhere">{BANK[r.type]}, {r.fileName}</span>
                <span className="block text-small text-muted">Saved {r.savedAt ? instantLabel(r.savedAt) : ""}{r.overridden ? ", saved with a failed check" : ""}</span>
              </span>
              <Link href={`/imports/${r.id}`} className="text-accent-ink underline-offset-3 hover:underline">Preview</Link>
              <Button variant="link" onClick={() => openSummary([r.id])}>Summary</Button>
              <Button variant="quiet" onClick={() => onUndo(r)} aria-label={`Undo ${r.fileName}`}>Undo</Button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function DiscardDialog({ record, onClose, onDone, onBusy }: {
  record: ImportRecord; onClose: () => void; onDone?: () => void; onBusy?: (busy: boolean) => void;
}) {
  const save = useSave();
  return (
    <Dialog open onClose={onClose} size="small" title="Discard this upload?"
      footer={<>
        <Button variant="quiet" onClick={onClose}>Keep it</Button>
        <Button variant="danger" busy={save.busy} onClick={async () => {
          onBusy?.(true);
          if (await save.run(() => api.discardImport(record.id))) { onClose(); onDone?.(); } else onBusy?.(false);
        }}>Discard</Button>
      </>}>
      <p className="wrap-anywhere">{record.fileName} has not been saved. You can upload it again at any time.</p>
      <Problem text={save.error} className="mt-3" />
    </Dialog>
  );
}
