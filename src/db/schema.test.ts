import { describe, expect, it } from "vitest";
import { closeDb, getDb } from "./connection";
import { createCategory, listCategories, mergeCategory, systemCategoryIds, updateCategory } from "./repo/categories";
import { addFiling, getKnowledge, listKnowledge, setRule, deleteRule } from "./repo/learning";
import { findMerchantByKey, findOrCreateMerchant, listMerchants, mergeMerchants, updateMerchant } from "./repo/merchants";
import { setPaybackLinks } from "./repo/paybacks";
import { getTransaction, listUnreviewed, setSplits, setTags, updateTransaction } from "./repo/transactions";
import { confirmTransfer, transferCandidates } from "./repo/transfers";
import { canUndo, pushUndo, snapshotTransactions, undoLast } from "./repo/undoLog";
import { account, category, dump, merchant, tx, useTempDirs } from "./testing";

useTempDirs();

describe("open", () => {
  it("migrates, seeds once and keeps one connection", () => {
    const db = getDb();
    expect(getDb()).toBe(db);
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    const categories = listCategories(db);
    expect(categories.filter((c) => c.kind === "spending").map((c) => c.name)).toEqual([
      "Food & Drinks", "Groceries", "Transport", "Shopping", "Personal Care", "Entertainment",
      "Subscriptions & Phone", "Driving Lessons", "Gifts", "Family & Friends", "Cash", "Investment", "Fees", "Miscellaneous",
    ]);
    expect(categories.filter((c) => c.kind === "income").map((c) => c.name)).toEqual(
      ["Salary", "Family", "Interest & Cashback", "Miscellaneous"]);
    expect(categories.map((c) => c.color)).toEqual(
      Array.from({ length: 18 }, (_, i) => `cat-${i + 1}`));
    expect(categories.map((c) => c.sort)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(Object.keys(systemCategoryIds(db)).sort()).toEqual(["cash", "fees", "interest", "investment", "misc_in", "misc_out"]);
    closeDb();
    expect(listCategories(getDb())).toHaveLength(18);
  });
});

describe("payback limits", () => {
  it("holds on insert, update and amount changes", () => {
    const db = getDb();
    const expense = tx(db);
    const other = tx(db);
    const payback = tx(db, { direction: "in", amountCents: 1300 });
    const big = tx(db, { direction: "in", amountCents: 9000 });
    expect(() => setPaybackLinks(db, payback, [{ expenseTxId: expense, amountCents: 1301 }])).toThrow(/payback/);
    setPaybackLinks(db, payback, [{ expenseTxId: expense, amountCents: 1300 }]);
    expect(() => setPaybackLinks(db, big, [{ expenseTxId: expense, amountCents: 1701 }])).toThrow(/expense/);
    expect(() => setPaybackLinks(db, big, [{ expenseTxId: payback, amountCents: 1 }])).toThrow(/money out/);
    expect(() => setPaybackLinks(db, expense, [{ expenseTxId: other, amountCents: 1 }])).toThrow(/money in/);
    expect(() => db.prepare("UPDATE payback_links SET amount_cents = 1301").run()).toThrow(/payback/);
    expect(() => updateTransaction(db, payback, { amountCents: 1299 })).toThrow(/payback/);
    expect(() => updateTransaction(db, expense, { amountCents: 1299 })).toThrow(/expense/);
    expect(() => updateTransaction(db, expense, { direction: "in" })).toThrow(/money out/);
    updateTransaction(db, expense, { amountCents: 1300 });
    expect(getTransaction(db, expense).paybacks).toHaveLength(1);
  });
});

describe("splits and investment", () => {
  it("checks parts and pairs category with treatment", () => {
    const db = getDb();
    const id = tx(db);
    const food = category(db, "Food & Drinks");
    const inv = category(db, "Investment");
    expect(() => setSplits(db, id, [{ categoryId: food, amountCents: 100 }])).toThrow(/add up/);
    expect(() => setSplits(db, id, [{ categoryId: inv, amountCents: 3000 }])).toThrow(/split/);
    expect(() => setSplits(db, id, [{ categoryId: food, amountCents: 3000 }, { categoryId: food, amountCents: 0 }]))
      .toThrow();
    setSplits(db, id, [{ categoryId: food, amountCents: 1000 }, { categoryId: food, amountCents: 2000 }]);
    updateTransaction(db, id, { categoryId: inv });
    expect(getTransaction(db, id)).toMatchObject({ treatment: "investment", splits: [] });
    updateTransaction(db, id, { categoryId: food });
    expect(getTransaction(db, id).treatment).toBe("normal");
    updateTransaction(db, id, { treatment: "investment" });
    expect(getTransaction(db, id).categoryId).toBe(inv);
    updateTransaction(db, id, { treatment: "pass_through" });
    expect(getTransaction(db, id).categoryId).toBeNull();
    expect(() => db.prepare("UPDATE transactions SET category_id = ? WHERE id = ?").run(inv, id)).toThrow(/together/);
    expect(() => tx(db, { amountCents: 1.5 })).toThrow();
  });
});

describe("categories", () => {
  it("is unique per kind, protects system ones and merges everywhere", () => {
    const db = getDb();
    expect(() => createCategory(db, { name: "food & drinks", kind: "spending", color: "#000000" })).toThrow(/already/);
    const snacks = createCategory(db, { name: "Snacks", kind: "spending", color: "#123456" }).id;
    const food = category(db, "Food & Drinks");
    const m = merchant(db, "Sample Cafe");
    const a = tx(db, { merchantId: m });
    const b = tx(db, { merchantId: m });
    updateTransaction(db, a, { categoryId: snacks });
    setSplits(db, b, [{ categoryId: snacks, amountCents: 3000 }]);
    setRule(db, { merchantId: m, direction: "out", categoryId: snacks, treatment: "normal", setOn: "2026-01-11" });
    addFiling(db, {
      transactionId: a, merchantId: m, direction: "out", categoryId: snacks, treatment: "normal",
      date: "2026-01-11", teaches: true,
    });
    mergeCategory(db, snacks, food);
    expect(getTransaction(db, a).categoryId).toBe(food);
    expect(getTransaction(db, b).splits[0]!.categoryId).toBe(food);
    expect(getKnowledge(db, m, "out")!.rule!.categoryId).toBe(food);
    expect(getKnowledge(db, m, "out")!.filings[0]!.categoryId).toBe(food);
    expect(listCategories(db).some((c) => c.id === snacks)).toBe(false);
    const cash = category(db, "Cash");
    expect(() => mergeCategory(db, cash, food)).toThrow(/cannot/);
    expect(() => mergeCategory(db, food, category(db, "Investment"))).toThrow(/Investment/);
    expect(() => mergeCategory(db, food, category(db, "Salary"))).toThrow(/Spending/);
    expect(() => updateCategory(db, cash, { archived: true })).toThrow(/archived/);
    expect(updateCategory(db, cash, { name: "Notes and coins" }).systemKey).toBe("cash");
    for (const [id, into] of [[systemCategoryIds(db).misc_out, food], [systemCategoryIds(db).misc_in,
      category(db, "Salary")]] as const) {
      expect(() => mergeCategory(db, id, into)).toThrow(/cannot/);
      expect(() => updateCategory(db, id, { archived: true })).toThrow(/archived/);
      expect(updateCategory(db, id, { name: `Skipped ${id}` }).name).toBe(`Skipped ${id}`);
    }
  });
});

describe("merchants and learning", () => {
  it("merges aliases, transactions, filings and rules, and remembers the merge", () => {
    const db = getDb();
    const food = category(db, "Food & Drinks");
    const groceries = category(db, "Groceries");
    const from = merchant(db, "NTUC FP");
    const into = merchant(db, "FairPrice");
    const a = tx(db, { merchantId: from });
    const b = tx(db, { merchantId: from, direction: "in" });
    addFiling(db, {
      transactionId: a, merchantId: from, direction: "out", categoryId: groceries, treatment: "normal",
      date: "2026-01-11", teaches: true,
    });
    setRule(db, { merchantId: from, direction: "in", categoryId: food, treatment: "normal", setOn: "2026-01-11" });
    setRule(db, { merchantId: from, direction: "out", categoryId: food, treatment: "normal", setOn: "2026-01-11" });
    setRule(db, { merchantId: into, direction: "out", categoryId: groceries, treatment: "normal", setOn: "2026-01-12" });
    mergeMerchants(db, from, into);
    expect(findMerchantByKey(db, "ntuc fp")!.id).toBe(into);
    expect(findOrCreateMerchant(db, { name: "NTUC FP", key: "ntuc fp", kind: "business" }).id).toBe(into);
    expect(getTransaction(db, a).merchantName).toBe("FairPrice");
    expect(getTransaction(db, b).merchantId).toBe(into);
    expect(getKnowledge(db, into, "out")!.rule!.categoryId).toBe(groceries);
    expect(getKnowledge(db, into, "in")!.rule!.categoryId).toBe(food);
    const [row, ...rest] = listMerchants(db);
    expect(rest).toEqual([]);
    expect(row!.aliases).toEqual(["ntuc fp", "fairprice"]);
    expect(row!.txCount).toBe(2);
    expect(listMerchants(db, { q: "ntuc" })).toHaveLength(1);
  });

  it("turns off older filings when a rule is set or deleted", () => {
    const db = getDb();
    const m = merchant(db, "Sample Shop");
    const other = merchant(db, "Sample Shop Two");
    const food = category(db, "Food & Drinks");
    const filing = (id: number, teaches = true) => addFiling(db, {
      transactionId: id, merchantId: m, direction: "out", categoryId: food, treatment: "normal",
      date: "2026-01-11", teaches,
    });
    const a = tx(db, { merchantId: m });
    filing(a);
    expect(getKnowledge(db, m, "out")!.filings).toHaveLength(1);
    expect(listKnowledge(db, "out", other).map((k) => k.key)).toEqual(["sample shop"]);
    expect(listKnowledge(db, "out", m)).toEqual([]);
    filing(a, false);
    expect(getKnowledge(db, m, "out")!.filings).toHaveLength(0);
    filing(a);
    deleteRule(db, m, "out");
    expect(getKnowledge(db, m, "out")!.filings).toHaveLength(0);
    expect(updateMerchant(db, m, { kind: "person" }).kindLocked).toBe(true);
  });
});

describe("learning without a category", () => {
  it("returns such rules and filings, but refuses them for normal rows", () => {
    const db = getDb();
    const m = merchant(db, "Sample Agency");
    const id = tx(db, { merchantId: m });
    const filing = {
      transactionId: id, merchantId: m, direction: "out" as const, categoryId: null, date: "2026-01-11", teaches: true,
    };
    addFiling(db, { ...filing, treatment: "pass_through" });
    expect(getKnowledge(db, m, "out")!.filings).toEqual([
      { categoryId: null, treatment: "pass_through", date: "2026-01-11" },
    ]);
    expect(listKnowledge(db, "out")).toHaveLength(1);
    const rule = { merchantId: m, direction: "out" as const, categoryId: null, setOn: "2026-01-12" };
    setRule(db, { ...rule, treatment: "pass_through" });
    expect(listKnowledge(db, "out")[0]!.rule).toMatchObject({ categoryId: null, treatment: "pass_through" });
    expect(() => setRule(db, { ...rule, treatment: "normal" })).toThrow(/CHECK/);
    expect(() => addFiling(db, { ...filing, treatment: "normal" })).toThrow(/CHECK/);
    setRule(db, { ...rule, treatment: "investment" });
    expect(getKnowledge(db, m, "out")!.rule!.categoryId).toBe(category(db, "Investment"));
  });
});

describe("transfers and review undo", () => {
  it("suggests and confirms a transfer", () => {
    const db = getDb();
    const out = tx(db, { amountCents: 5000 });
    const into = tx(db, { amountCents: 5000, direction: "in", date: "2026-01-13", accountId: account(db, "DBS", "999") });
    tx(db, { amountCents: 5000, direction: "in", date: "2026-01-14", accountId: account(db, "DBS", "999") });
    expect(transferCandidates(db)).toEqual([{ outTxId: out, inTxId: into, daysApart: 3 }]);
    confirmTransfer(db, out, into);
    expect(getTransaction(db, into)).toMatchObject({ treatment: "own_transfer", status: "filed" });
    expect(transferCandidates(db)).toEqual([]);
    expect(() => confirmTransfer(db, into, out)).toThrow();
  });

  it("restores exactly what a filing changed", () => {
    const db = getDb();
    const m = merchant(db, "Sample Cafe");
    const food = category(db, "Food & Drinks");
    const expense = tx(db, { merchantId: m });
    const payback = tx(db, { direction: "in", amountCents: 500, merchantId: m });
    const before = dump(db);
    pushUndo(db, snapshotTransactions(db, [expense, payback]));
    updateTransaction(db, expense, { status: "filed", filedBy: "user", categoryId: food, note: "lunch" });
    setSplits(db, expense, [{ categoryId: food, amountCents: 3000 }]);
    setTags(db, expense, ["trip"]);
    setPaybackLinks(db, payback, [{ expenseTxId: expense, amountCents: 500 }]);
    addFiling(db, {
      transactionId: expense, merchantId: m, direction: "out", categoryId: food, treatment: "normal",
      date: "2026-01-11", teaches: true,
    });
    expect(listUnreviewed(db).map((t) => t.id)).toEqual([payback]);
    expect(canUndo(db)).toBe(true);
    expect(undoLast(db)).toEqual([expense, payback]);
    const after = dump(db);
    for (const table of Object.keys(before)) {
      if (table !== "tags") expect(after[table], table).toEqual(before[table]);
    }
    expect(undoLast(db)).toBeNull();
  });
});
