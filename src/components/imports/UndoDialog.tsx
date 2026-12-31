"use client";
import { Button, Dialog, ErrorState, toast } from "@/components/ui";
import { Loading, Problem, readableDates, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { useUndoImpact } from "@/lib/client/queries";
import type { ImportRecord } from "@/shared/types";

/** What undoing would lose, then the confirmation. */
export function UndoDialog({ record, onClose, onDone, onBusy }: {
  record: ImportRecord; onClose: () => void; onDone?: () => void; onBusy?: (busy: boolean) => void;
}) {
  const save = useSave();
  // Once it is being undone there is nothing left to ask about.
  const impact = useUndoImpact(save.busy ? null : record.id);
  const data = impact.data;
  const undo = async () => {
    onBusy?.(true);
    if (await save.run(() => api.undoImport(record.id))) {
      toast("Upload undone. A backup was made first.");
      onClose();
      onDone?.();
    } else onBusy?.(false);
  };
  return (
    <Dialog open onClose={onClose} size="small" title="Undo this upload?"
      footer={<>
        <Button variant="quiet" onClick={onClose}>Keep it</Button>
        {data && <Button variant="danger" busy={save.busy} onClick={() => void undo()}>Undo this upload</Button>}
      </>}>
      <p className="text-muted wrap-anywhere">{record.fileName}</p>
      {impact.error ? <ErrorState message={impact.error} onRetry={impact.refresh} />
        : !data ? <Loading rows={3} className="mt-3" /> : (
          <>
            <p className="mt-2">
              This removes {[data.transactions && plural(data.transactions, "transaction"), data.investmentRows && plural(data.investmentRows, "investment record")]
                .filter(Boolean).join(" and ") || "nothing that another upload does not also cover"}.
            </p>
            {data.manualWork.length > 0 && (
              <>
                <h3 className="mt-4 font-semibold">Work of yours that would be lost</h3>
                <ul className="mt-1">
                  {data.manualWork.map((w, i) => (
                    <li key={i} className="border-t border-hairline py-1.5 first:border-t-0">
                      {readableDates(w.label)}<span className="block text-small text-muted">{w.what}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      <Problem text={save.error} className="mt-3" />
    </Dialog>
  );
}
