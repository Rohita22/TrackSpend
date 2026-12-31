import { describe, expect, it } from "vitest";
import { closeDb, getDb, type Database } from "@/db";
import { getTransaction } from "@/db/repo/transactions";
import { useTempDirs } from "@/db/testing";
import { putRule, merchantRows, removeRule } from "./merchants";
import { decideTransfer, suggestions } from "./transfers";
import { fileCard, refileCard, reviewQueue, skipCard, undoReview } from "./review";
import { arrive, cat, dbs, ocbc, person, row, shop } from "./testing";
import { addTransaction, bulkEdit, candidates, editTransaction, removeTransaction } from "./transactions";

useTempDirs();

const file = (categoryId: number) => ({ categoryId, treatment: "normal" as const });

describe("review", () => {
  it("files one card and the rest that now qualify, with a reason, and counts progress across restarts", () => {
    let db = getDb();
    const [one, two, other] = arrive(db, [shop("MY KAMPUNG"), shop("MY KAMPUNG"), shop("BOOK NOOK")].map((s, i) => ({ date: `2026-01-0${i + 1}`, ...s }))) as [number, number, number];
    expect(reviewQueue(db)).toMatchObject({ done: 0, left: 2, total: 2, canUndo: false });
    const result = fileCard(db, one, { ...file(cat(db, "Food & Drinks")), note: "lunch", tags: ["work"] });
    expect(result.alsoFiled.map((t) => t.id)).toEqual([two]);
    expect(result.alsoFiled[0]!.reason).toMatch(/You filed My Kampung as Food & Drinks on/);
    expect(result.queue).toMatchObject({ done: 1, left: 1, total: 2, canUndo: true });
    expect(() => fileCard(db, one, file(cat(db, "Cash")))).toThrow(/already/);

    closeDb();
    db = getDb();
    expect(reviewQueue(db)).toMatchObject({ done: 1, left: 1, total: 2 });

    const undone = undoReview(db);
    expect(undone).toMatchObject({ done: 0, left: 2, total: 2, canUndo: false });
    for (const id of [one, two]) {
      expect(row(db, id)).toMatchObject({ status: "unreviewed", categoryId: null, reason: null, note: null, tags: [] });
    }
    expect(db.prepare("SELECT COUNT(*) FROM filings").pluck().get()).toBe(0);
    expect(() => undoReview(db)).toThrow(/nothing/);

    // The next import is filed from what was learned.
    fileCard(db, one, file(cat(db, "Food & Drinks")));
    const [later] = arrive(db, [shop("MY KAMPUNG")]) as [number];
    expect(row(db, later)).toMatchObject({ status: "filed", filedBy: "auto" });
    expect(reviewQueue(db).cards.map((c) => c.tx.id)).toEqual([other]);
  });

  it("counts answers, not rows, across skips, undo, reload and one import's queue", () => {
    let db = getDb();
    const first = arrive(db, [shop("MY KAMPUNG"), shop("MY KAMPUNG"), person("ALEX TAN"), person("ALEX TAN")]);
    const [other] = arrive(db, [shop("MY KAMPUNG")]) as [number];
    const importId = row(db, other).importId!;
    expect(reviewQueue(db)).toMatchObject({ done: 0, left: 3, total: 3 });
    expect(reviewQueue(db, importId)).toMatchObject({ done: 0, left: 1, total: 1 });
    expect(db.prepare("SELECT COUNT(*) FROM filings").pluck().get()).toBe(0); // counting keeps nothing

    fileCard(db, first[0]!, file(cat(db, "Gifts")));
    expect(skipCard(db, first[2]!)).toMatchObject({ done: 2, left: 1, total: 3 });
    closeDb();
    db = getDb();
    expect(reviewQueue(db)).toMatchObject({ done: 2, left: 1, total: 3 });
    expect(reviewQueue(db, importId)).toMatchObject({ done: 0, left: 0, total: 0 });
    refileCard(db, first[0]!, file(cat(db, "Shopping")));
    expect(undoReview(db)).toMatchObject({ done: 2, left: 1 }); // undoing a refile takes no answer off
    expect(undoReview(db)).toMatchObject({ done: 1, left: 2, total: 3 });
    expect(undoReview(db)).toMatchObject({ done: 0, left: 3, total: 3 });
  });

  it("starts a new count when everything was done", () => {
    const db = getDb();
    const [one] = arrive(db, [shop("AAA STORE")]) as [number];
    fileCard(db, one, file(cat(db, "Shopping")));
    arrive(db, [shop("ZZZ BAKERY")]);
    expect(reviewQueue(db)).toMatchObject({ done: 0, total: 1 });
  });

  it("files only the skipped card under Miscellaneous, counts it as done and can undo it", () => {
    const db = getDb();
    const ids = arrive(db, [1, 2, 3, 4].map(() => shop("MY KAMPUNG"))) as [number, number, number, number];
    const queue = skipCard(db, ids[0]);
    expect(queue).toMatchObject({ done: 1, left: 1, total: 2, canUndo: true });
    expect(queue.cards.map((c) => c.tx.id)).toEqual(ids.slice(1));
    expect(queue.cards[0]!.suggestedCategoryId).toBeNull();
    expect(row(db, ids[0])).toMatchObject({
      status: "filed", filedBy: "user", treatment: "normal", categoryId: cat(db, "Miscellaneous"),
      reason: "You skipped this, so it went to Miscellaneous",
    });
    expect(db.prepare("SELECT COUNT(*) FROM filings").pluck().get()).toBe(0);
    expect(() => skipCard(db, ids[0])).toThrow(/already/);

    expect(undoReview(db)).toMatchObject({ done: 0, left: 1, total: 1, canUndo: false });
    expect(row(db, ids[0])).toMatchObject({ status: "unreviewed", categoryId: null, filedBy: null, reason: null });
    expect(db.prepare("SELECT skipped_at FROM transactions WHERE id = ?").pluck().get(ids[0])).toBeNull();
  });

  it("uses the money-in Miscellaneous for money in", () => {
    const db = getDb();
    const [id] = arrive(db, [person("ALEX TAN", "in")]) as [number];
    skipCard(db, id);
    expect(row(db, id).categoryId).toBe(db.prepare("SELECT id FROM categories WHERE system_key = 'misc_in'").pluck().get());
  });

  it("still asks next month about a skipped merchant, and learns when it is refiled", () => {
    const db = getDb();
    const misc = cat(db, "Miscellaneous");
    const [first] = arrive(db, [shop("BOOK NOOK")]) as [number];
    skipCard(db, first);
    const [next] = arrive(db, [shop("BOOK NOOK")]) as [number];
    expect(row(db, next).status).toBe("unreviewed");
    expect(reviewQueue(db).cards[0]).toMatchObject({ suggestedCategoryId: null, suggestedTreatment: null });

    editTransaction(db, first, { note: "later" }); // not a refile
    expect(row(db, next).status).toBe("unreviewed");
    editTransaction(db, first, file(cat(db, "Shopping")));
    expect(row(db, first).reason).toBe("You filed this");
    expect(row(db, next)).toMatchObject({ status: "filed", filedBy: "auto", categoryId: cat(db, "Shopping") });
    expect(db.prepare("SELECT COUNT(*) FROM transactions WHERE skipped_at IS NOT NULL").pluck().get()).toBe(0);

    // Choosing Miscellaneous on purpose teaches like any category.
    const [other] = arrive(db, [shop("ZZZ BAKERY")]) as [number];
    skipCard(db, other);
    bulkEdit(db, { ids: [other], categoryId: misc, treatment: "normal" });
    const [again] = arrive(db, [shop("ZZZ BAKERY")]) as [number];
    expect(row(db, again)).toMatchObject({ status: "filed", categoryId: misc });
  });

  it("refiles an answered card, teaching the new answer, and undo puts the earlier one back exactly", () => {
    const db = getDb();
    const [expense, payback] = arrive(db, [{ amountCents: 3000, ...shop("NOODLE HOUSE") }, { amountCents: 1300, ...person("ALEX TAN", "in") }]) as [number, number];
    expect(() => refileCard(db, expense, file(cat(db, "Gifts")))).toThrow(/not been filed/);
    fileCard(db, expense, { ...file(cat(db, "Food & Drinks")), note: "lunch", tags: ["work"] });
    fileCard(db, payback, { categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense, amountCents: 1300 }] });
    const state = () => ({
      rows: [row(db, expense), row(db, payback)],
      filings: db.prepare("SELECT * FROM filings ORDER BY id").all(),
    });
    const before = state();

    refileCard(db, expense, { categoryId: null, treatment: "pass_through" });
    expect(row(db, expense)).toMatchObject({ treatment: "pass_through", note: null, tags: [], paybacks: [] });
    const [next] = arrive(db, [shop("NOODLE HOUSE")]) as [number];
    expect(row(db, next)).toMatchObject({ treatment: "pass_through", filedBy: "auto" }); // the new answer taught
    undoReview(db);
    expect(state()).toEqual(before);
  });

  /** A shop filed as Food, with three more rows that followed. */
  function wronglyFiled() {
    const db = getDb();
    const ids = arrive(db, [1, 2, 3, 4].map((d) => ({ date: `2026-01-0${d}`, ...shop("MY KAMPUNG") }))) as [number, number, number, number];
    fileCard(db, ids[0], file(cat(db, "Food & Drinks")));
    const state = () => ({
      rows: ids.map((id) => row(db, id)),
      filings: db.prepare("SELECT * FROM filings ORDER BY id").all(),
    });
    return { db, ids, state };
  }

  it("moves the rows that followed to the corrected answer, and undo puts all of it back", () => {
    const { db, ids, state } = wronglyFiled();
    const before = state();
    const result = refileCard(db, ids[0], file(cat(db, "Groceries")));
    expect(result.alsoFiled.map((t) => t.id)).toEqual(ids.slice(1));
    for (const id of ids) expect(row(db, id).categoryId).toBe(cat(db, "Groceries"));
    expect(row(db, ids[1]).reason).toMatch(/as Groceries/);

    // Corrected a second time, they still follow.
    refileCard(db, ids[0], file(cat(db, "Gifts")));
    for (const id of ids) expect(row(db, id).categoryId).toBe(cat(db, "Gifts"));
    undoReview(db);
    undoReview(db);
    expect(state()).toEqual(before);
    undoReview(db);
    for (const id of ids) expect(row(db, id).status).toBe("unreviewed");
  });

  it("leaves rows the user changed since, and rows filed from older knowledge", () => {
    const { db, ids } = wronglyFiled();
    const [older] = arrive(db, [shop("MY KAMPUNG")]) as [number]; // filed on arrival, not by that answer
    editTransaction(db, ids[1], { ...file(cat(db, "Shopping")), scope: "once" });
    editTransaction(db, ids[2], { note: "mine" });
    const result = refileCard(db, ids[0], file(cat(db, "Groceries")));
    expect(result.alsoFiled.map((t) => t.id)).toEqual([ids[2], ids[3]]);
    expect(row(db, ids[1]).categoryId).toBe(cat(db, "Shopping"));
    expect(row(db, ids[2])).toMatchObject({ categoryId: cat(db, "Groceries"), note: "mine" });
    expect(row(db, older).categoryId).toBe(cat(db, "Food & Drinks"));
  });

  it.each([
    ["a split", (db: Database, amountCents: number) => ({
      categoryId: cat(db, "Gifts"), treatment: "normal" as const,
      splits: [{ categoryId: cat(db, "Gifts"), amountCents }],
    }), 1],
    // A mixed history means each row has to be asked about.
    ["an own transfer", () => ({ categoryId: null, treatment: "own_transfer" as const }), 3],
  ])("sends the rows that followed back to review when the answer becomes %s", (_, answer, left) => {
    const { db, ids, state } = wronglyFiled();
    const before = state();
    const result = refileCard(db, ids[0], answer(db, row(db, ids[0]).amountCents));
    expect(result.alsoFiled.map((t) => t.status)).toEqual(Array(3).fill("unreviewed"));
    expect(result.queue).toMatchObject({ done: 1, left });
    expect(db.prepare("SELECT COUNT(*) FROM filings WHERE teaches = 1 AND treatment = 'normal'").pluck().get()).toBe(0);
    undoReview(db);
    expect(state()).toEqual(before);
  });

  it("sends the rows that followed back to review when money in becomes a payback", () => {
    const db = getDb();
    const [expense] = arrive(db, [shop("NOODLE HOUSE")]) as [number];
    const [first, second] = arrive(db, [1, 2].map(() => ({ direction: "in" as const, amountCents: 100, ...shop("REFUND CO") }))) as [number, number];
    fileCard(db, first, file(cat(db, "Salary")));
    expect(row(db, second).status).toBe("filed");
    refileCard(db, first, { categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense, amountCents: 100 }] });
    expect(row(db, second)).toMatchObject({ status: "unreviewed", treatment: "normal", categoryId: null });
  });

  it("files waiting rows on a refile and returns them on undo, and refiles a skipped card", () => {
    const db = getDb();
    const [one, two] = arrive(db, [shop("BOOK NOOK"), shop("BOOK NOOK")]) as [number, number];
    skipCard(db, one);
    const result = refileCard(db, one, file(cat(db, "Shopping")));
    expect(result.alsoFiled.map((t) => t.id)).toEqual([two]);
    expect(result.queue).toMatchObject({ done: 1, left: 0, total: 1 });
    undoReview(db);
    expect(row(db, one)).toMatchObject({ categoryId: cat(db, "Miscellaneous"), reason: expect.stringMatching(/skipped/) });
    expect(row(db, two).status).toBe("unreviewed");
    expect(db.prepare("SELECT COUNT(*) FROM filings").pluck().get()).toBe(0);
    expect(db.prepare("SELECT skipped_at FROM transactions WHERE id = ?").pluck().get(one)).not.toBeNull();
  });

  it("cannot undo a refile that broke a transfer", () => {
    const db = getDb();
    const [out, into] = arrive(db, [
      { accountId: ocbc(db), amountCents: 5000, ...person("JO ONG") },
      { accountId: dbs(db), amountCents: 5000, ...person("JO ONG", "in") },
    ]) as [number, number];
    fileCard(db, out, { categoryId: null, treatment: "own_transfer" });
    decideTransfer(db, out, into, "confirm");
    expect(refileCard(db, out, file(cat(db, "Gifts"))).queue.canUndo).toBe(false);
    expect(row(db, into)).toMatchObject({ status: "unreviewed", treatment: "normal" });
  });

  it("offers expenses already linked to this payback, without counting its own link", () => {
    const db = getDb();
    const [expense, first, second] = arrive(db, [
      { amountCents: 3000, ...shop("NOODLE HOUSE") }, { amountCents: 3000, ...person("ALEX TAN", "in") },
      { amountCents: 500, ...person("SAM LEE", "in") },
    ]) as [number, number, number];
    fileCard(db, first, { categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense, amountCents: 3000 }] });
    expect(candidates(db, first).rows).toMatchObject([{ tx: { id: expense }, availableCents: 3000 }]);
    expect(candidates(db, second).rows).toEqual([]);
    expect(candidates(db, first, "zzz").rows).toEqual([]);
  });

  it("never auto-files a person, however often", () => {
    const db = getDb();
    const family = cat(db, "Family & Friends");
    for (let i = 0; i < 10; i++) {
      const [id] = arrive(db, [person("ALEX TAN")]) as [number];
      fileCard(db, id, file(family));
    }
    const [next] = arrive(db, [person("ALEX TAN")]) as [number];
    expect(row(db, next).status).toBe("unreviewed");
    expect(reviewQueue(db).cards[0]).toMatchObject({ suggestedCategoryId: family });
    const id = row(db, next).merchantId!;
    expect(() => putRule(db, id, "out", file(family))).toThrow(/person/);
    expect(() => editTransaction(db, next, { ...file(family), scope: "always" })).toThrow(/person/);
    expect(row(db, next).status).toBe("unreviewed"); // the whole change was rolled back
  });

  it("uses what one bank taught for the other", () => {
    const db = getDb();
    const [one] = arrive(db, [{ accountId: ocbc(db), ...shop("BOOK NOOK") }]) as [number];
    fileCard(db, one, file(cat(db, "Shopping")));
    const [two] = arrive(db, [{ accountId: dbs(db), ...shop("BOOK NOOK") }]) as [number];
    expect(row(db, two)).toMatchObject({ status: "filed", categoryId: cat(db, "Shopping") });
  });

  it("keeps 'just this one' from teaching, and lets 'always' set the rule and update the past", () => {
    const db = getDb();
    const food = cat(db, "Food & Drinks");
    const gifts = cat(db, "Gifts");
    const [first] = arrive(db, [shop("NOODLE HOUSE")]) as [number];
    fileCard(db, first, file(food));
    const [second, third] = arrive(db, [shop("NOODLE HOUSE"), shop("NOODLE HOUSE")]) as [number, number];

    editTransaction(db, second, { ...file(gifts), scope: "once" });
    editTransaction(db, first, { ...file(gifts), scope: "once" });
    const [after] = arrive(db, [shop("NOODLE HOUSE")]) as [number];
    expect(row(db, after).categoryId).toBe(food);

    const result = editTransaction(db, third, { ...file(gifts), scope: "always", updatePast: true });
    expect(result.updatedPast).toBe(1); // only `after` still differed
    const [last] = arrive(db, [shop("NOODLE HOUSE")]) as [number];
    expect(row(db, last)).toMatchObject({ categoryId: gifts, status: "filed" });
    expect(getTransaction(db, after).categoryId).toBe(gifts);

    const id = row(db, last).merchantId!;
    expect(merchantRows(db, "noodle")[0]!.rules[0]).toMatchObject({ state: "auto", categoryId: gifts, direction: "out" });
    expect(removeRule(db, id, "out").rules[0]!.state).toBe("ask");
  });

  it("files waiting rows when a rule is set", () => {
    const db = getDb();
    const [one] = arrive(db, [shop("BUS CO")]) as [number];
    putRule(db, row(db, one).merchantId!, "out", file(cat(db, "Transport")));
    expect(row(db, one).status).toBe("filed");
  });

  it("restores a payback link that filing the expense as pass-through removed", () => {
    const db = getDb();
    const [expense, payback] = arrive(db, [{ amountCents: 3000, ...shop("NOODLE HOUSE") }, { amountCents: 1300, ...person("ALEX TAN", "in") }]) as [number, number];
    expect(candidates(db, payback, "noodle").rows[0]).toMatchObject({ availableCents: 3000 });
    fileCard(db, payback, { categoryId: null, treatment: "payback", paybackLinks: [{ expenseTxId: expense, amountCents: 1300 }] });
    expect(row(db, expense).status).toBe("unreviewed");
    fileCard(db, expense, { categoryId: null, treatment: "pass_through" });
    expect(row(db, expense).paybacks).toEqual([]);
    undoReview(db);
    expect(row(db, expense).paybacks).toHaveLength(1);
  });

  it("confirms a suggested transfer, and removes the pair when the treatment changes", () => {
    const db = getDb();
    const [out, into] = arrive(db, [
      { accountId: ocbc(db), date: "2026-01-05", amountCents: 5000, ...person("JO ONG") },
      { accountId: dbs(db), date: "2026-01-06", amountCents: 5000, ...person("JO ONG", "in") },
    ]) as [number, number];
    expect(suggestions(db)).toHaveLength(1);
    decideTransfer(db, out, into, "confirm");
    expect(row(db, out)).toMatchObject({ treatment: "own_transfer", status: "filed" });
    expect(suggestions(db)).toHaveLength(0);
    bulkEdit(db, { ids: [out], categoryId: cat(db, "Gifts"), treatment: "normal" });
    expect(db.prepare("SELECT status FROM transfer_pairs").pluck().get()).toBe("dismissed");
    expect(row(db, into)).toMatchObject({
      status: "unreviewed", treatment: "normal", filedBy: null, reason: null, categoryId: null,
    });
  });

  it("never lets review undo break a pair confirmed since the filing", () => {
    const db = getDb();
    const [other, out, into] = arrive(db, [
      shop("BOOK NOOK"),
      { accountId: ocbc(db), amountCents: 5000, ...person("JO ONG") },
      { accountId: dbs(db), amountCents: 5000, ...person("JO ONG", "in") },
    ]) as [number, number, number];
    fileCard(db, other, file(cat(db, "Shopping")));
    fileCard(db, out, { categoryId: null, treatment: "own_transfer" });
    decideTransfer(db, out, into, "confirm");
    expect(undoReview(db).canUndo).toBe(false); // only the unrelated filing was left to undo
    for (const id of [out, into]) expect(row(db, id).treatment).toBe("own_transfer");
    expect(row(db, other).status).toBe("unreviewed");
  });

  it("releases the other side when a hand-added side is changed or deleted", () => {
    const db = getDb();
    const manual = (accountId: number, direction: "in" | "out") => addTransaction(db, {
      accountId, date: "2026-01-05", direction, amountCents: 5000, merchantName: "Me",
      categoryId: null, treatment: "own_transfer",
    }).id;
    const [out, into] = [manual(ocbc(db), "out"), manual(dbs(db), "in")];
    decideTransfer(db, out, into, "confirm");
    editTransaction(db, out, { amountCents: 6000 });
    expect(row(db, into)).toMatchObject({ status: "unreviewed", treatment: "normal" });
    editTransaction(db, out, { amountCents: 5000 });
    decideTransfer(db, out, into, "confirm");
    removeTransaction(db, into);
    expect(row(db, out)).toMatchObject({ status: "unreviewed", treatment: "normal" });
  });
});
