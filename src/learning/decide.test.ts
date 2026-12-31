import { describe, expect, it } from "vitest";
import type { CleanedMerchant, MerchantKnowledge } from "../shared/types";
import { decide, similarMerchant } from "./index";

const names: Record<number, string> = { 1: "Food & Drinks", 2: "Shopping", 3: "Investment", 4: "Cash", 5: "Fees", 6: "Interest & Cashback" };
const cleaned = (o: Partial<CleanedMerchant> = {}): CleanedMerchant => ({
  name: "My Kampung", key: "mykampung", kind: "business", paymentType: "Debit card", system: null, ...o,
});
const known = (o: Partial<MerchantKnowledge> = {}): MerchantKnowledge => ({
  merchantId: 1, name: "My Kampung", key: "mykampung", kind: "business", alwaysAsk: false, rule: null, filings: [], ...o,
});
const filing = (categoryId = 1, date = "2026-11-05") => ({ categoryId, treatment: "normal" as const, date });
const run = (c: CleanedMerchant, k: MerchantKnowledge | null, others: MerchantKnowledge[] = []) =>
  decide({
    direction: "out", cleaned: c, known: k, others,
    systemCategories: { investment: 3, cash: 4, fees: 5, interest: 6 },
    categoryName: (id) => names[id]!,
  });

describe("decide", () => {
  it("never auto-files a person", () => {
    const d = run(cleaned({ kind: "person" }), known({
      kind: "person", filings: Array(10).fill(filing()),
      rule: { categoryId: 1, treatment: "normal", setOn: "2026-11-01" },
    }));
    expect(d).toMatchObject({ action: "ask", suggestedCategoryId: 1 });
  });
  it("follows the user's correction of the kind", () => {
    expect(run(cleaned({ kind: "person" }), known({ filings: [filing()] })).action).toBe("file");
  });
  it("files a consistent history with a reason", () => {
    expect(run(cleaned(), known({ filings: [filing()] }))).toEqual({
      action: "file", categoryId: 1, treatment: "normal", reason: "You filed My Kampung as Food & Drinks on 5 Nov",
    });
  });
  it("asks on a mixed history with the latest pre-selected", () => {
    expect(run(cleaned(), known({ filings: [filing(1), filing(2)] }))).toMatchObject({ action: "ask", suggestedCategoryId: 2 });
  });
  it("lets a rule win over filings and alwaysAsk win over a rule", () => {
    const rule = { categoryId: 2, treatment: "normal" as const, setOn: "2026-11-01" };
    expect(run(cleaned(), known({ rule, filings: [filing(1)] }))).toMatchObject({ action: "file", categoryId: 2 });
    expect(run(cleaned(), known({ rule, alwaysAsk: true }))).toMatchObject({ action: "ask", suggestedCategoryId: 2 });
  });
  it.each([["atm", 4], ["fees", 5], ["rebate", 6], ["interest", 6], ["tiger", 3]] as const)("files %s with no history", (s, id) => {
    const system = s === "fees" ? "conversion_fee" : s;
    expect(run(cleaned({ system, kind: "system" }), null)).toMatchObject({ action: "file", categoryId: id });
  });
  it("lets a correction of a system row win", () => {
    const c = cleaned({ system: "atm", kind: "system" });
    expect(run(c, known({ kind: "system", filings: [filing(2)] }))).toMatchObject({ action: "file", categoryId: 2 });
  });
  it("asks about an unrecognised bank row", () => {
    expect(run(cleaned({ kind: "system" }), null).action).toBe("ask");
  });
  it("suggests from a similar name but still asks", () => {
    const other = known({ merchantId: 2, name: "Corner Food Centre", key: "cornerfoodcentre", filings: [filing()] });
    expect(run(cleaned({ name: "Corner Food Cen", key: "cornerfoodcen" }), null, [other])).toMatchObject({
      action: "ask", suggestedCategoryId: 1,
    });
  });
  const noCategory = (treatment: "normal" | "investment" | "pass_through" | "own_transfer" | "payback") => ({
    categoryId: null, treatment, date: "2026-11-05",
  });
  it("auto-files pass-through without a category, from filings or a rule", () => {
    const acme = cleaned({ name: "Acme", key: "acme" });
    const pass = noCategory("pass_through");
    expect(run(acme, known({ name: "Acme", filings: [pass, pass] }))).toEqual({
      action: "file", categoryId: null, treatment: "pass_through", reason: "You filed Acme as pass-through on 5 Nov",
    });
    const rule = { categoryId: null, treatment: "pass_through" as const, setOn: "2026-11-01" };
    expect(run(acme, known({ rule }))).toMatchObject({ action: "file", categoryId: null, treatment: "pass_through" });
  });
  it.each(["own_transfer", "payback"] as const)("always asks for %s with it pre-selected", (t) => {
    const expected = { action: "ask", suggestedCategoryId: null, suggestedTreatment: t };
    expect(run(cleaned(), known({ filings: [noCategory(t)] }))).toMatchObject(expected);
    expect(run(cleaned(), known({ rule: { categoryId: null, treatment: t, setOn: "2026-11-01" } }))).toMatchObject(expected);
  });
  it("treats a different treatment as a different way", () => {
    const d = run(cleaned(), known({ filings: [filing(1), noCategory("pass_through")] }));
    expect(d).toMatchObject({ action: "ask", suggestedTreatment: "pass_through" });
  });
  it.each(["normal", "investment"] as const)("asks when %s has no category", (t) => {
    expect(run(cleaned(), known({ filings: [noCategory(t)] })).action).toBe("ask");
    expect(run(cleaned(), known({ filings: [filing(1), noCategory(t)] })).action).toBe("ask");
    expect(run(cleaned(), known({ rule: { categoryId: null, treatment: t, setOn: "2026-11-01" } })).action).toBe("ask");
  });
  it("selects nothing when completely new", () => {
    expect(run(cleaned(), null, [known({ name: "Citybus", key: "citybus" })])).toMatchObject({
      action: "ask", suggestedCategoryId: null, suggestedTreatment: null,
    });
    expect(similarMerchant("mykampung", [known({ key: "citybus" })])).toBeNull();
  });
});
