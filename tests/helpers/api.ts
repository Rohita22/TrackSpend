/** Thin typed client for the HTTP API in docs/contract.md section 4. */
import { expect } from "vitest";
import type {
  Account, Category, CategoryKind, DashboardData, FileInput, ImportPreview, ImportSummary,
  InvestmentsData, MerchantRow, ReviewQueue, Transaction, TxFilter, UploadResult,
} from "@/shared/types";
import type { Server } from "./server";

export interface TxList { rows: Transaction[]; total: number; countedCents: number; inCents: number; outCents: number }

export function client(server: () => Server) {
  const raw = (method: string, path: string, body?: unknown) => {
    const url = server().url;
    const form = body instanceof FormData;
    return fetch(url + path, {
      method,
      headers: { origin: url, ...(body !== undefined && !form ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  };

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await raw(method, path, body);
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  const query = (o: object) =>
    new URLSearchParams(
      Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]),
    ).toString();

  const api = {
    raw,
    call,
    async upload(...files: { name: string; bytes: Uint8Array }[]) {
      const form = new FormData();
      for (const f of files) form.append("files", new Blob([f.bytes.slice()], { type: "application/pdf" }), f.name);
      return call<UploadResult[]>("POST", "/api/imports", form);
    },
    preview: (id: number) => call<ImportPreview>("GET", `/api/imports/${id}`),
    save: (id: number, body: object = {}) => call<ImportSummary>("POST", `/api/imports/${id}/save`, body),
    /** Upload one statement that must pass its checks, and save it. */
    async importPdf(bytes: Uint8Array, name = "statement.pdf"): Promise<ImportSummary> {
      const [result] = await api.upload({ name, bytes });
      if (!result?.ok) throw new Error(`Upload failed: ${result?.message}`);
      const preview = await api.preview(result.importId);
      expect(preview.checks.filter((c) => !c.ok).map((c) => c.message)).toEqual([]);
      return api.save(result.importId);
    },
    /** All matching rows, following offset until `total` is reached. */
    async transactions(filter: TxFilter = {}): Promise<TxList> {
      const rows: Transaction[] = [];
      for (;;) {
        const page = await call<TxList>("GET", `/api/transactions?${query({ ...filter, limit: 200, offset: rows.length })}`);
        rows.push(...page.rows);
        if (rows.length >= page.total || page.rows.length === 0) return { ...page, rows };
      }
    },
    dashboard: (account: number | "all", from: string, to: string) =>
      call<DashboardData>("GET", `/api/dashboard?${query({ account, from, to })}`),
    investments: () => call<InvestmentsData>("GET", "/api/investments"),
    accounts: () => call<Account[]>("GET", "/api/accounts"),
    async accountId(bank: "OCBC" | "DBS") {
      const found = (await api.accounts()).find((a) => a.bank.toUpperCase() === bank);
      if (!found) throw new Error(`No ${bank} account`);
      return found.id;
    },
    categories: () => call<Category[]>("GET", "/api/categories"),
    async category(name: string, kind: CategoryKind = "spending") {
      const found = (await api.categories()).find((c) => c.name === name && c.kind === kind);
      if (!found) throw new Error(`No category ${name} (${kind})`);
      return found.id;
    },
    merchants: () => call<MerchantRow[]>("GET", "/api/merchants"),
    queue: () => call<ReviewQueue>("GET", "/api/review"),
    file: (txId: number, input: FileInput) =>
      call<{ alsoFiled: Transaction[]; queue: ReviewQueue }>("POST", `/api/review/${txId}/file`, input),
    patch: (txId: number, body: object) =>
      call<{ tx: Transaction; updatedPast: number }>("PATCH", `/api/transactions/${txId}`, body),
    /** Set a treatment on a row whether or not it has been reviewed. */
    async setTreatment(tx: Transaction, treatment: FileInput["treatment"]) {
      if (tx.status === "unreviewed") await api.file(tx.id, { categoryId: null, treatment });
      else await api.patch(tx.id, { treatment, scope: "once" });
    },
    /** Rows whose original bank text contains `text`, oldest first. */
    async rows(text: string) {
      const all = (await api.transactions({ sort: "date", order: "asc" })).rows;
      return all.filter((t) => t.rawText.includes(text));
    },
  };
  return api;
}

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
