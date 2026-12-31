"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import { api } from "./api";
import { parseUrlState, urlQuery, type UrlState } from "./urlState";
import { useLoad } from "./useLoad";

/** The page using this needs a `<Suspense>` above it (Next's rule for `useSearchParams`). */
export function useUrlState() {
  const search = useSearchParams().toString();
  const pathname = usePathname();
  const router = useRouter();
  const state = useMemo(() => parseUrlState(search), [search]);

  /** Changes part of the address. `replace` for typing in a search box, so Back is not one letter at a time. */
  const setState = useCallback((patch: Partial<UrlState>, how: "push" | "replace" = "push") => {
    // Read from the address bar, so two calls in a row do not undo each other.
    const next = { ...parseUrlState(window.location.search), ...patch };
    router[how](pathname + urlQuery(next), { scroll: false });
  }, [pathname, router]);

  return { state, setState };
}

/** First and last transaction date, for the month, year and date pickers. Null while there are none. */
export const useDataRange = () =>
  useLoad("data range", async (s) => {
    const edge = async (order: "asc" | "desc") =>
      (await api.listTransactions({ sort: "date", order }, { limit: 1 }, s)).rows[0]?.date;
    const [first, last] = await Promise.all([edge("asc"), edge("desc")]);
    return first && last ? { first, last } : null;
  });
