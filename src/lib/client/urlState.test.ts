import { describe, expect, it } from "vitest";
import type { TxFilter } from "@/shared/types";
import * as u from "./urlState";

describe("URL state", () => {
  it("round-trips a full filter", () => {
    const filter: TxFilter = {
      accountId: 2, from: "2026-07-03", to: "2026-09-30", q: "kopi & toast", categoryId: 3, personId: 4, tagId: 5,
      merchantId: 6, treatment: "pass_through", direction: "out", paymentType: "NETS QR", status: "filed",
      filedBy: "auto", minCents: 0, maxCents: 5000, counts: "spent", importId: 7, sort: "amount", order: "asc",
    };
    const href = u.transactionsHref(filter);
    expect(u.toTxFilter(u.parseUrlState(href.split("?")[1]!))).toEqual(filter);
  });

  it("writes whole months and years shortly, and leaves defaults out", () => {
    expect(u.transactionsHref({ accountId: "all", from: "2026-02-01", to: "2026-02-28" })).toBe("/transactions?month=2026-02");
    expect(u.transactionsHref({ from: "2026-01-01", to: "2026-12-31" })).toBe("/transactions?year=2026");
    expect(u.urlQuery({ account: "all", period: null, filter: {} })).toBe("");
  });

  it("ignores what it cannot read", () => {
    const state = u.parseUrlState("?account=x&month=2026-13&from=2026-02-30&to=2026-03-01&status=no&categoryId=1.5&q=");
    expect(state).toEqual({ account: "all", period: null, filter: {} });
    expect(u.parseUrlState("from=2026-03-09&to=2026-03-01").period).toEqual({ mode: "range", from: "2026-03-01", to: "2026-03-09" });
  });

  it("keeps account and period between pages but not the filters", () => {
    const state = u.parseUrlState("account=2&month=2026-10&q=abc&counts=spent");
    expect(u.pageHref("/", state)).toBe("/?account=2&month=2026-10");
    expect(u.toTxFilter({ ...state, period: null }, "2026-09")).toMatchObject({ from: "2026-09-01", to: "2026-09-30" });
  });

  it("steps and switches periods", () => {
    expect(u.stepMonth("2026-01", -1)).toBe("2025-12");
    expect(u.withMode("year", { mode: "month", month: "2026-10" })).toEqual({ mode: "year", year: "2026" });
    expect(u.withMode("month", { mode: "year", year: "2026" })).toEqual({ mode: "month", month: "2026-12" });
    expect(u.withMode("range", { mode: "month", month: "2028-02" })).toEqual({ mode: "range", from: "2028-02-01", to: "2028-02-29" });
  });

  it("gives the filter behind each number", () => {
    const base = { accountId: 2 as const, from: "2026-10-01", to: "2026-10-31" };
    expect(u.drill.category(base, null)).toMatchObject({ status: "unreviewed", counts: "spent", accountId: 2 });
    expect(u.drill.category(base, 3, "in")).toMatchObject({ categoryId: 3, counts: "in" });
    expect(u.drill.upToDay(base, "2026-09", 31)).toMatchObject({ from: "2026-09-01", to: "2026-09-30" });
    expect(u.drill.autoFiled(base, "2026-02")).toEqual({ accountId: 2, from: "2026-02-01", to: "2026-02-28", filedBy: "auto" });
  });
});
