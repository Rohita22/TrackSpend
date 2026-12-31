/** The upload pop-up as a pure reducer: several files, a result each, checks, corrections and override. */
import type {
  CheckResult, ImportPreview, ImportRecord, ImportSummary, ParsedBankRow, ParsedStatement, StatementType, Transaction, TransferSuggestion, UploadResult, InvestmentTable,
} from "@/shared/types";
import { percent } from "./format";

export type FileStatus = "reading" | "checking" | "ready" | "saving" | "saved" | "rejected";

export interface UploadFile {
  id: string;
  fileName: string;
  status: FileStatus;
  importId: number | null;
  type: StatementType | null;
  preview: ImportPreview | null;
  /** Why a file was rejected. */
  code: Extract<UploadResult, { ok: false }>["code"] | null;
  /** A rejection, or what went wrong with a correction or save. */
  message: string | null;
  /** Null until "Save anyway"; then the reason, which may not be empty. */
  overrideReason: string | null;
  /** Transactions this file left waiting for an answer when it was saved. */
  unreviewed: number;
}

export interface UploadState {
  files: UploadFile[];
  /** Uploads left unsaved from before; offer to resume or discard. */
  leftovers: ImportRecord[];
  nextId: number;
}

export const initialUpload: UploadState = { files: [], leftovers: [], nextId: 1 };

export type UploadAction =
  | { type: "added"; names: string[] }
  | { type: "results"; ids: string[]; results: UploadResult[] }
  | { type: "uploadFailed"; ids: string[]; message: string }
  | { type: "preview"; id: string; preview: ImportPreview }
  | { type: "problem"; id: string; message: string }
  | { type: "override"; id: string; reason: string | null }
  | { type: "saving"; id: string }
  | { type: "saved"; id: string; unreviewed: number }
  | { type: "removed"; id: string }
  | { type: "leftovers"; imports: ImportRecord[] }
  | { type: "resume"; importIds: number[] }
  | { type: "discarded"; importId: number }
  | { type: "reset" };

const file = (id: string, fileName: string, patch: Partial<UploadFile> = {}): UploadFile => ({
  id, fileName, status: "reading", importId: null, type: null, preview: null, code: null, message: null,
  overrideReason: null, unreviewed: 0, ...patch,
});

export function uploadReducer(s: UploadState, a: UploadAction): UploadState {
  const change = (id: string, patch: Partial<UploadFile>) =>
    ({ ...s, files: s.files.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  switch (a.type) {
    case "added": {
      const added = a.names.map((name, i) => file(`f${s.nextId + i}`, name));
      // A new drop replaces what was only shown: rejected and finished files.
      const kept = s.files.filter((f) => f.status !== "rejected" && f.status !== "saved");
      return { ...s, files: [...kept, ...added], nextId: s.nextId + a.names.length };
    }
    case "results": {
      let next = s.files;
      a.ids.forEach((id, i) => {
        const r = a.results[i];
        next = next.flatMap((f) => {
          if (f.id !== id) return [f];
          if (!r) return [{ ...f, status: "rejected" as const, code: "parse_error" as const, message: "No answer for this file." }];
          if (!r.ok) return [{ ...f, status: "rejected" as const, code: r.code, message: r.message }];
          // The same draft dropped twice is one file.
          if (next.some((o) => o.id !== id && o.importId === r.importId)) return [];
          return [{ ...f, status: "checking" as const, importId: r.importId, type: r.type }];
        });
      });
      const ids = new Set(next.map((f) => f.importId));
      return { ...s, files: next, leftovers: s.leftovers.filter((l) => !ids.has(l.id)) };
    }
    case "uploadFailed":
      return {
        ...s,
        files: s.files.map((f) =>
          (a.ids.includes(f.id) ? { ...f, status: "rejected", code: "parse_error", message: a.message } : f)),
      };
    case "preview":
      return change(a.id, {
        status: "ready", preview: a.preview, message: null, type: a.preview.import.type,
        // A correction that fixes the checks makes the override pointless.
        ...(a.preview.checksOk ? { overrideReason: null } : {}),
      });
    case "problem":
      return change(a.id, { status: "ready", message: a.message });
    case "override":
      return change(a.id, { overrideReason: a.reason });
    case "saving":
      return change(a.id, { status: "saving", message: null });
    case "saved":
      return change(a.id, { status: "saved", unreviewed: a.unreviewed });
    case "removed":
      return { ...s, files: s.files.filter((f) => f.id !== a.id) };
    case "leftovers": {
      const here = new Set(s.files.map((f) => f.importId));
      return { ...s, leftovers: a.imports.filter((i) => i.status === "draft" && !here.has(i.id)) };
    }
    case "resume": {
      // In the order asked for.
      const chosen = a.importIds.flatMap((id) => s.leftovers.find((l) => l.id === id) ?? []);
      return {
        files: [...s.files, ...chosen.map((l, i) =>
          file(`f${s.nextId + i}`, l.fileName, { status: "checking", importId: l.id, type: l.type }))],
        leftovers: s.leftovers.filter((l) => !a.importIds.includes(l.id)),
        nextId: s.nextId + chosen.length,
      };
    }
    case "discarded":
      return {
        ...s, leftovers: s.leftovers.filter((l) => l.id !== a.importId),
        files: s.files.filter((f) => f.importId !== a.importId),
      };
    case "reset":
      return { ...initialUpload, leftovers: s.leftovers, nextId: s.nextId };
  }
}

/* ---------------------------------------------------------------- selectors */

/** Unsaved uploads by month, so that they are saved in the order the months happened. */
export const oldestFirst = (list: ImportRecord[]) =>
  [...list].sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || a.id - b.id);

/** Files waiting to be saved. */
export const drafts = (s: UploadState) => s.files.filter((f) => f.status !== "rejected" && f.status !== "saved");

export const failedChecks = (f: UploadFile): CheckResult[] => f.preview?.checks.filter((c) => !c.ok) ?? [];

const savable = (f: UploadFile) =>
  f.status === "ready" && !!f.preview && (f.preview.checksOk || !!f.overrideReason?.trim());

export const canSaveAll = (s: UploadState) => drafts(s).length > 0 && drafts(s).every(savable);

/** The drafts to ask "N cards to review" about, once every one is checked. */
export function draftsToCount(s: UploadState): number[] | null {
  const files = drafts(s);
  return files.length && files.every((f) => f.preview) ? files.map((f) => f.importId!) : null;
}

export const savedImportIds = (s: UploadState) =>
  s.files.flatMap((f) => (f.status === "saved" && f.importId !== null ? [f.importId] : []));

/** Whether the saved files brought anything to answer. Cards from earlier uploads do not count. */
export const bringsCards = (s: UploadState) => s.files.some((f) => f.status === "saved" && f.unreviewed > 0);

/** "drop": nothing chosen. "files": reading, checking or saving. "saved": on to the review cards. */
export function uploadStep(s: UploadState): "drop" | "files" | "saved" {
  if (!s.files.length) return "drop";
  return drafts(s).length === 0 && savedImportIds(s).length > 0 ? "saved" : "files";
}

/* -------------------------------------------------------------- corrections */

export type RowPatch = Partial<Pick<ParsedBankRow, "date" | "direction" | "amountCents" | "balanceCents" | "rawText">>;

/** A copy of a bank statement with one row changed, or removed when `patch` is null. */
export function correctRow(
  statement: ParsedStatement, accountIndex: number, rowSeq: number, patch: RowPatch | null,
): ParsedStatement {
  if (statement.type === "tiger") return statement;
  return {
    ...statement,
    accounts: statement.accounts.map((account, i) => (i !== accountIndex ? account : {
      ...account,
      rows: account.rows.flatMap((r) => (r.seq !== rowSeq ? [r] : patch ? [{ ...r, ...patch }] : [])),
    })),
  };
}

/** The failing row with the rows around it, for the preview. */
export function rowsAround(statement: ParsedStatement, check: CheckResult, around = 2): ParsedBankRow[] {
  if (statement.type === "tiger" || check.accountIndex === null) return [];
  const rows = statement.accounts[check.accountIndex]?.rows ?? [];
  const at = rows.findIndex((r) => r.seq === check.rowSeq);
  return at < 0 ? [] : rows.slice(Math.max(0, at - around), at + around + 1);
}

/** The facts on a file's line: account ending, period and size. */
export function describeStatement(statement: ParsedStatement): { last4: string[]; from: string; to: string; count: number } {
  if (statement.type === "tiger") {
    const count = statement.trades.length + statement.cashMoves.length + statement.fx.length
      + statement.rebates.length + statement.dividends.length;
    return { last4: [statement.accountNumber.slice(-4)], from: statement.periodStart, to: statement.periodEnd, count };
  }
  return {
    last4: statement.accounts.map((a) => a.accountNumber.slice(-4)),
    from: statement.accounts.map((a) => a.periodStart).sort()[0] ?? "",
    to: statement.accounts.map((a) => a.periodEnd).sort().at(-1) ?? "",
    count: statement.accounts.reduce((n, a) => n + a.rows.length, 0),
  };
}

/* ------------------------------------------------------------------ summary */

export interface SessionSummary {
  rows: number;
  autoCount: number;
  autoPercent: number;
  /** Newest first. */
  autoFiled: Transaction[];
  skipped: Transaction[];
  ownTransfers: TransferSuggestion[];
  transferSuggestions: TransferSuggestion[];
  filedByUser: number;
  unreviewed: number;
}

/** One summary for all files of an upload; a pair seen from both imports counts once. */
export function combineSummaries(list: ImportSummary[]): SessionSummary {
  const unique = <T>(items: T[], id: (item: T) => number) => [...new Map(items.map((i) => [id(i), i])).values()];
  const newest = (txs: Transaction[]) => unique(txs, (t) => t.id).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const sum = (read: (s: ImportSummary) => number) => list.reduce((n, s) => n + read(s), 0);
  const rows = sum((s) => s.import.counts.rows);
  const autoCount = sum((s) => s.import.counts.autoFiled);
  return {
    rows, autoCount, autoPercent: percent(autoCount, rows),
    autoFiled: newest(list.flatMap((s) => s.autoFiled)),
    skipped: newest(list.flatMap((s) => s.skipped)),
    ownTransfers: unique(list.flatMap((s) => s.ownTransfers), (p) => p.outTx.id),
    transferSuggestions: unique(list.flatMap((s) => s.transferSuggestions), (p) => p.outTx.id * 1e7 + p.inTx.id),
    filedByUser: sum((s) => s.filedByUser),
    unreviewed: sum((s) => s.unreviewed),
  };
}

const BROKER_WORDS: Record<InvestmentTable, [one: string, many: string]> = {
  trades: ["trade", "trades"],
  deposits: ["deposit or withdrawal", "deposits and withdrawals"],
  rebates: ["rebate", "rebates"],
  fx: ["currency conversion", "currency conversions"],
  dividends: ["dividend", "dividends"],
};

/** What Tiger uploads added, such as ["3 trades", "1 rebate"]. Null when no import says what it added. */
export function brokerAdded(list: Pick<ImportSummary, "brokerAdded">[]): string[] | null {
  const added = list.flatMap((s) => s.brokerAdded ?? []);
  if (!added.length) return null;
  return (Object.keys(BROKER_WORDS) as InvestmentTable[]).flatMap((table) => {
    const n = added.reduce((sum, a) => sum + a[table], 0);
    return n ? [`${n} ${BROKER_WORDS[table][n === 1 ? 0 : 1]}`] : [];
  });
}
