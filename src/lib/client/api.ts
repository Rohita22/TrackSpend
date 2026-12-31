/** One typed function per endpoint in contract section 4. */
import type {
  Account, ApiError, BackupInfo, Category, CategoryKind, DashboardData, DepositRow, Direction, DividendRow, FileInput,
  FxRow, ImportPreview, ImportRecord, ImportSummary, InvestmentsData, InvestmentTable, IsoDate, MerchantKind,
  MerchantRow, ParsedStatement, PaybackCandidates, RebateRow, ReviewQueue, TradeRow, Transaction, TransferSuggestion, Treatment, TxFilter,
  UndoImpact, UploadResult,
} from "@/shared/types";
import type { Cents } from "@/shared/money";
import { changes } from "./changes";
import { filterParams } from "./urlState";

export class ApiRequestError extends Error {
  override name = "ApiRequestError";
  constructor(
    message: string,
    /** HTTP status; 0 when the app could not be reached. */
    readonly status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Please try again.";

export const isAbort = (error: unknown) => (error as { name?: unknown } | null)?.name === "AbortError";

export interface NewTransaction extends FileInput {
  accountId: number;
  date: IsoDate;
  direction: Direction;
  amountCents: Cents;
  merchantName: string;
}

/** date, amountCents, direction and accountId are accepted for rows added by hand only. */
export type TransactionEdit = Partial<NewTransaction> & { scope?: "once" | "always"; updatePast?: boolean };

export interface BulkEdit {
  ids: number[];
  categoryId?: number;
  treatment?: Treatment;
  addTags?: string[];
  personName?: string | null;
}

export interface TransactionList {
  rows: Transaction[];
  total: number;
  countedCents: Cents;
  inCents: Cents;
  outCents: Cents;
}

export interface InvestmentRows {
  trades: TradeRow;
  deposits: DepositRow;
  rebates: RebateRow;
  fx: FxRow;
  dividends: DividendRow;
}

export type InvestmentFields<T extends InvestmentTable> =
  Partial<Omit<InvestmentRows[T], "id" | "importId" | "edited" | "match">> & { name?: string; settleDate?: IsoDate | null };

export interface DashboardQuery {
  account?: number | "all";
  from?: IsoDate;
  to?: IsoDate;
}

export interface FileResult {
  alsoFiled: Transaction[];
  queue: ReviewQueue;
}

type Params = Record<string, string | number | undefined>;

const withQuery = (path: string, params?: Params | URLSearchParams) => {
  const search = params instanceof URLSearchParams ? params : new URLSearchParams(
    Object.entries(params ?? {}).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])),
  );
  const text = search.toString();
  return text ? `${path}?${text}` : path;
};

interface Options {
  body?: unknown;
  signal?: AbortSignal;
}

export function createApi(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  changed: () => void = changes.emit,
) {
  async function request<T>(method: string, path: string, { body, signal }: Options = {}): Promise<T> {
    const form = body instanceof FormData;
    let response: Response;
    let data: unknown;
    try {
      response = await fetcher(path, {
        method, signal, cache: "no-store",
        headers: body === undefined || form ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      });
      data = await response.json().catch((error: unknown) => {
        if (isAbort(error)) throw error;
        return null;
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new ApiRequestError("The app did not answer. Check that it is still running, then try again.", 0, "network");
    }
    // A conflict means the screen is out of date, so it reloads too.
    if (method !== "GET" && (response.ok || response.status === 409)) changed();
    if (!response.ok) {
      const failure = data as Partial<ApiError> | null;
      throw new ApiRequestError(
        failure?.error ?? "Something went wrong. Please try again.", response.status, failure?.code, failure?.details,
      );
    }
    if (data === null) throw new ApiRequestError("The app sent an answer that could not be read.", response.status);
    return data as T;
  }

  const get = <T>(path: string, signal?: AbortSignal) => request<T>("GET", path, { signal });
  const post = <T>(path: string, body?: unknown) => request<T>("POST", path, { body });
  const patch = <T>(path: string, body: unknown) => request<T>("PATCH", path, { body });
  const put = <T>(path: string, body: unknown) => request<T>("PUT", path, { body });
  const del = <T>(path: string) => request<T>("DELETE", path);
  const formOf = (field: string, files: Blob[]) => {
    const form = new FormData();
    files.forEach((file) => form.append(field, file));
    return form;
  };

  return {
    health: (signal?: AbortSignal) => get<{ ok: true; app: "trackspend" }>("/api/health", signal),

    uploadStatements: (files: File[]) => post<UploadResult[]>("/api/imports", formOf("files", files)),
    listImports: (signal?: AbortSignal) => get<ImportRecord[]>("/api/imports", signal),
    getImport: (id: number, signal?: AbortSignal) => get<ImportPreview>(`/api/imports/${id}`, signal),
    /** Cards these drafts need when saved together. */
    countToReview: (ids: number[], signal?: AbortSignal) =>
      get<{ toReview: number | null }>(`/api/imports/to-review?ids=${ids.join(",")}`, signal),
    updateStatement: (id: number, statement: ParsedStatement) =>
      put<ImportPreview>(`/api/imports/${id}/statement`, statement),
    saveImport: (id: number, input: { override?: boolean; reason?: string } = {}) =>
      post<ImportSummary>(`/api/imports/${id}/save`, input),
    discardImport: (id: number) => del<unknown>(`/api/imports/${id}`),
    getSummary: (id: number, signal?: AbortSignal) => get<ImportSummary>(`/api/imports/${id}/summary`, signal),
    getUndoImpact: (id: number, signal?: AbortSignal) => get<UndoImpact>(`/api/imports/${id}/undo`, signal),
    undoImport: (id: number) => post<{ backup: string }>(`/api/imports/${id}/undo`, { confirm: true }),

    getReviewQueue: (importId?: number, signal?: AbortSignal) =>
      get<ReviewQueue>(withQuery("/api/review", { importId }), signal),
    fileCard: (txId: number, input: FileInput, importId?: number) =>
      post<FileResult>(withQuery(`/api/review/${txId}/file`, { importId }), input),
    skipCard: (txId: number, importId?: number) =>
      post<ReviewQueue>(withQuery(`/api/review/${txId}/skip`, { importId })),
    /** For a card filed or skipped earlier. `input` is the whole new answer: anything left out is cleared. */
    refileCard: (txId: number, input: FileInput, importId?: number) =>
      post<FileResult>(withQuery(`/api/review/${txId}/refile`, { importId }), input),
    undoReview: (importId?: number) => post<ReviewQueue>(withQuery("/api/review/undo", { importId })),

    listTransactions: (filter: TxFilter, page: { limit?: number; offset?: number } = {}, signal?: AbortSignal) => {
      const params = filterParams(filter);
      if (page.limit !== undefined) params.set("limit", String(page.limit));
      if (page.offset !== undefined) params.set("offset", String(page.offset));
      return get<TransactionList>(withQuery("/api/transactions", params), signal);
    },
    getTransaction: (id: number, signal?: AbortSignal) => get<Transaction>(`/api/transactions/${id}`, signal),
    /** How many other filed rows "Always" with `updatePast` would change. */
    countPast: (id: number, choice: { categoryId: number | null; treatment: Treatment }, signal?: AbortSignal) =>
      get<{ count: number }>(`/api/transactions/${id}/past?${new URLSearchParams({
        ...(choice.categoryId === null ? {} : { categoryId: String(choice.categoryId) }), treatment: choice.treatment,
      })}`, signal),
    addTransaction: (input: NewTransaction) => post<Transaction>("/api/transactions", input),
    editTransaction: (id: number, edit: TransactionEdit) =>
      patch<{ tx: Transaction; updatedPast: number }>(`/api/transactions/${id}`, edit),
    deleteTransaction: (id: number) => del<unknown>(`/api/transactions/${id}`),
    bulkEdit: (edit: BulkEdit) => post<{ updated: number }>("/api/transactions/bulk", edit),
    /** A download link, not a request. */
    exportTransactionsUrl: (filter: TxFilter) => withQuery("/api/transactions/export", filterParams(filter)),
    paybackCandidates: (txId: number, query: { q?: string; later?: number; earlier?: number }, signal?: AbortSignal) =>
      get<PaybackCandidates>(withQuery(`/api/transactions/${txId}/payback-candidates`, query), signal),

    transferSuggestions: (signal?: AbortSignal) => get<TransferSuggestion[]>("/api/transfers/suggestions", signal),
    decideTransfer: (outTxId: number, inTxId: number, action: "confirm" | "dismiss") =>
      post<{ ok: true }>("/api/transfers", { outTxId, inTxId, action }),

    listCategories: (signal?: AbortSignal) => get<Category[]>("/api/categories", signal),
    createCategory: (input: { name: string; kind: CategoryKind; color: string }) =>
      post<Category>("/api/categories", input),
    editCategory: (id: number, edit: { name?: string; color?: string; archived?: boolean; sort?: number }) =>
      patch<Category>(`/api/categories/${id}`, edit),
    mergeCategory: (id: number, intoId: number) => post<Category>(`/api/categories/${id}/merge`, { intoId }),

    listMerchants: (q?: string, signal?: AbortSignal) =>
      get<MerchantRow[]>(withQuery("/api/merchants", { q }), signal),
    editMerchant: (id: number, edit: { name?: string; kind?: MerchantKind; alwaysAsk?: boolean }) =>
      patch<MerchantRow>(`/api/merchants/${id}`, edit),
    mergeMerchant: (id: number, intoId: number) => post<MerchantRow>(`/api/merchants/${id}/merge`, { intoId }),
    setRule: (
      id: number, direction: Direction,
      rule: { categoryId: number | null; treatment: Treatment; updatePast?: boolean },
    ) => put<MerchantRow>(`/api/merchants/${id}/rules/${direction}`, rule),
    removeRule: (id: number, direction: Direction) => del<MerchantRow>(`/api/merchants/${id}/rules/${direction}`),

    suggest: (type: "people" | "tags" | "merchants", q: string, signal?: AbortSignal) =>
      get<{ id: number; name: string }[]>(withQuery("/api/suggest", { type, q }), signal),

    listAccounts: (signal?: AbortSignal) => get<Account[]>("/api/accounts", signal),
    renameAccount: (id: number, name: string) => patch<Account>(`/api/accounts/${id}`, { name }),

    getDashboard: ({ account = "all", from, to }: DashboardQuery = {}, signal?: AbortSignal) =>
      get<DashboardData>(withQuery("/api/dashboard", { account, from, to }), signal),

    getInvestments: (signal?: AbortSignal) => get<InvestmentsData>("/api/investments", signal),
    addInvestment: <T extends InvestmentTable>(table: T, fields: InvestmentFields<T>) =>
      post<InvestmentRows[T]>(`/api/investments/${table}`, fields),
    editInvestment: <T extends InvestmentTable>(table: T, id: number, fields: InvestmentFields<T>) =>
      patch<InvestmentRows[T]>(`/api/investments/${table}/${id}`, fields),
    removeInvestment: (table: InvestmentTable, id: number) => del<unknown>(`/api/investments/${table}/${id}`),
    matchDeposit: (id: number, txId: number | null) =>
      post<DepositRow>(`/api/investments/deposits/${id}/match`, { txId }),

    listBackups: (signal?: AbortSignal) => get<BackupInfo[]>("/api/backups", signal),
    createBackup: () => post<BackupInfo>("/api/backups"),
    /** A download link, not a request. */
    exportBackupUrl: () => "/api/backups/export",
    restoreBackup: (from: { name: string } | { file: Blob }) =>
      post<{ restored: true; safetyBackup: string }>(
        "/api/backups/restore", "file" in from ? formOf("file", [from.file]) : from),
  };
}

export type Api = ReturnType<typeof createApi>;
export const api: Api = createApi();
