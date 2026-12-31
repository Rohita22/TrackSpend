/** Money rules (contract section 3) with made-up statements. Tests in this file build on each other. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transaction, TxFilter } from "@/shared/types";
import { client, sum } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { card, dbsCard, dbsPdf, fromPerson, ocbcPdf, payNowPerson, toTiger } from "../helpers/statements";

const OCT = ["2025-10-01", "2025-10-31"] as const;
const NOV = ["2025-11-01", "2025-11-30"] as const;

describe.skipIf(!API_ENABLED)("money rules", () => {
  let server: Server;
  const api = client(() => server);
  let ocbc: number;
  let dbs: number;
  let food: number;
  let shopping: number;

  beforeAll(async () => {
    server = await startServer();
    await api.importPdf(ocbcPdf({ month: "2025-10", opening: 500_000, rows: [
      card("2025-10-05", "MEERKAT DINER", 3000),
      card("2025-10-06", "GIRAFFE DEPARTMENT STORE", 10_000),
    ] }));
    await api.importPdf(ocbcPdf({ month: "2025-11", opening: 487_000, rows: [
      fromPerson("2025-11-02", "PAYER ALPHA", 1300),
      fromPerson("2025-11-03", "PAYER BETA", 2000),
      card("2025-11-04", "MEERKAT DINER", 4000),
      payNowPerson("2025-11-10", "SELF TRANSFER PLACEHOLDER", 25_000),
      toTiger("2025-11-12", 50_000),
    ] }));
    await api.importPdf(dbsPdf({ month: "2025-11", opening: 1000, rows: [
      { date: "2025-11-11", type: "Advice Funds Transfer", details: ["IB:SELF TRANSFER PLACEHOLDER"], in: 25_000 },
      dbsCard("2025-11-15", "IGUANA GROCER", 2500),
    ] }));
    ocbc = await api.accountId("OCBC");
    dbs = await api.accountId("DBS");
    food = await api.category("Food & Drinks");
    shopping = await api.category("Shopping");
  }, 60_000);
  afterAll(async () => server?.stop());

  const row = async (text: string, month = "2025-"): Promise<Transaction> => {
    const found = (await api.rows(text)).find((t) => t.date.startsWith(month));
    if (!found) throw new Error(`No row ${text}`);
    return found;
  };
  const headline = async (account: number | "all", [from, to]: readonly [string, string]) => {
    const h = (await api.dashboard(account, from, to)).headline;
    return { spent: h.spentCents, in: h.inCents, invested: h.investedCents };
  };

  it("counts unreviewed rows so headlines match the statement, and says how many there are", async () => {
    const d = await api.dashboard(ocbc, ...NOV);
    // The 250.00 pair is marked as an own transfer on save, so it is already left out.
    expect(await headline(ocbc, NOV)).toEqual({ spent: 4000, in: 3300, invested: 50_000 });
    expect(d.unreviewed.count).toBeGreaterThan(0);
  });

  it("an own transfer changes none of the totals and shows as moved between accounts", async () => {
    const pair = (await api.rows("SELF TRANSFER PLACEHOLDER")).sort((x, y) => x.date.localeCompare(y.date));
    expect(pair.map((t) => [t.accountId, t.direction, t.treatment, t.filedBy]))
      .toEqual([[ocbc, "out", "own_transfer", "auto"], [dbs, "in", "own_transfer", "auto"]]);
    expect(await api.call("GET", "/api/transfers/suggestions")).toEqual([]);
    expect(await headline(ocbc, NOV)).toEqual({ spent: 4000, in: 3300, invested: 50_000 });
    expect(await headline(dbs, NOV)).toEqual({ spent: 2500, in: 0, invested: 0 });
    expect(await headline("all", NOV)).toEqual({ spent: 6500, in: 3300, invested: 50_000 });
    expect((await api.dashboard("all", ...NOV)).movedBetweenAccounts).toBeNull();
    expect((await api.dashboard(ocbc, ...NOV)).movedBetweenAccounts).toEqual({ inCents: 0, outCents: 25_000 });
    expect((await api.dashboard(dbs, ...NOV)).movedBetweenAccounts).toEqual({ inCents: 25_000, outCents: 0 });
  });

  it("shows unlinked payback money apart and counts it nowhere", async () => {
    await api.file((await row("PAYER BETA")).id, { categoryId: null, treatment: "payback" });
    expect((await headline(ocbc, NOV)).in).toBe(1300);
    expect((await api.dashboard(ocbc, ...NOV)).unlinkedPaybackCents).toBe(2000);
    expect((await headline(ocbc, OCT)).spent).toBe(13_000);
  });

  it("a 13.00 payback on a 30.00 expense gives 17.00, in the month of the expense", async () => {
    const expense = await row("MEERKAT", "2025-10");
    await api.file(expense.id, { categoryId: food, treatment: "normal" });
    const { rows: candidates } = await api.call<{ rows: { tx: Transaction; availableCents: number }[] }>(
      "GET", `/api/transactions/${(await row("PAYER ALPHA")).id}/payback-candidates?q=meerkat`);
    expect(candidates.find((c) => c.tx.id === expense.id)?.availableCents).toBe(3000);
    await api.file((await row("PAYER ALPHA")).id, {
      categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense.id, amountCents: 1300 }],
    });
    const d = await api.dashboard(ocbc, ...OCT);
    expect(d.byCategory.find((c) => c.categoryId === food)?.cents).toBe(1700);
    expect(d.headline.spentCents).toBe(11_700);
    expect(await headline(ocbc, NOV)).toEqual({ spent: 4000, in: 0, invested: 50_000 });
  });

  it("splits add up to the total, and a payback is shared over the parts in proportion", async () => {
    const expense = await row("GIRAFFE");
    const bad = await api.raw("POST", `/api/review/${expense.id}/file`, {
      categoryId: shopping, treatment: "normal",
      splits: [{ categoryId: shopping, amountCents: 6000 }, { categoryId: food, amountCents: 3999 }],
    });
    expect(bad.status).toBe(400);
    await api.file(expense.id, {
      categoryId: shopping, treatment: "normal",
      splits: [{ categoryId: shopping, amountCents: 7500 }, { categoryId: food, amountCents: 2500 }],
    });
    await api.patch((await row("PAYER BETA")).id, { paybackLinks: [{ expenseTxId: expense.id, amountCents: 2000 }] });
    const d = await api.dashboard(ocbc, ...OCT);
    expect(d.byCategory.find((c) => c.categoryId === shopping)?.cents).toBe(6000);
    expect(d.byCategory.find((c) => c.categoryId === food)?.cents).toBe(1700 + 2000);
    expect(d.headline.spentCents).toBe(9700);
    expect((await api.dashboard(ocbc, ...NOV)).unlinkedPaybackCents).toBe(0);
  });

  it("refuses links larger than the payback or the expense", async () => {
    const expense = await row("MEERKAT", "2025-10");
    const res = await api.raw("PATCH", `/api/transactions/${(await row("PAYER ALPHA")).id}`, {
      paybackLinks: [{ expenseTxId: expense.id, amountCents: 1301 }],
    });
    expect([400, 409]).toContain(res.status);
    expect((await headline(ocbc, OCT)).spent).toBe(9700);
  });

  it("compares with the month before", async () => {
    const d = await api.dashboard(ocbc, ...NOV);
    expect(d.headline.previous).toMatchObject({ spentCents: 9700 });
  });

  it("every number on the dashboard equals the rows behind it, and All is the sum of accounts", async () => {
    for (const range of [OCT, NOV] as const) {
      const [all, a, b] = [await headline("all", range), await headline(ocbc, range), await headline(dbs, range)];
      for (const k of ["spent", "in", "invested"] as const) expect(all[k], `${range[0]} ${k}`).toBe(a[k] + b[k]);
      for (const accountId of ["all", ocbc, dbs] as const) {
        const d = await api.dashboard(accountId, range[0], range[1]);
        const counted = async (extra: TxFilter) => {
          const list = await api.transactions({ accountId, from: range[0], to: range[1], ...extra });
          expect(sum(list.rows.map((t) => t.countedCents))).toBe(list.countedCents);
          return list.countedCents;
        };
        const where = `${range[0]} account ${accountId}`;
        expect(await counted({ counts: "spent" }), where).toBe(d.headline.spentCents);
        expect(await counted({ counts: "in" }), where).toBe(d.headline.inCents);
        expect(await counted({ counts: "invested" }), where).toBe(d.headline.investedCents);
        expect(sum(d.byCategory.map((c) => c.cents)), where).toBe(d.headline.spentCents);
        expect(sum(d.dailySpend.map((x) => x.cents)), where).toBe(d.headline.spentCents);
        expect(sum(d.byAccount.map((x) => x.cents)), where).toBe(d.headline.spentCents);
        expect(sum(d.byPaymentType.map((x) => x.cents)), where).toBe(d.headline.spentCents);
        for (const c of d.byCategory) {
          if (c.categoryId !== null) expect(await counted({ counts: "spent", categoryId: c.categoryId }), where).toBe(c.cents);
        }
        for (const m of d.topMerchants) expect(await counted({ counts: "spent", merchantId: m.merchantId }), where).toBe(m.cents);
      }
    }
  });

  it("shows the latest closing balance per account and flags a missing statement", async () => {
    const d = await api.dashboard("all", ...OCT);
    expect(d.missingStatements).toContainEqual({ accountId: dbs, month: "2025-10" });
    expect(d.balance.perAccount.find((p) => p.accountId === ocbc)).toMatchObject({ balanceCents: 487_000, asOf: "2025-10-31" });
    const later = await api.dashboard("all", ...NOV);
    expect(later.balance.combinedCents).toBe(sum(later.balance.perAccount.map((p) => p.balanceCents ?? 0)));
  });
});
