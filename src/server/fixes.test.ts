import { describe, expect, it } from "vitest";
import { getDb, type Database } from "@/db";
import { getTransaction, insertTransaction } from "@/db/repo/transactions";
import { useTempDirs } from "@/db/testing";
import { checkStatement, readableDate } from "@/parsers/check";
import type { ParsedStatement } from "@/shared/types";
import { GET as past } from "@/app/api/transactions/[id]/past/route";
import { dashboard } from "./dashboard";
import { fileRemaining } from "./filing";
import { formData } from "./http";
import { addInvestment, investments } from "./investments";
import { merchantRow } from "./merchants";
import { fileCard, refileCard, reviewQueue, skipCard, undoReview } from "./review";
import { investmentNew } from "./schemas";
import { arrive, cat, dbs, ocbc, person, row, shop } from "./testing";
import { addTransaction, candidates, editTransaction } from "./transactions";

useTempDirs();

const file = (categoryId: number) => ({ categoryId, treatment: "normal" as const });
const stored = (db: Database, id: number) =>
  db.prepare("SELECT * FROM transactions WHERE id = ?").get(id) as Record<string, unknown>;
const tagsOf = (db: Database, id: number) => getTransaction(db, id).tags.map((t) => t.name);

describe("always, and fix past ones", () => {
  it("changes only category, treatment and reason on the other rows", () => {
    const db = getDb();
    const [older, newer] = arrive(db, [
      { ...shop("BOOK NOOK"), date: "2026-01-03", amountCents: 1100, accountId: ocbc(db) },
      { ...shop("BOOK NOOK"), date: "2026-01-09", amountCents: 2200, accountId: dbs(db) },
    ]) as [number, number];
    editTransaction(db, older, { ...file(cat(db, "Shopping")), note: "old note", tags: ["old"], personName: "Sam", scope: "once" });
    editTransaction(db, newer, { ...file(cat(db, "Gifts")), note: "new note", tags: ["new"], personName: "Kim", scope: "once" });
    db.prepare("UPDATE transactions SET payment_type = 'NETS' WHERE id = ?").run(older);
    const before = stored(db, older);

    const result = editTransaction(db, newer, { scope: "always", updatePast: true });
    expect(result.updatedPast).toBe(1);
    expect(stored(db, older)).toEqual({
      ...before, category_id: cat(db, "Gifts"), reason: "You set Book Nook to always be Gifts",
    });
    expect(tagsOf(db, older)).toEqual(["old"]);
  });

  it("offers the same number that it then changes", async () => {
    const db = getDb();
    const ids = arrive(db, [shop("BOOK NOOK"), shop("BOOK NOOK"), shop("BOOK NOOK"), shop("BOOK NOOK")]) as [number, number, number, number];
    for (const id of ids) editTransaction(db, id, { ...file(cat(db, "Shopping")), scope: "once" });
    editTransaction(db, ids[1], { splits: [{ categoryId: cat(db, "Gifts"), amountCents: row(db, ids[1]).amountCents }], scope: "once" });
    const count = async (query: string) => {
      const response = await past(new Request(`http://127.0.0.1/x?${query}`, { headers: { host: "127.0.0.1" } }),
        { params: Promise.resolve({ id: String(ids[0]) }) });
      return ((await response.json()) as { count: number }).count;
    };
    expect(await count(`categoryId=${cat(db, "Gifts")}`)).toBe(2);
    expect(await count("")).toBe(0);
    expect(await count("treatment=own_transfer")).toBe(0);
    expect(editTransaction(db, ids[0], { ...file(cat(db, "Gifts")), scope: "always", updatePast: true }).updatedPast).toBe(2);
    expect(await count("")).toBe(0);
  });
});

describe("review undo", () => {
  it("does not reach back past a new upload, so later edits stay", () => {
    const db = getDb();
    const [id] = arrive(db, [shop("BOOK NOOK")]) as [number];
    reviewQueue(db);
    fileCard(db, id, file(cat(db, "Shopping")));
    editTransaction(db, id, { ...file(cat(db, "Gifts")), note: "for mum", tags: ["present"] });
    arrive(db, [shop("MY KAMPUNG")]);
    expect(reviewQueue(db).canUndo).toBe(false);
    expect(() => undoReview(db)).toThrow("There is nothing to undo.");
    expect(row(db, id)).toMatchObject({ status: "filed", categoryId: cat(db, "Gifts"), note: "for mum" });
    expect(tagsOf(db, id)).toEqual(["present"]);
  });

  it.each([
    ["a note", { note: "for mum" }],
    ["tags", { tags: ["present"] }],
    ["a person", { personName: "Sam" }],
  ])("never undoes a row that got %s elsewhere, and goes to the one before", (_, edit) => {
    const db = getDb();
    const [one, two] = arrive(db, [shop("BOOK NOOK"), shop("MY KAMPUNG")]) as [number, number];
    fileCard(db, one, file(cat(db, "Shopping")));
    fileCard(db, two, file(cat(db, "Gifts")));
    editTransaction(db, two, edit);
    const changed = stored(db, two);
    expect(undoReview(db)).toMatchObject({ canUndo: false });
    expect(stored(db, two)).toEqual(changed);
    expect(row(db, one).status).toBe("unreviewed");
  });

  it("gets past an entry that can no longer be restored", () => {
    const db = getDb();
    const [expense, a, b] = arrive(db, [
      { ...shop("BOOK NOOK"), amountCents: 5000 },
      { ...person("ALEX TAN", "in"), amountCents: 5000 },
      { ...person("KIM LEE", "in"), amountCents: 5000 },
    ]) as [number, number, number];
    const payback = { categoryId: null, treatment: "payback" as const, paybackLinks: [{ expenseTxId: expense, amountCents: 5000 }] };
    fileCard(db, expense, file(cat(db, "Shopping")));
    fileCard(db, a, payback);
    refileCard(db, a, { categoryId: null, treatment: "pass_through" });
    editTransaction(db, b, payback);
    expect(reviewQueue(db).canUndo).toBe(false);
    expect(() => undoReview(db)).toThrow("There is nothing to undo.");
    expect(row(db, a).treatment).toBe("pass_through");
    expect(row(db, b).paybacks).toHaveLength(1);
    expect(row(db, expense).status).toBe("filed");
  });

  it("still undoes a skip and a payback in order", () => {
    const db = getDb();
    const [expense, a] = arrive(db, [
      { ...shop("BOOK NOOK"), amountCents: 5000 }, { ...person("ALEX TAN", "in"), amountCents: 5000 },
    ]) as [number, number];
    skipCard(db, expense);
    fileCard(db, a, { categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense, amountCents: 5000 }] });
    expect(undoReview(db)).toMatchObject({ canUndo: true, done: 1 });
    expect(undoReview(db)).toMatchObject({ canUndo: false, done: 0, left: 2 });
  });
});

describe("payback candidates", () => {
  it("leaves out an expense that is already paid back in full", () => {
    const db = getDb();
    const [full, open, big] = arrive(db, [
      { ...shop("BOOK NOOK"), amountCents: 1300 }, { ...shop("MY KAMPUNG"), amountCents: 3000 },
      { ...person("ALEX TAN", "in"), amountCents: 9000 },
    ]) as [number, number, number];
    const [small] = arrive(db, [{ ...person("KIM LEE", "in"), amountCents: 1300 }]) as [number];
    for (const id of [full, open]) editTransaction(db, id, file(cat(db, "Gifts")));
    editTransaction(db, small, { treatment: "payback", paybackLinks: [{ expenseTxId: full, amountCents: 1300 }] });
    expect(candidates(db, big).rows.map((c) => [c.tx.id, c.availableCents])).toEqual([[open, 3000]]);
  });
});

describe("payback candidates order", () => {
  const month = (n: number) => `2025-${String(n + 1).padStart(2, "0")}`;

  /** 11 months of shops, a few with Alex, and one dated after the payback. */
  function year() {
    const db = getDb();
    const spent: number[] = [];
    for (let m = 1; m <= 11; m++) {
      spent.push(...arrive(db, Array.from({ length: 5 }, (_, i) => ({ ...shop(`SHOP ${"ABCDE"[i]}`), date: `${month(m)}-${10 + i}` }))));
    }
    const [withAlex, sentAlex, after, later, payback] = arrive(db, [
      { ...shop("OLD DINNER"), date: "2025-02-02" },
      { ...person("ALEX TAN"), date: "2025-03-03" },
      { ...shop("NEW YEAR"), date: "2026-01-06" },
      { ...shop("NEWER"), date: "2026-01-20" },
      { ...person("ALEX TAN", "in"), date: "2026-01-05" },
    ]) as [number, number, number, number, number];
    editTransaction(db, withAlex, { personName: "Alex Tan" });
    return { db, spent, withAlex, sentAlex, after, later, payback };
  }
  const ids = (db: Database, payback: number, q?: string) => candidates(db, payback, q).rows.map((c) => c.tx.id);

  it("runs newest first, from after the payback to before it, unreviewed ones included", () => {
    const { db, spent, withAlex, sentAlex, after, later, payback } = year();
    const list = ids(db, payback);
    expect(list.slice(0, 3)).toEqual([later, after, spent.at(-1)]);
    const all = candidates(db, payback, "", { earlier: 100 }).rows.map((c) => c.tx.id);
    expect(all).toHaveLength(spent.length + 4);
    expect(all).toEqual(expect.arrayContaining([withAlex, sentAlex]));
    expect(row(db, after).status).toBe("unreviewed");
  });

  it("offers the nearest on each side, more when asked, all that is linked, and searches everything", () => {
    const db = getDb();
    const many = (name: string, from: string, perDay = 1) => arrive(db, Array.from({ length: 120 }, (_, i) =>
      ({ ...shop(name), date: new Date(Date.parse(from) + Math.floor(i / perDay) * 86_400_000).toISOString().slice(0, 10) })));
    const early = many("EARLY SHOP", "2025-01-01"), late = many("LATE SHOP", "2026-01-06");
    const [payback] = arrive(db, [{ ...person("ALEX TAN", "in"), date: "2026-01-05" }]) as [number];
    const offer = (sizes?: { later?: number; earlier?: number }) => {
      const { rows, ...more } = candidates(db, payback, "", sizes);
      return { ids: rows.map((c) => c.tx.id), ...more };
    };
    expect(offer()).toEqual({ ids: [...late.slice(0, 30).reverse(), ...early.slice(90).reverse()], moreLater: true, moreEarlier: true });
    expect(offer({ later: 60, earlier: 120 })).toEqual({ ids: [...late.slice(0, 60).reverse(), ...[...early].reverse()], moreLater: true, moreEarlier: false });
    expect(offer({ later: 500 }).moreLater).toBe(false);
    // Never less than the 10 days after the payback.
    expect(offer({ later: 1 }).ids.slice(0, 10)).toEqual(late.slice(0, 10).reverse());
    many("BUSY SHOP", "2026-01-06", 12);
    expect(offer().ids.length).toBe(120 + 10 + 30);
    expect(ids(db, payback, "early")).toHaveLength(120);
    editTransaction(db, payback, { treatment: "payback", paybackLinks: [{ expenseTxId: early[0]!, amountCents: 1 }] });
    expect(offer().ids.at(-1)).toBe(early[0]);
  });

  it("leaves out fees and cash withdrawals until searched for", () => {
    const db = getDb();
    const [fee, atm, payback] = arrive(db, [
      { bankType: "CCY CONVERSION FEE", rawText: "CCY CONVERSION FEE" },
      { bankType: "CASH WITHDRAWAL", rawText: "CASH WITHDRAWAL\nATM SOMEWHERE" },
      person("ALEX TAN", "in"),
    ]) as [number, number, number];
    expect(ids(db, payback)).toEqual([]);
    expect(ids(db, payback, "withdrawal")).toEqual([atm]);
    expect(ids(db, payback, "conversion")).toEqual([fee]);
  });
});

describe("dates in messages", () => {
  it("are written like 2 Feb 2025", () => {
    expect([readableDate("2025-02-02"), readableDate("2026-09-30"), readableDate("?")]).toEqual(["2 Feb 2025", "30 Sep 2026", "?"]);
    const statement: ParsedStatement = {
      type: "ocbc", warnings: [],
      accounts: [{
        bank: "OCBC", accountNumber: "1", accountName: "Made up", currency: "SGD", periodStart: "2025-02-01",
        periodEnd: "2025-02-28", openingCents: 1000, closingCents: 900, printedWithdrawalsCents: null, printedDepositsCents: null,
        rows: [{
          seq: 1, page: 1, date: "2025-02-02", valueDate: null, purchaseDate: null, bankType: "DEBIT PURCHASE",
          knownType: true, rawText: "MADE UP", direction: "out", amountCents: 50, balanceCents: 900,
          originalCurrency: null, originalAmount: null, feeForSeq: null,
        }],
      }],
    };
    const messages = checkStatement(statement).map((c) => c.message).join(" ");
    expect(messages).toContain("Row 1 on 2 Feb 2025 (MADE UP)");
    expect(messages).not.toMatch(/\d{4}-\d\d-\d\d/);
  });
});

describe("people are never filed automatically", () => {
  const teach = (db: Database, id: number) => editTransaction(db, id, file(cat(db, "Gifts")));

  it("asks about a person first added by hand", () => {
    const db = getDb();
    addTransaction(db, {
      accountId: ocbc(db), date: "2026-01-02", direction: "out", amountCents: 100, merchantName: "ALEX TAN",
      ...file(cat(db, "Gifts")),
    });
    const [id] = arrive(db, [person("ALEX TAN")]) as [number];
    expect(row(db, id)).toMatchObject({ status: "unreviewed", merchantKind: "person" });
  });

  it.each([["shop first", true], ["person first", false]])("keeps a shop and a person of one name apart, %s", (_, shopFirst) => {
    const db = getDb();
    const kinds = shopFirst ? [shop("ALEX TAN"), person("ALEX TAN")] : [person("ALEX TAN"), shop("ALEX TAN")];
    for (const kind of kinds) teach(db, arrive(db, [kind])[0]!);
    const [paid, bought] = arrive(db, [person("ALEX TAN"), shop("ALEX TAN")]) as [number, number];
    expect(row(db, paid).status).toBe("unreviewed");
    expect(row(db, bought)).toMatchObject({ status: "filed", filedBy: "auto" });
    expect(row(db, paid).merchantId).not.toBe(row(db, bought).merchantId);
    expect(reviewQueue(db).left).toBe(1);
  });

  it("asks about a person's row renamed to a shop, without spoiling the shop", () => {
    const db = getDb();
    teach(db, arrive(db, [shop("BOOK NOOK")])[0]!);
    const [renamed] = arrive(db, [person("ALEX TAN")]) as [number];
    editTransaction(db, renamed, { merchantName: "Book Nook", ...file(cat(db, "Shopping")) });
    const [bought, paid] = arrive(db, [shop("BOOK NOOK"), person("ALEX TAN")]) as [number, number];
    expect(row(db, bought)).toMatchObject({ filedBy: "auto", categoryId: cat(db, "Gifts") });
    expect(row(db, paid).status).toBe("unreviewed");
  });

  it("asks even when the stored merchant says business, unless the user said so", () => {
    const db = getDb();
    teach(db, arrive(db, [shop("LUNCH CLUB")])[0]!);
    const merchantId = db.prepare("SELECT id FROM merchants WHERE name = 'Lunch Club'").pluck().get() as number;
    const waiting = () => {
      const importId = row(db, arrive(db, [shop("LUNCH CLUB")])[0]!).importId!;
      const id = insertTransaction(db, { accountId: ocbc(db), importId, date: "2026-01-10", amountCents: 100, merchantId, ...person("ALEX TAN"), direction: "out" });
      return id;
    };
    const id = waiting();
    expect(fileRemaining(db, merchantId, "out")).toEqual([]);
    expect(row(db, id).status).toBe("unreviewed");
    expect(merchantRow(db, merchantId).kind).toBe("business");
  });
});

describe("investments, dashboard and uploads", () => {
  const trade = (tradedAt: string, side: "buy" | "sell", shares: string, ticker = "ABC") =>
    addInvestment(getDb(), "trades",
      investmentNew("trades").parse({ tradedAt, ticker, side, shares, price: "10", commissionCents: 100 }) as Record<string, unknown>);

  it("groups charts by the Singapore date", () => {
    trade("2026-11-30T19:30:00Z", "buy", "1");
    addInvestment(getDb(), "fx", investmentNew("fx").parse({ tradedAt: "2026-11-30T19:30:00Z", sgdOutCents: 130, usdInCents: 100 }) as Record<string, unknown>);
    const { charts } = investments(getDb());
    expect(charts.investedOverTime[0]!.date).toBe("2026-12-01");
    expect(charts.feesVsRebates[0]!.month).toBe("2026-12");
    expect(charts.fxRates[0]!.date).toBe("2026-12-01");
  });

  it("says which tickers sold more than is held", () => {
    trade("2026-01-05T15:00:00Z", "buy", "1");
    trade("2026-01-06T15:00:00Z", "sell", "1.5");
    trade("2026-01-05T15:00:00Z", "buy", "2", "XYZ");
    trade("2026-01-06T15:00:00Z", "sell", "2", "XYZ");
    expect(investments(getDb())).toMatchObject({ oversoldTickers: ["ABC"] });
  });

  it("lists missing statements for every month of the trend, apart from the period's", () => {
    const db = getDb();
    const account = ocbc(db);
    addTransaction(db, { accountId: account, date: "2026-01-02", direction: "out", amountCents: 100, merchantName: "Kopi", ...file(cat(db, "Gifts")) });
    const data = dashboard(db, account, "2026-03-01", "2026-03-31");
    expect(data.missingStatements).toEqual([{ accountId: account, month: "2026-03" }]);
    expect(data).toMatchObject({
      trendMissingStatements: ["2026-01", "2026-02", "2026-03"].map((month) => ({ accountId: account, month })),
    });
  });

  it("stops reading an upload at the size limit, whatever its length header says", async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 1000) controller.close();
        else controller.enqueue(new Uint8Array(1024));
      },
    });
    const request = new Request("http://127.0.0.1/x", {
      method: "POST", body: endless, duplex: "half",
      headers: { "content-type": "multipart/form-data; boundary=x", "content-length": "5" },
    } as RequestInit);
    await expect(formData(request, 4096)).rejects.toMatchObject({ status: 413 });
    expect(pulled).toBeLessThan(20);

    const form = new FormData();
    form.set("file", new File(["hello"], "a.txt"));
    const small = await formData(new Request("http://127.0.0.1/x", { method: "POST", body: form }), 4096);
    expect((small.get("file") as File).size).toBe(5);
  });
});
