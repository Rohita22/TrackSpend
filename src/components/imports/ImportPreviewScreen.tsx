"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHeader, useAppActions } from "@/components/shell";
import {
  Button, Dialog, ErrorState, Icon, TextField, toast,
} from "@/components/ui";
import { Loading, Problem, readableDates, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { instantLabel, monthLabel, plural } from "@/lib/client/format";
import { useImport } from "@/lib/client/queries";
import { transactionsHref } from "@/lib/client/urlState";
import type { ImportPreview, ParsedBankStatement } from "@/shared/types";
import { BankAccount } from "./BankAccount";
import type { Editor } from "./editing";
import { BANK, DiscardDialog } from "./ImportsScreen";
import { TigerTables } from "./TigerTables";
import { UndoDialog } from "./UndoDialog";

const link = "text-accent-ink underline-offset-3 hover:underline";

export function ImportPreviewScreen({ id }: { id: number }) {
  // Once it is being removed, stop asking for it.
  const [leaving, setLeaving] = useState(false);
  const preview = useImport(!leaving && Number.isInteger(id) && id > 0 ? id : null);
  // A correction answers with the new preview; show that until the page has loaded it again.
  const [corrected, setCorrected] = useState<ImportPreview | null>(null);
  const [loaded, setLoaded] = useState(preview.data);
  if (loaded !== preview.data) { setLoaded(preview.data); setCorrected(null); }
  const data = corrected ?? preview.data;
  return (
    <>
      <Link href="/imports" className={`${link} mb-2 inline-flex items-center gap-2`}><Icon name="back" />Past uploads</Link>
      {!(id > 0) ? <ErrorState message="There is no such upload." />
        : preview.error ? <ErrorState message={preview.error} onRetry={preview.refresh} />
          : !data ? <><PageHeader title="Upload" /><Loading rows={10} /></> : <Preview data={data} onLeaving={setLeaving} onCorrected={setCorrected} />}
    </>
  );
}

function Preview({ data, onLeaving, onCorrected }: {
  data: ImportPreview; onLeaving: (leaving: boolean) => void; onCorrected: (preview: ImportPreview) => void;
}) {
  const router = useRouter();
  const { openReview, openSummary } = useAppActions();
  const record = data.import;
  const draft = record.status === "draft";
  const save = useSave();
  const [anyway, setAnyway] = useState(false);
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const failed = data.checks.filter((c) => !c.ok);
  const back = () => router.push("/imports");

  const correction = useSave();
  const [open, setOpen] = useState<string | null>(null);
  const editor: Editor | null = draft ? {
    open, busy: correction.busy, error: correction.error,
    setOpen: (id) => { correction.setError(null); setOpen(id); },
    save: (next) => correction.run(async () => {
      const result = await api.updateStatement(record.id, next);
      onCorrected(result);
      const still = result.checks.filter((c) => !c.ok);
      toast(still.length ? `${plural(still.length, "check")} still failing. ${readableDates(still[0]!.message)}` : "All checks pass.");
    }),
  } : null;

  const doSave = async (input: { override?: boolean; reason?: string }) => {
    let unreviewed = 0;
    if (await save.run(async () => { unreviewed = (await api.saveImport(record.id, input)).unreviewed; })) {
      setAnyway(false);
      if (unreviewed) openReview(record.id);
      else openSummary([record.id]);
    }
  };

  return (
    <>
      <PageHeader title={`${BANK[record.type]}, ${monthLabel(record.periodEnd.slice(0, 7))}`}>
        {draft ? <>
          <Button variant="quiet" onClick={() => setConfirm(true)}>Discard</Button>
          {data.checksOk
            ? <Button variant="primary" busy={save.busy} disabled={open !== null} onClick={() => void doSave({})}>Save statement</Button>
            : <Button disabled={open !== null} onClick={() => setAnyway(true)}>Save anyway</Button>}
        </> : <>
          {record.type !== "tiger" && <Link href={transactionsHref({ importId: record.id })} className={link}>See transactions</Link>}
          <Button onClick={() => openSummary([record.id])}>Show summary</Button>
          <Button variant="quiet" onClick={() => setConfirm(true)}>Undo this upload</Button>
        </>}
      </PageHeader>
      <p className="text-muted wrap-anywhere">
        {record.fileName}. {draft ? "Not saved yet." : `Saved ${instantLabel(record.savedAt!)}.`}
        {draft && data.toReview !== null && ` ${plural(data.toReview, "card")} to review after saving.`}
        {draft && " Press a row to correct it."}
      </p>
      <Problem text={!anyway && save.error ? readableDates(save.error) : null} className="mt-2" />

      <section aria-label="Checks" className="mt-6">
        <h2 className="mb-2 text-body">Checks</h2>
        <ul>
          {data.checks.map((c) => (
            <li key={`${c.id} ${c.accountIndex} ${c.rowSeq}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 py-1 md:grid-cols-[auto_minmax(0,1fr)_auto]">
              <Icon name={c.ok ? "tick" : "alert"} label={c.ok ? "Passed" : "Failed"} className={c.ok ? "text-ok" : "text-warn"} />
              <span className="min-w-0">
                {c.label}
                {!c.ok && <span className="block text-small text-warn">{readableDates(c.message)}</span>}
              </span>
              <span className="col-start-2 text-muted md:col-start-auto md:text-right">{c.ok ? c.actual : `${c.actual}, expected ${c.expected}`}</span>
            </li>
          ))}
        </ul>
      </section>

      {data.statement.type === "tiger"
        ? <TigerTables statement={data.statement} data={data} failed={failed} editor={editor} />
        : data.statement.accounts.map((account, index) => (
          <BankAccount key={index} statement={data.statement as ParsedBankStatement} index={index} data={data} failed={failed} editor={editor} />
        ))}

      {data.statement.warnings.length > 0 && (
        <section aria-label="To look at" className="mt-11">
          <h2 className="mb-2 text-body">To look at</h2>
          {data.statement.warnings.map((w, i) => (
            <div key={i} className="border-t border-hairline py-2 first:border-t-0">
              <p>{w.page === null ? "" : `Page ${w.page}: `}{w.message}</p>
              {w.text && <pre className="overflow-x-auto font-mono text-small">{w.text}</pre>}
            </div>
          ))}
        </section>
      )}

      <Dialog open={anyway} onClose={() => setAnyway(false)} size="small" title="Save anyway?"
        footer={<>
          <Button variant="quiet" onClick={() => setAnyway(false)}>Cancel</Button>
          <Button variant="danger" busy={save.busy}
            onClick={() => (reason.trim() ? void doSave({ override: true, reason: reason.trim() }) : save.setError("Say why in a few words."))}>
            Save anyway
          </Button>
        </>}>
        <p className="mb-3">{readableDates(failed[0]?.message ?? "")}</p>
        <TextField label="Why save it like this?" value={reason} onChange={setReason} maxLength={1000} />
        <Problem text={save.error && readableDates(save.error)} className="mt-3" />
      </Dialog>
      {confirm && (draft ? <DiscardDialog record={record} onClose={() => setConfirm(false)} onDone={back} onBusy={onLeaving} />
        : <UndoDialog record={record} onClose={() => setConfirm(false)} onDone={back} onBusy={onLeaving} />)}
    </>
  );
}
