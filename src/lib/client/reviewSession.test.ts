import { describe, expect, it } from "vitest";
import * as r from "./reviewSession";
import { card, categories, category, queue, tx } from "./testing";

const COLORS = ["cat-1", "x1", "x2"];
const run = (state: r.ReviewState, ...actions: r.ReviewAction[]) => actions.reduce(r.reviewReducer, state);
const start = (cards = [card(1), card(2), card(3)], done = 0) =>
  run(r.initialReview(COLORS), { type: "loaded", queue: queue(cards, done), categories });

describe("review session", () => {
  it("opens on the first card with what is suggested, and resumes the count", () => {
    expect(r.phase(r.initialReview(COLORS))).toBe("loading");
    const s = start([card(5, {}, { suggestedCategoryId: 2 })], 11);
    expect(r.currentCard(s)!.tx.id).toBe(5);
    expect(s.draft).toMatchObject({ categoryId: 2, treatment: "normal", personName: "" });
    expect(r.progress(s)).toMatchObject({ position: 12, total: 12 });
    expect(r.phase(start([]))).toBe("empty");
  });

  it("pre-fills a person, an investment and an own transfer", () => {
    expect(start([card(1, { merchantKind: "person", merchantName: "Sam Lee" })]).draft!.personName).toBe("Sam Lee");
    const invest = start([card(1, {}, { suggestedTreatment: "investment" })]);
    expect(invest.draft).toMatchObject({ categoryId: 12, treatment: "normal" });
    expect(r.fileInput(invest)).toMatchObject({ categoryId: 12, treatment: "investment" });
    const own = start([card(1, {}, { suggestedTreatment: "own_transfer" })]);
    expect(r.canSave(own)).toBe(true);
    expect(r.fileInput(own)).toMatchObject({ categoryId: null, treatment: "own_transfer" });
  });

  it("chooses by key within the card's direction", () => {
    let s = start();
    expect(r.canSave(s)).toBe(false);
    s = run(s, { type: "categoryKey", key: "3" });
    expect(r.fileInput(s)).toMatchObject({ categoryId: 3, treatment: "normal", splits: [], paybackLinks: [] });
    const income = run(start([card(1, { direction: "in" })]), { type: "categoryKey", key: "3" });
    expect(income.draft!.categoryId).toBe(17);
    expect(run(income, { type: "categoryKey", key: "C" })).toBe(income);
    expect(run(income, { type: "split" })).toBe(income);
  });

  it("treatments replace the category and toggle off", () => {
    let s = run(start(), { type: "category", id: 1 }, { type: "treatment", treatment: "pass_through" });
    expect(s.draft).toMatchObject({ categoryId: null, treatment: "pass_through" });
    s = run(s, { type: "treatment", treatment: "pass_through" });
    expect(s.draft!.treatment).toBe("normal");
    expect(run(s, { type: "treatment", treatment: "payback" })).toBe(s);
  });

  it("requires split parts to add up exactly", () => {
    let s = run(start(), { type: "category", id: 1 }, { type: "split" });
    expect(s.draft!.splits).toEqual([{ categoryId: 1, amount: "30.00" }, { categoryId: null, amount: "0.00" }]);
    s = run(s, { type: "splitAmount", part: 0, amount: "17.5" });
    expect(s.draft!.splits![1]!.amount).toBe("12.50");
    expect(r.canSave(s)).toBe(false);
    s = run(s, { type: "splitCategory", part: 1, categoryId: 2 });
    expect(r.canSave(s)).toBe(true);
    expect(r.fileInput(s)).toMatchObject({
      categoryId: null, treatment: "normal",
      splits: [{ categoryId: 1, amountCents: 1750 }, { categoryId: 2, amountCents: 1250 }],
    });
    s = run(s, { type: "splitAmount", part: 1, amount: "10" });
    expect([r.splitLeft(s), r.canSave(s)]).toEqual([250, false]);
    s = run(s, { type: "addPart" });
    expect(s.draft!.splits![2]!.amount).toBe("2.50");
    expect(run(s, { type: "removePart", part: 2 }).draft!.splits).toHaveLength(2);
    expect(r.splitChoices(s).map((c) => c.id)).not.toContain(12);
    expect([r.partCents("abc"), r.partCents("-1"), r.partCents("1.234")]).toEqual([null, null, null]);
  });

  it("keeps payback links within the payment and each expense", () => {
    let s = run(start([card(1, { direction: "in", amountCents: 2000 })]), { type: "treatment", treatment: "payback" });
    expect(r.canSave(s)).toBe(true);
    s = run(s, { type: "link", expenseTxId: 8, availableCents: 1300 }, { type: "link", expenseTxId: 9, availableCents: 5000 });
    expect(s.draft!.links.map((l) => l.amountCents)).toEqual([1300, 700]);
    const full = run(s, { type: "link", expenseTxId: 10, availableCents: 100 });
    expect(full.draft!.links).toHaveLength(2);
    s = run(s, { type: "linkAmount", expenseTxId: 9, amountCents: 9999 });
    expect(r.linkedCents(s.draft!)).toBe(2000);
    s = run(s, { type: "linkAmount", expenseTxId: 8, amountCents: 100 }, { type: "linkAmount", expenseTxId: 9, amountCents: 9999 });
    expect(r.linkedCents(s.draft!)).toBe(2000);
    s = run(s, { type: "link", expenseTxId: 8, availableCents: 1300 });
    expect(r.fileInput(s)).toMatchObject({ treatment: "payback", paybackLinks: [{ expenseTxId: 9 }] });
  });

  it("moves on after filing, drops rows filed with it, and goes back to edit", () => {
    let s = run(start(), { type: "category", id: 1 }, { type: "note", note: " lunch " }, { type: "addTag", name: "JB trip" },
      { type: "addTag", name: "jb TRIP" });
    expect(r.fileInput(s)).toMatchObject({ note: "lunch", tags: ["JB trip"] });
    s = run(s, { type: "filed", queue: queue([card(3)], 2, 3), alsoFiled: [tx(2)] });
    expect(r.currentCard(s)!.tx.id).toBe(3);
    expect(s.message).toBe("Shop 1: Food & Drinks. 1 more from this upload filed the same way.");
    expect(r.progress(s)).toMatchObject({ position: 3, total: 3 });

    s = run(s, { type: "back" });
    expect(r.currentCard(s)!.tx.id).toBe(1);
    expect([r.isHandled(s), s.motion, s.draft!.categoryId, s.draft!.note]).toEqual([true, -1, 1, " lunch "]);
    expect(run(s, { type: "back" })).toBe(s);
    s = run(s, { type: "category", id: 2 }, { type: "refiled", queue: queue([card(3)], 2, 3), alsoFiled: [tx(2)] });
    expect(s.message).toBe("Shop 1: Groceries. 1 more from this upload filed the same way.");
    expect(r.currentCard(s)!.tx.id).toBe(3);
    expect(run(s, { type: "back" }).draft!.categoryId).toBe(2);
  });

  it("shows the summary after the last card", () => {
    const s = run(start([card(1, { importId: 4 })]), { type: "category", id: 1 },
      { type: "filed", queue: queue([], 1, 1), alsoFiled: [] });
    expect([r.phase(s), r.currentCard(s)]).toEqual(["summary", null]);
    expect(r.sessionImportIds(s)).toEqual([4]);
    expect(r.progress(s).fraction).toBe(1);
  });

  it("says where a skipped card went, and undo brings it back first", () => {
    let s = run(start(), { type: "skipped", queue: queue([card(2), card(3)], 1, 3) });
    expect(s.message).toBe("Shop 1 went to Miscellaneous. Press U to bring it back.");
    expect(s.past[0]!.skipped).toBe(true);
    s = run(s, { type: "undone", queue: queue([card(2), card(3), card(1)], 0, 3, false) });
    expect([r.currentCard(s)!.tx.id, s.past.length, s.message]).toEqual([1, 0, "Undone: Shop 1 is back."]);
  });

  it("undoes a correction by restoring the earlier answer, then the filing itself", () => {
    let s = run(start(), { type: "category", id: 1 }, { type: "filed", queue: queue([card(2), card(3)], 1, 3), alsoFiled: [] },
      { type: "back" }, { type: "category", id: 2 }, { type: "refiled", queue: queue([card(2), card(3)], 1, 3), alsoFiled: [] });
    s = run(s, { type: "undone", queue: queue([card(2), card(3)], 1, 3) });
    expect([r.currentCard(s)!.tx.id, r.isHandled(s), s.draft!.categoryId]).toEqual([1, true, 1]);
    expect(s.message).toBe("Undone: Shop 1 is as it was before.");
    s = run(s, { type: "undone", queue: queue([card(1), card(2), card(3)], 0, 3, false) });
    expect([r.currentCard(s)!.tx.id, r.isHandled(s), s.log]).toEqual([1, false, []]);
  });

  it("can reopen a skipped row from the summary", () => {
    const s = run(start([]), { type: "reopen", tx: tx(9, { status: "filed", categoryId: 14 }) });
    // It was filed to Miscellaneous when skipped, so that is what it shows and Enter works.
    expect([r.isHandled(s), r.phase(s), s.draft!.categoryId, r.canSave(s)]).toEqual([true, "card", 14, true]);
  });

  it("makes and selects a new category, with a free colour and a key that moves nothing", () => {
    let s = run(start(), { type: "newCategory" });
    expect(s.draft!.newCategory).toEqual({ name: "", color: "x1" });
    expect(r.canSave(s)).toBe(false);
    s = run(s, { type: "newCategoryName", name: "Pets" });
    const before = s.keys;
    s = run(s, { type: "categoryReady", category: category(19, "Pets", { color: "x1" }), existed: false });
    expect(s.draft).toMatchObject({ categoryId: 19, newCategory: null });
    expect(s.message).toBe("Pets is ready and selected. Its key is E.");
    expect(s.keys).toMatchObject(before);
    expect(r.findByName(s, " pets ")!.id).toBe(19);
    expect(run(s, { type: "categoryKey", key: "E" }).draft!.categoryId).toBe(19);
  });

  it("opens details and more, and forgets that on the next card", () => {
    const s = run(start(), { type: "details" }, { type: "more" });
    expect(s.draft).toMatchObject({ detailsOpen: true, moreOpen: true });
    const next = run(s, { type: "skipped", queue: queue([card(2)], 1, 2) }, { type: "back" });
    expect(next.draft).toMatchObject({ detailsOpen: false, moreOpen: false });
  });
});

describe("review session: Later", () => {
  const later: r.ReviewAction = { type: "later" };
  const unlater: r.ReviewAction = { type: "unlater" };
  const ids = (s: r.ReviewState) => s.waiting.map((c) => c.tx.id);
  const on = (s: r.ReviewState) => r.currentCard(s)?.tx.id;

  it("sets one card aside, moves the bar and leaves the total", () => {
    const s = run(start(), later);
    expect([on(s), ids(s), s.aside, s.left]).toEqual([2, [2, 3], 1, 3]);
    expect(r.progress(s)).toMatchObject({ position: 2, total: 3 });
    expect(r.canUndo(s)).toBe(true);
    expect(s.message).toContain("Shop 1 is set aside");
    const back = run(s, unlater);
    expect([on(back), ids(back), back.aside, back.later, r.canUndo(back)]).toEqual([1, [1, 2, 3], 0, [], false]);
  });

  it("keeps several aside, and shows the summary when only those are left", () => {
    let s = run(start(), later, later);
    expect(r.progress(s)).toMatchObject({ position: 3, total: 3 });
    s = run(s, later);
    expect([r.phase(s), s.aside, s.left]).toEqual(["summary", 3, 3]);
    s = run(s, unlater);
    expect([r.phase(s), on(s)]).toEqual(["card", 3]);
    // "Do them now": they wait again once the queue is read anew.
    s = run(s, later, { type: "resumeLater" }, { type: "loaded", queue: queue([card(1), card(2), card(3)]), categories });
    expect([ids(s), s.aside, s.past, r.canUndo(s)]).toEqual([[1, 2, 3], 0, [], false]);
  });

  it("works on the last card", () => {
    const s = run(start([card(1)]), later);
    expect([r.phase(s), r.progress(s).position]).toEqual(["summary", 1]);
  });

  it("goes Back to a card just set aside, where it can be answered, skipped or passed again", () => {
    const s = run(start(), later, { type: "back" });
    expect([on(s), r.isHandled(s)]).toEqual([1, false]);
    const passed = run(s, later);
    expect([on(passed), passed.aside, passed.log.length]).toEqual([2, 1, 1]);
    const filed = run(s, { type: "category", id: 1 }, { type: "filed", queue: queue([card(2), card(3)], 1, 3), alsoFiled: [] });
    expect([on(filed), filed.aside, filed.later]).toEqual([2, 0, []]);
    // Taking that answer back returns the card to the screen, no longer set aside.
    const undone = run(filed, { type: "undone", queue: queue([card(1), card(2), card(3)]) });
    expect([on(undone), undone.aside, r.canUndo(undone)]).toEqual([1, 0, false]);
    const skipped = run(s, { type: "skipped", queue: queue([card(2), card(3)], 1, 3) });
    expect([on(skipped), skipped.aside, skipped.past[0]!.skipped]).toEqual([2, 0, true]);
  });

  it("undoes mixed steps newest first", () => {
    // Later 1, answer 2, later 3, skip 4.
    const all = [card(1), card(2), card(3), card(4)];
    let s = run(start(all), later, { type: "category", id: 1 },
      { type: "filed", queue: queue([card(1), card(3), card(4)], 1, 4), alsoFiled: [] },
      later, { type: "skipped", queue: queue([card(1), card(3)], 2, 4) });
    expect([r.phase(s), s.aside, s.left]).toEqual(["summary", 2, 2]);
    s = run(s, { type: "undone", queue: queue([card(1), card(3), card(4)], 1, 4) });
    expect([on(s), ids(s), s.aside]).toEqual([4, [4], 2]);
    s = run(s, unlater);
    expect([on(s), ids(s), s.aside]).toEqual([3, [3, 4], 1]);
    s = run(s, { type: "undone", queue: queue(all, 0, 4) });
    expect([on(s), ids(s), s.aside]).toEqual([2, [2, 3, 4], 1]);
    s = run(s, unlater);
    expect([on(s), ids(s), s.aside, r.canUndo(s)]).toEqual([1, [1, 2, 3, 4], 0, false]);
  });

  it("drops a card set aside when another answer files it, and sets it aside again on undo", () => {
    const sibling = [card(1, { merchantId: 7 }), card(2, { merchantId: 7 })];
    let s = run(start(sibling), later);
    expect([on(s), ids(s)]).toEqual([2, [2]]); // the sibling still comes
    s = run(s, { type: "category", id: 1 }, { type: "filed", queue: queue([], 1, 1), alsoFiled: [] });
    expect([r.phase(s), s.aside, s.past.map((h) => h.card.tx.id)]).toEqual(["summary", 0, [2]]);
    s = run(s, { type: "undone", queue: queue(sibling, 0, 1) });
    expect([on(s), ids(s), s.aside]).toEqual([2, [2], 1]);
    s = run(s, unlater);
    expect([on(s), ids(s), s.aside]).toEqual([1, [1, 2], 0]);
  });

  it("keeps cards aside when the queue is read again in the same round", () => {
    const s = run(start(), later, { type: "loaded", queue: queue([card(1), card(2), card(3)]), categories });
    expect([on(s), ids(s), s.aside, r.canUndo(s)]).toEqual([2, [2, 3], 1, true]);
  });
});

describe("review session: Paid me back", () => {
  const incoming = card(1, { direction: "in", merchantKind: "person" }, { suggestedTreatment: "payback" });

  it("is never pre-selected, and can be saved without a link", () => {
    let s = start([incoming]);
    expect([s.draft!.treatment, r.canSave(s)]).toEqual(["normal", false]);
    s = run(s, { type: "treatment", treatment: "payback" }, { type: "link", expenseTxId: 9, availableCents: 500 });
    expect(r.fileInput(s).paybackLinks).toEqual([{ expenseTxId: 9, amountCents: 500 }]);
    s = run(s, { type: "unlinkAll" });
    expect(r.fileInput(s)).toMatchObject({ treatment: "payback", categoryId: null, paybackLinks: [] });
    expect(run(s, { type: "categoryKey", key: "1" }).draft!.treatment).toBe("normal");
  });
});
