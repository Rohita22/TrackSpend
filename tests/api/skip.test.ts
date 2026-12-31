/** Default categories, and skip filing one card under Miscellaneous (contract section 5). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReviewQueue, Transaction } from "@/shared/types";
import { client } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { card, fromPerson, ocbcPdf, payNowPerson, type Row } from "../helpers/statements";

const REASON = "You skipped this, so it went to Miscellaneous";

/** The prompt's lists, with "Miscellaneous" in place of both "Other"s (user's decision). */
const SPENDING = [
  "Food & Drinks", "Groceries", "Transport", "Shopping", "Personal Care", "Entertainment",
  "Subscriptions & Phone", "Driving Lessons", "Gifts", "Family & Friends", "Cash", "Investment", "Fees",
  "Miscellaneous",
];
const INCOME = ["Salary", "Family", "Interest & Cashback", "Miscellaneous"];

describe.skipIf(!API_ENABLED)("default categories and skipping a card", () => {
  let server: Server;
  const api = client(() => server);
  let miscOut: number;
  let miscIn: number;
  beforeAll(async () => {
    server = await startServer();
    miscOut = await api.category("Miscellaneous", "spending");
    miscIn = await api.category("Miscellaneous", "income");
  }, 60_000);
  afterAll(async () => server?.stop());

  const ocbc = (month: string, rows: Row[]) => api.importPdf(ocbcPdf({ month, opening: 1_000_000, rows }));
  const skip = (tx: Transaction) => api.call<ReviewQueue>("POST", `/api/review/${tx.id}/skip`);
  const range = (month: string) => [`${month}-01`, `${month}-28`] as const;
  const cardFor = async (tx: Transaction) => (await api.queue()).cards.find((c) => c.tx.id === tx.id);
  const skipped = (categoryId: number) => ({
    status: "filed", filedBy: "user", categoryId, treatment: "normal", reason: REASON,
  });

  it("starts with exactly the default categories, in order", async () => {
    const all = await api.categories();
    const names = (kind: "spending" | "income") =>
      all.filter((c) => c.kind === kind).sort((a, b) => a.sort - b.sort).map((c) => c.name);
    expect(names("spending")).toEqual(SPENDING);
    expect(names("income")).toEqual(INCOME);
    expect(all).toHaveLength(SPENDING.length + INCOME.length);
  });

  it("files only that card under Miscellaneous and counts it in Spent", async () => {
    await ocbc("2025-01", [1, 2, 3].map((d) => card(`2025-01-0${d}`, "PANGOLIN PRINTS", 100 * d)));
    const [first, second, third] = await api.rows("PANGOLIN");
    const before = (await api.dashboard("all", ...range("2025-01"))).headline.spentCents;
    const queue = await skip(first!);
    expect(queue.cards.map((c) => c.tx.id)).not.toContain(first!.id);
    expect(queue.cards.map((c) => c.tx.id)).toEqual(expect.arrayContaining([second!.id, third!.id]));

    const [a, b, c] = await api.rows("PANGOLIN");
    expect(a).toMatchObject(skipped(miscOut));
    expect([b!.status, c!.status]).toEqual(["unreviewed", "unreviewed"]);
    const d = await api.dashboard("all", ...range("2025-01"));
    expect(d.headline.spentCents).toBe(before);
    expect(d.byCategory.find((x) => x.categoryId === miscOut)?.cents).toBe(100);
    const list = await api.transactions({ from: "2025-01-01", to: "2025-01-28", categoryId: miscOut, counts: "spent" });
    expect(list.rows.map((t) => [t.id, t.countedCents])).toEqual([[first!.id, 100]]);
  });

  it("files money in under the income Miscellaneous and counts it in Money in, for a person too", async () => {
    await ocbc("2025-02", [
      fromPerson("2025-02-02", "PAYER PLACEHOLDER", 1500),
      payNowPerson("2025-02-03", "PAYEE PLACEHOLDER", 700),
    ]);
    const incoming = (await api.rows("PAYER PLACEHOLDER"))[0]!;
    const outgoing = (await api.rows("PAYEE PLACEHOLDER"))[0]!;
    expect([incoming.merchantKind, outgoing.merchantKind]).toEqual(["person", "person"]);
    await skip(incoming);
    await skip(outgoing);
    expect((await api.rows("PAYER PLACEHOLDER"))[0]).toMatchObject(skipped(miscIn));
    expect((await api.rows("PAYEE PLACEHOLDER"))[0]).toMatchObject(skipped(miscOut));
    const d = await api.dashboard("all", ...range("2025-02"));
    expect([d.headline.inCents, d.headline.spentCents]).toEqual([1500, 700]);
    expect(d.incomeByCategory.find((x) => x.categoryId === miscIn)?.cents).toBe(1500);
  });

  it("teaches nothing: the merchant is asked about again, without Miscellaneous pre-selected", async () => {
    await ocbc("2025-03", [card("2025-03-02", "TAPIR TAILORS", 900)]);
    await skip((await api.rows("TAPIR"))[0]!);
    const next = await ocbc("2025-04", [card("2025-04-02", "TAPIR TAILORS", 910)]);
    expect(next.autoFiled).toEqual([]);
    const asked = await cardFor((await api.rows("TAPIR")).at(-1)!);
    expect(asked).toBeDefined();
    expect(asked!.suggestedCategoryId).toBeNull();
    const merchant = (await api.merchants()).find((m) => m.id === asked!.tx.merchantId)!;
    expect(merchant.rules.filter((r) => r.state === "auto" || r.categoryId === miscOut)).toEqual([]);
  });

  it("undo brings the skipped card back", async () => {
    await ocbc("2025-05", [card("2025-05-02", "AXOLOTL AQUARIUM", 1100)]);
    const tx = (await api.rows("AXOLOTL"))[0]!;
    await skip(tx);
    const queue = await api.call<ReviewQueue>("POST", "/api/review/undo");
    expect(queue.cards.map((c) => c.tx.id)).toContain(tx.id);
    expect((await api.rows("AXOLOTL"))[0]).toMatchObject({
      status: "unreviewed", filedBy: null, categoryId: null, treatment: "normal",
    });
    expect((await api.dashboard("all", ...range("2025-05"))).headline.spentCents).toBe(1100);
  });

  it("teaches once the skipped row is filed again", async () => {
    const food = await api.category("Food & Drinks");
    await ocbc("2025-06", [card("2025-06-02", "CAPYBARA CANTEEN", 650)]);
    const tx = (await api.rows("CAPYBARA"))[0]!;
    await skip(tx);
    await api.patch(tx.id, { categoryId: food });
    const next = await ocbc("2025-07", [card("2025-07-02", "CAPYBARA CANTEEN", 660)]);
    expect(next.autoFiled.map((t) => t.categoryId)).toEqual([food]);
  });
});
