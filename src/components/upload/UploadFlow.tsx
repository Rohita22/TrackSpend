"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BankBadge, Button, cx, Dialog, Icon, IconButton, TextField } from "@/components/ui";
import { api } from "@/lib/client/api";
import { dateLabel, monthLabel, plural } from "@/lib/client/format";
import type { UploadController } from "@/lib/client/uploadController";
import {
  bringsCards, canSaveAll, describeStatement, drafts, draftsToCount, failedChecks, oldestFirst, savedImportIds, uploadStep,
  type UploadFile, type UploadState,
} from "@/lib/client/uploadSession";
import { useLoad } from "@/lib/client/useLoad";
import type { ParsedStatement, StatementType } from "@/shared/types";
import { FixRows } from "./FixRows";
import { StatementSum } from "./StatementSum";

const BANK: Record<StatementType, string> = { ocbc: "OCBC", dbs: "DBS", tiger: "Tiger Brokers" };

export function UploadFlow({ state, controller, dragging, onClose, onSaved }: {
  state: UploadState;
  controller: UploadController;
  dragging: boolean;
  onClose: () => void;
  onSaved: (importIds: number[], cards: boolean) => void;
}) {
  const step = uploadStep(state);
  const picker = useRef<HTMLInputElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const [hint, setHint] = useState("");

  useEffect(() => {
    if (step !== "saved") return;
    const saved = controller.getState();
    controller.reset();
    onSaved(savedImportIds(saved), bringsCards(saved));
  }, [step, controller, onSaved]);

  const ready = canSaveAll(state);
  // Enter goes on.
  useEffect(() => { if (ready) save.current?.focus({ preventScroll: true }); }, [ready]);

  const close = () => {
    if (!drafts(controller.getState()).length) controller.reset();
    onClose();
  };
  const choose = () => picker.current?.click();
  // The rows can be changed on the preview page, so what is held here goes and is read again under "Not saved yet".
  const leave = () => {
    controller.reset();
    onClose();
  };
  const waiting = drafts(state);
  const reading = state.files.some((f) => f.status === "reading" || f.status === "checking");
  const saving = state.files.some((f) => f.status === "saving");
  const failed = waiting.filter((f) => failedChecks(f).length > 0);
  // Counted together, so that a shop in two files is one card. A change to any draft asks again.
  const ids = draftsToCount(state);
  const counted = useLoad(ids && `to-review ${ids.join(",")}`, (signal) => api.countToReview(ids!, signal));
  const cards = ids ? counted.data?.toReview ?? null : null;
  // Every file was uploaded before: nothing is wrong, so no warning.
  const seen = state.files.length > 0 && state.files.every((f) => f.code === "duplicate_file");

  const title = step === "drop" ? "Upload statements"
    : reading ? "Reading your statements"
    : failed.length ? "One row needs a look"
    : seen ? `You already uploaded ${state.files.length === 1 ? "this" : "these"}`
    : !waiting.length ? "I cannot use these files"
    : "All recognised";

  const footer = step === "drop" ? undefined : !waiting.length ? (
    <>
      <Button variant="quiet" onClick={close}>Close</Button>
      <Button variant="primary" onClick={choose}>Choose another PDF</Button>
    </>
  ) : (
    <>
      <p className="mr-auto text-small text-muted" role="status">
        {hint || (cards !== null && !reading ? `${plural(cards, "card")} to review` : "")}
      </p>
      <Button variant="quiet" onClick={choose}>Add a PDF</Button>
      <Button ref={save} variant="primary" notReady={!ready} busy={saving}
        onClick={() => {
          if (!ready) return setHint(failed.length ? "Fix the row, or choose Save anyway and say why." : "Still reading.");
          setHint("");
          void controller.saveAll();
        }}>
        Save {plural(waiting.length, "statement")}
      </Button>
    </>
  );

  return (
    <Dialog open onClose={close} size="medium" title={title} footer={footer}>
      <input ref={picker} type="file" accept="application/pdf,.pdf" multiple hidden aria-label="Choose PDF statements"
        onChange={(e) => { void controller.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      {step === "drop" ? (
        <>
          <button type="button" data-autofocus onClick={choose}
            className={cx("grid w-full justify-items-center gap-2 rounded-lg border border-dashed border-field px-4 py-10 text-center hover:bg-hover",
              dragging && "border-accent! bg-selected")}>
            <span className="mb-2 flex gap-2.5"><BankBadge bank="ocbc" size={46} /><BankBadge bank="dbs" size={46} /><BankBadge bank="tiger" size={46} /></span>
            <strong className="text-dialog">Drop your PDFs here</strong>
            <span className="text-muted">or click to choose them</span>
          </button>
          {state.leftovers.length > 0 && (
            <section className="mt-6" aria-label="Uploads not saved yet">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3">
                <h3>Not saved yet</h3>
                {state.leftovers.length > 1 && (
                  <Button variant="link" onClick={() => void controller.resume(oldestFirst(state.leftovers).map((d) => d.id))}>
                    Continue with all
                  </Button>
                )}
              </div>
              <ul>
                {state.leftovers.map((draft) => (
                  <li key={draft.id} className="flex flex-wrap items-center gap-3 border-t border-hairline py-2">
                    <BankBadge bank={draft.type} />
                    <span className="min-w-0 flex-1">{BANK[draft.type]}, {monthLabel(draft.periodEnd)}
                      <span className="block text-small text-muted wrap-anywhere">{draft.fileName}</span></span>
                    <Button variant="link" onClick={() => void controller.resume([draft.id])}>Continue</Button>
                    <Button variant="quiet" onClick={() => void controller.discard(draft.id)}>Discard</Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        <ul className={cx(dragging && "rounded-lg outline-2 outline-accent outline-dashed")}>
          {state.files.map((file) => <FileLine key={file.id} file={file} controller={controller} onLeave={leave} />)}
        </ul>
      )}
    </Dialog>
  );
}

function FileLine({ file, controller, onLeave }: { file: UploadFile; controller: UploadController; onLeave: () => void }) {
  const [open, setOpen] = useState(false);
  const failed = failedChecks(file);
  const [wasWrong, setWasWrong] = useState(false);
  if (failed.length && !wasWrong) setWasWrong(true);
  const statement = file.preview?.statement;
  const duplicate = file.code === "duplicate_file";
  const bank = useEarlierBank(duplicate ? file.fileName : null) ?? file.type;

  if (file.status === "rejected" || !statement || !file.type) {
    const rejected = file.status === "rejected";
    return (
      <li className="flex items-start gap-3 border-t border-hairline py-3 first:border-t-0">
        <BankBadge bank={bank} />
        <div className="min-w-0 flex-1">
          <b className="wrap-anywhere">{file.fileName}</b>
          {rejected ? <p className={cx("mt-0.5", duplicate ? "text-muted" : "text-warn")}>{file.message}</p>
            : file.message ? <p className="mt-0.5 text-warn">{file.message}</p>
            : <p className="text-small text-muted">Reading…</p>}
        </div>
        {(rejected || file.message) && <IconButton icon="close" label={`Remove ${file.fileName}`} onClick={() => void controller.remove(file.id)} />}
      </li>
    );
  }

  const facts = describeStatement(statement);
  const duplicates = (file.preview!.duplicates.length + file.preview!.brokerDuplicates.length);
  return (
    <li className="border-t border-hairline py-2 first:border-t-0">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-1 text-left hover:bg-hover">
          <BankBadge bank={file.type} />
          <b className="whitespace-nowrap">{BANK[file.type]}</b>
          <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 text-small text-muted">
            <span>Account {facts.last4.join(", ")}</span>
            <span>{monthLabel(facts.to)}</span>
            <span>{plural(facts.count, file.type === "tiger" ? "entry" : "transaction", file.type === "tiger" ? "entries" : "transactions")}</span>
          </span>
          {file.status === "saving" ? <span className="text-small text-muted">Saving…</span>
            : file.status === "saved" ? <span className="text-small text-ok">Saved</span>
            : failed.length ? <strong className="text-warn">{failed[0]!.rowSeq !== null ? `Row ${failed[0]!.rowSeq}` : "Check failed"}</strong>
            : <Icon name="tick" label="Checks passed" className="mr-2 text-ok" />}
        </button>
        {file.status !== "saved" && <IconButton icon="close" label={`Remove ${file.fileName}`} onClick={() => void controller.remove(file.id)} />}
      </div>
      {open && (
        <div className="pt-1 pl-11 text-small text-muted">
          <StatementSum statement={statement} />
          <p className="wrap-anywhere">{file.fileName}, {dateLabel(facts.from)} to {dateLabel(facts.to)}</p>
        </div>
      )}
      {duplicates > 0 && <p className="pl-11 text-small text-muted">{plural(duplicates, "row is", "rows are")} already recorded and will not be added again.</p>}
      <Notes statement={statement} />
      {file.message && <p role="alert" className="pl-11 text-warn">{file.message}</p>}
      {wasWrong && file.status !== "saved" && <FixRows file={file} statement={statement} controller={controller} />}
      {failed.length > 0 && file.status !== "saved" && (
        <div className="mt-3">
          <p>
            <Link href={`/imports/${file.importId}`} onClick={onLeave} className="font-medium text-accent-ink underline underline-offset-3">
              See all rows
            </Link>
          </p>
          {file.overrideReason === null
            ? <Button variant="link" onClick={() => controller.override(file.id, "")}>Save anyway</Button>
            : <TextField label="Why save it anyway?" placeholder="A short reason" value={file.overrideReason} autoFocus
                onChange={(reason) => controller.override(file.id, reason)} />}
        </div>
      )}
    </li>
  );
}

/** The bank of the earlier upload with this file name; null when unknown or the name was used for several. */
function useEarlierBank(fileName: string | null): StatementType | null {
  const imports = useLoad(fileName && `earlier ${fileName}`, api.listImports).data;
  const types = new Set(imports?.filter((i) => i.fileName === fileName && i.status === "saved").map((i) => i.type));
  return types.size === 1 ? [...types][0]! : null;
}

/** Everything the reader could not use is shown, never dropped. */
function Notes({ statement }: { statement: ParsedStatement }) {
  const notes = [
    ...statement.warnings.map((w) => ({ text: w.message, raw: w.text, page: w.page })),
    ...(statement.type === "tiger"
      ? statement.unknownSections.map((s) => ({ text: `The section "${s.title}" was not read.`, raw: s.text, page: s.page }))
      : []),
  ];
  if (!notes.length) return null;
  return (
    <ul className="mt-1 pl-11 text-small">
      {notes.map((n, i) => (
        <li key={i} className="text-warn">
          {n.text}{n.page !== null && ` (page ${n.page})`}
          {n.raw && <pre className="max-h-28 overflow-auto font-mono text-caption whitespace-pre text-muted">{n.raw}</pre>}
        </li>
      ))}
    </ul>
  );
}
