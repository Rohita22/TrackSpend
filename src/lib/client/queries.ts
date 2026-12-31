"use client";

/** Ready-made hooks, one per thing a screen shows. */
import { useSyncExternalStore } from "react";
import type { Treatment, TxFilter } from "@/shared/types";
import { api, type DashboardQuery } from "./api";
import { createSignal } from "./changes";
import { useLoad } from "./useLoad";
import { filterParams } from "./urlState";

export const useDashboard = (query: DashboardQuery) =>
  useLoad(`dashboard ${query.account ?? "all"} ${query.from ?? ""} ${query.to ?? ""}`,
    (s) => api.getDashboard(query, s));

export const useTransactions = (filter: TxFilter | null, page: { limit?: number; offset?: number } = {}) =>
  useLoad(filter && `transactions ${filterParams(filter)} ${page.limit ?? ""} ${page.offset ?? ""}`,
    (s) => api.listTransactions(filter!, page, s));

export const useTransaction = (id: number | null) =>
  useLoad(id === null ? null : `transaction ${id}`, (s) => api.getTransaction(id!, s));
/** The count behind "fix N others"; 0 until the answer for this very choice is here. */
export function usePastCount(txId: number, choice: { categoryId: number | null; treatment: Treatment } | null) {
  const key = choice && `past ${txId} ${choice.categoryId} ${choice.treatment}`;
  const { data } = useLoad(key, async (s) => ({ key, ...(await api.countPast(txId, choice!, s)) }));
  return data && data.key === key ? data.count : 0;
}

export const useAccounts = () => useLoad("accounts", api.listAccounts);
export const useCategories = () => useLoad("categories", api.listCategories);
export const useImports = () => useLoad("imports", api.listImports);
export const useImport = (id: number | null) =>
  useLoad(id === null ? null : `import ${id}`, (s) => api.getImport(id!, s));
export const useImportSummaries = (ids: number[]) =>
  useLoad(ids.length ? `summaries ${ids.join()}` : null, (s) => Promise.all(ids.map((id) => api.getSummary(id, s))));
export const useUndoImpact = (id: number | null) =>
  useLoad(id === null ? null : `impact ${id}`, (s) => api.getUndoImpact(id!, s));
const holds = createSignal();
let held = false;

/** Reading the queue starts the server's "12 of 31" count, so hold it while statements are being saved. */
export function holdReviewQueue(value: boolean) {
  if (value === held) return;
  held = value;
  holds.emit();
}

/** For the "Finish N cards" link: `data.left`. */
export const useReviewQueue = () => {
  const paused = useSyncExternalStore(holds.subscribe, () => held, () => false);
  return useLoad(paused ? null : "review", (s) => api.getReviewQueue(undefined, s));
};
export const useTransferSuggestions = () => useLoad("transfers", api.transferSuggestions);
export const useMerchants = (q = "") => useLoad(`merchants ${q}`, (s) => api.listMerchants(q, s));
export const useSuggestions = (type: "people" | "tags" | "merchants", q: string | null) =>
  useLoad(q === null ? null : `suggest ${type} ${q}`, (s) => api.suggest(type, q!, s));
export const usePaybackCandidates = (txId: number, q: string, later: number, earlier: number) =>
  useLoad(`candidates ${txId} ${later} ${earlier} ${q}`, (s) => api.paybackCandidates(txId, { q, later, earlier }, s));
export const useInvestments = () => useLoad("investments", api.getInvestments);
export const useBackups = () => useLoad("backups", api.listBackups);
