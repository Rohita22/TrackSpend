"use client";
import { useRef, useState } from "react";
import { PageHeader } from "@/components/shell";
import { Button, Dialog, EmptyState, ErrorState, toast } from "@/components/ui";
import { Loading, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { instantLabel } from "@/lib/client/format";
import { useBackups } from "@/lib/client/queries";
import type { BackupInfo } from "@/shared/types";

const WHY: Record<BackupInfo["reason"], string> = {
  before_import: "Before an upload", manual: "Made by you", before_restore: "Before a restore",
  before_migration: "Before an update", before_undo: "Before an undo",
};
const size = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

type Source = { name: string; label: string } | { file: File; label: string };

export function BackupScreen() {
  const backups = useBackups();
  const make = useSave();
  const restore = useSave();
  const [source, setSource] = useState<Source | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { data, error, refresh } = backups;

  const close = () => { setSource(null); restore.setError(null); };
  const confirm = async () => {
    const from = "file" in source! ? { file: source.file } : { name: source!.name };
    if (await restore.run(() => api.restoreBackup(from))) {
      toast("Restored. What you had before is backed up.");
      close();
    }
  };

  return (
    <>
      <PageHeader title="Backup">
        <a href={api.exportBackupUrl()} download
          className="inline-flex min-h-9 items-center rounded-md border border-line px-3.5 font-medium hover:border-field hover:bg-hover">
          Export everything
        </a>
        <Button busy={make.busy} onClick={() => void make.run(async () => { await api.createBackup(); toast("Backed up."); })}>
          Back up now
        </Button>
      </PageHeader>
      <Problem text={make.error} className="mb-3" />
      {error ? <ErrorState message={error} onRetry={refresh} />
        : !data ? <Loading rows={5} />
          : !data.length ? (
            <EmptyState title="No backups yet">One is made before every upload, and you can make one at any time.</EmptyState>
          ) : (
            <ul aria-label="Backups">
              {data.map((b) => (
                <li key={b.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-t border-hairline py-1.75 first:border-t-0 md:grid-cols-[14rem_minmax(0,1fr)_6rem_auto]">
                  <span className="font-medium">{instantLabel(b.createdAt)}</span>
                  <span className="col-start-1 row-start-2 text-muted md:col-start-auto md:row-start-auto">{WHY[b.reason]}<span className="md:hidden">, {size(b.bytes)}</span></span>
                  <span className="hidden text-right text-muted md:block">{size(b.bytes)}</span>
                  <Button className="col-start-2 row-span-2 row-start-1 md:col-start-auto md:row-span-1 md:row-start-auto"
                    aria-label={`Restore the backup of ${instantLabel(b.createdAt)}`}
                    onClick={() => setSource({ name: b.name, label: `the backup of ${instantLabel(b.createdAt)}` })}>
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          )}
      <div className="mt-6">
        <Button variant="link" onClick={() => picker.current?.click()}>Restore from a file</Button>
        <input ref={picker} type="file" accept=".db,.sqlite" hidden aria-label="Backup file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setSource({ file, label: file.name });
            e.target.value = "";
          }} />
      </div>
      <Dialog open={source !== null} onClose={close} size="small" title="Restore this backup?"
        footer={<>
          <Button variant="quiet" onClick={close}>Cancel</Button>
          <Button variant="danger" busy={restore.busy} onClick={() => void confirm()}>Restore this backup</Button>
        </>}>
        <p className="wrap-anywhere">Everything goes back to how it was in {source?.label}. What you have now is backed up first.</p>
        <Problem text={restore.error} className="mt-3" />
      </Dialog>
    </>
  );
}
