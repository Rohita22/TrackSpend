/** Dashboard numbers against totals worked out here from the made-up rows. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, cents, openApp, pdf, type App, type Card } from "../helpers/browser";
import { atm, card, dbsCard, dbsPdf, fromPerson, interest, ocbcPdf, payNowPerson, toTiger, type Row } from "../helpers/statements";

type Bank = "ocbc" | "dbs";
/** What each row should end up counting as, after the review below. */
interface Entry {
  bank: Bank; month: number; kind: "spent" | "in" | "invested" | "moved-out" | "moved-in" | "none";
  cents: number; category?: string;
}
const e = (bank: Bank, month: number, kind: Entry["kind"], amount: number, category?: string): Entry =>
  ({ bank, month, kind, cents: amount, category });

const ledger: Entry[] = [
  // January. The 30.00 meal has 13.00 paid back in February: it counts 17.00 in January.
  e("ocbc", 1, "spent", 3000 - 1300, "Food & Drinks"),
  e("ocbc", 1, "spent", 7500, "Shopping"), e("ocbc", 1, "spent", 2500, "Groceries"),
  e("ocbc", 1, "invested", 50_000), e("ocbc", 1, "moved-out", 25_000), e("dbs", 1, "moved-in", 25_000),
  e("ocbc", 1, "in", 500, "Family"), e("ocbc", 1, "in", 111, "Interest & Cashback"),
  e("dbs", 1, "spent", 900, "Transport"),
  // February
  e("ocbc", 2, "spent", 2000, "Food & Drinks"), e("ocbc", 2, "spent", 6000, "Cash"), e("dbs", 2, "spent", 1200, "Transport"),
  // March. The 310.00 pair is undone with "Not a transfer".
  e("ocbc", 3, "spent", 700, "Food & Drinks"), e("ocbc", 3, "spent", 31_000, "Gifts"), e("dbs", 3, "in", 31_000, "Salary"),
];

const d = (m: number, day: number) => `2025-0${m}-${String(day).padStart(2, "0")}`;
const statements: [Bank, number, Row[]][] = [
  ["ocbc", 1, [
    card(d(1, 2), "MEERKAT DINER", 3000), card(d(1, 3), "GIRAFFE STORE", 10_000), toTiger(d(1, 5), 50_000),
    payNowPerson(d(1, 10), "SELF PLACEHOLDER", 25_000), fromPerson(d(1, 12), "PAYER ALPHA", 500), interest(d(1, 20), 111),
  ]],
  ["dbs", 1, [
    { date: d(1, 11), type: "Advice Funds Transfer", details: ["IB:SELF PLACEHOLDER"], in: 25_000 },
    dbsCard(d(1, 15), "IGUANA CABS", 900),
  ]],
  ["ocbc", 2, [
    fromPerson(d(2, 2), "PAYER BETA", 1300), payNowPerson(d(2, 4), "PASS OUT", 4000), fromPerson(d(2, 5), "PASS IN", 4000),
    card(d(2, 8), "MEERKAT DINER", 2000), atm(d(2, 9), 6000),
  ]],
  ["dbs", 2, [dbsCard(d(2, 15), "IGUANA CABS", 1200)]],
  ["ocbc", 3, [card(d(3, 3), "MEERKAT DINER", 700), payNowPerson(d(3, 10), "SELF PLACEHOLDER", 31_000)]],
  ["dbs", 3, [{ date: d(3, 11), type: "Advice Funds Transfer", details: ["IB:SELF PLACEHOLDER"], in: 31_000 }]],
];

const sum = (list: Entry[]) => list.reduce((a, x) => a + x.cents, 0);
const pick = (months: number[], bank: Bank | "all", kind: Entry["kind"]) =>
  ledger.filter((x) => months.includes(x.month) && (bank === "all" || x.bank === bank) && x.kind === kind);
const money = (c: number) => (c / 100).toLocaleString("en-SG", { minimumFractionDigits: 2 });

describe.skipIf(!BROWSER)("dashboard numbers", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.goto("/");
    const balances: Record<Bank, number> = { ocbc: 1_000_000, dbs: 500_000 };
    await app.upload(statements.map(([bank, month, rows], i) => {
      const opening = balances[bank];
      balances[bank] += rows.reduce((a, r) => a + (r.in ?? 0) - (r.out ?? 0), 0);
      return pdf(`s${i}.pdf`, (bank === "ocbc" ? ocbcPdf : dbsPdf)({ month: `2025-0${month}`, opening, rows }));
    }));
    await app.save();
    await app.reviewAll(act);
    // "Not a transfer" on the 310.00 pair, then answer its two cards.
    const pair = app.summary().getByRole("listitem").filter({ hasText: "310.00" });
    await pair.getByRole("button", { name: "Not a transfer" }).click();
    await app.page.waitForLoadState("networkidle");
    await app.closeDialog();
    await app.page.getByRole("button", { name: /^Finish \d+ cards?/ }).first().click();
    await see(app.reviewing()).toBeVisible();
    await app.reviewAll(act);
    if (await app.summary().count()) await app.closeDialog();
  }, 110_000);
  afterAll(async () => app?.close());

  async function act(c: Card) {
    const { page } = app;
    const has = (s: string) => c.bank.includes(s);
    if (has("MEERKAT")) return app.key("1", "Enter");
    if (has("IGUANA")) return app.key("3", "Enter");
    if (has("GIRAFFE")) {
      await app.key("s");
      await app.choose(page.getByRole("combobox", { name: /Category of part 1/ }), /Shopping/);
      await page.getByRole("textbox", { name: "Amount of part 1" }).fill("75.00");
      await app.choose(page.getByRole("combobox", { name: /Category of part 2/ }), /Groceries/);
      await page.getByRole("textbox", { name: "Amount of part 2" }).fill("25.00");
      return app.key("Enter");
    }
    if (has("PAYER BETA")) {
      await app.key("b");
      await page.getByRole("textbox", { name: "Search recent expenses" }).fill("meerkat");
      await app.reviewing().getByRole("button", { name: /Meerkat Diner 2 Jan/ }).click();
      await see(app.reviewing()).toContainText("Fully linked");
      return app.reviewing().getByRole("button", { name: /^Save and / }).click();
    }
    if (has("PASS ")) return app.key("p", "Enter");
    if (has("PAYER ALPHA")) return app.key("2", "Enter");
    if (has("SELF PLACEHOLDER")) return app.key(has("IB:") ? "1" : "9", "Enter");
    throw new Error(`Unexpected card ${JSON.stringify(c)}`);
  }

  const views = [
    ["January", "month=2025-01", [1]], ["February", "month=2025-02", [2]], ["March", "month=2025-03", [3]],
    ["range Jan to Feb", "from=2025-01-01&to=2025-02-28", [1, 2]], ["year 2025", "year=2025", [1, 2, 3]],
  ] as const;

  it("shows the headline, category and moved figures in every period and account", async () => {
    const { page } = app;
    for (const [name, query, months] of views) {
      await app.goto(`/?${query}`);
      for (const bank of ["all", "ocbc", "dbs"] as const) {
        const button = page.getByRole("group", { name: "Accounts" }).getByRole("button", { name: bank === "all" ? /^Both/ : new RegExp(`^${bank.toUpperCase()}`) });
        await button.click();
        await page.waitForLoadState("networkidle");
        const where = `${name}, ${bank}`;
        for (const [label, kind] of [["Spent", "spent"], ["Money in", "in"], ["Invested", "invested"]] as const) {
          await expect.poll(() => app.headline(label), { message: `${where}: ${label}`, timeout: 3000 })
            .toBe(sum(pick([...months], bank, kind))).catch((error) => expect.soft(error.message, `${where}: ${label}`).toBe(""));
        }
        const region = page.getByRole("region", { name: "Spending" });
        const more = region.getByRole("button", { name: /^Show all/ });
        if (await more.count()) await more.click();
        const shown: Record<string, number> = {};
        for (const text of await region.getByRole("button").allInnerTexts()) {
          const m = /^([\s\S]*?)\s*([\d,]+\.\d\d)$/.exec(text.trim());
          if (m && cents(m[2]!) && !/^Show/.test(m[1]!) && m[1]!.trim() !== "Investment") shown[m[1]!.trim()] = cents(m[2]!);
        }
        const wanted: Record<string, number> = {};
        for (const x of pick([...months], bank, "spent")) wanted[x.category!] = (wanted[x.category!] ?? 0) + x.cents;
        expect.soft(shown, `${where}: spending by category`).toEqual(wanted);
        const moved = pick([...months], bank, bank === "ocbc" ? "moved-out" : "moved-in");
        if (bank !== "all" && moved.length) {
          await soft(see(page.getByRole("main"), `${where}: moved line`).toContainText(new RegExp(`Moved between your accounts:.{0,30}S\\$${money(sum(moved))}`)));
        }
      }
      await page.getByRole("group", { name: "Accounts" }).getByRole("button", { name: /^Both/ }).click();
    }
    await app.goto("/?month=2025-02");
    await soft(see(page.getByRole("main")).toContainText(/Passed through you: S\$40\.00/));
  }, 90_000);

  it("opens a list that adds up to each number", async () => {
    const { page } = app;
    for (const [name, query, months] of [views[0], views[3], views[4]]) {
      await app.goto(`/?${query}`);
      const headline = (label: string) => page.getByRole("main").getByRole("button", { name: new RegExp(`^${label} S\\$`) });
      await app.drill(headline("Spent"), sum(pick([...months], "all", "spent")), `${name}: Spent`);
      await app.drill(headline("Money in"), sum(pick([...months], "all", "in")), `${name}: Money in`);
      await app.drill(headline("Invested"), sum(pick([...months], "all", "invested")), `${name}: Invested`);
      const region = page.getByRole("region", { name: "Spending" });
      for (const category of ["Food & Drinks", "Shopping", "Groceries", "Transport"]) {
        const expected = sum(pick([...months], "all", "spent").filter((x) => x.category === category));
        await app.drill(region.getByRole("button", { name: new RegExp(`^${category} `) }), expected, `${name}: ${category}`);
      }
    }
    // Chart marks and the Merchants tab, for the year.
    await app.goto("/?year=2025");
    for (const [month, label] of [[1, "January"], [2, "February"], [3, "March"]] as const) {
      const expected = sum(pick([month], "all", "spent"));
      await app.drill(page.getByRole("button", { name: new RegExp(`^${label} 2025, Spent`) }), expected, `trend bar ${label}`);
    }
    await page.getByRole("tab", { name: "Merchants" }).click();
    const meerkat = sum(pick([1, 2, 3], "all", "spent").filter((x) => x.category === "Food & Drinks"));
    await app.drill(page.getByRole("tabpanel").getByRole("button", { name: /Meerkat Diner/ }), meerkat, "top merchant");
  }, 90_000);

  it("keeps the account filter when clicking through to the transactions", async () => {
    const { page } = app;
    await app.goto("/?month=2025-01");
    await page.getByRole("group", { name: "Accounts" }).getByRole("button", { name: /^DBS/ }).click();
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Transactions" }).click();
    await soft(see(page.getByRole("main").getByRole("status").first()).toContainText("2 transactions, S$9.00 spent"));
  }, 30_000);

  it("shows every chart without errors", async () => {
    await app.goto("/?month=2025-03");
    for (const tab of ["Months", "In and out", "Money flow", "Every day", "Merchants", "Accounts and payment", "Auto-filing"]) {
      await app.page.getByRole("tab", { name: tab }).click();
      await soft(see(app.page.getByRole("tabpanel"), tab).not.toBeEmpty());
      await soft(see(app.page.getByRole("tabpanel").getByRole("alert"), tab).toHaveCount(0));
    }
    await soft(see(app.page.getByRole("region", { name: "Running total" })).toContainText(/March[\s\S]*February|February[\s\S]*March/));
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 40_000);
});
