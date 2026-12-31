/** Investments against FIFO and fee totals worked out here. SGD and USD never share a figure. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { tigerEnd, tigerPdf, type TigerBuy, type TigerSpec } from "../helpers/tiger";

const buy = (date: string, ticker: string, name: string, shares: number, price: number): TigerBuy =>
  ({ date, time: "10:00:00", ticker, name, shares, price, commission: 99, platform: 100, gst: 18 });

const january: TigerSpec = {
  month: "2025-01",
  deposits: [{ date: "2025-01-06", sgd: 100_000 }],
  fx: [{ date: "2025-01-07", time: "05:00:00", sgd: 65_000, usd: 50_000 }],
  buys: [buy("2025-01-08", "ZZTA", "Made Up Alpha", 2, 10_000), buy("2025-01-08", "ZZTB", "Made Up Beta", 1, 5000)],
  rebates: [{ date: "2025-01-08", type: "Order Rebate", usd: 600 }],
};
const february: TigerSpec = {
  month: "2025-02", start: tigerEnd(january),
  deposits: [{ date: "2025-02-06", sgd: 100_000 }],
  fx: [{ date: "2025-02-07", time: "05:00:00", sgd: 65_000, usd: 50_000 }],
  buys: [buy("2025-02-10", "ZZTA", "Made Up Alpha", 3, 11_000)],
  rebates: [{ date: "2025-02-10", type: "Coupon Rebate", usd: 600 }],
};

describe.skipIf(!BROWSER)("investments", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.api.importPdf(tigerPdf(january));
    await app.api.importPdf(tigerPdf(february));
  }, 120_000);
  afterAll(async () => app?.close());

  const table = (name: string | RegExp) => app.page.getByRole("region", { name }).getByRole("table").first();
  const cells = async (name: string | RegExp, first: string | RegExp) =>
    (await table(name).getByRole("row").filter({ hasText: first }).first().getByRole("cell").allInnerTexts()).map((t) => t.trim());
  const summary = async () => {
    const region = app.page.getByRole("region", { name: "Summary" });
    const more = region.getByRole("button", { name: /^Show all/ });
    if (await more.count()) await more.click();
    const figures: Record<string, string> = {};
    for (const term of await region.getByRole("term").all()) {
      const value = await term.locator("xpath=following-sibling::dd[1]").innerText();
      figures[(await term.innerText()).trim()] = value.trim().replace("−", "-");
    }
    const all = (await region.getByRole("definition").allInnerTexts()).map((t) => t.trim().replace("−", "-"));
    return { figures, all };
  };
  const records = async (tab: string) => app.page.getByRole("tablist", { name: "Records" }).getByRole("tab", { name: tab }).click();

  it("shows the figures from two statements", async () => {
    await app.goto("/investments");
    const s = await summary();
    const values = s.all;
    for (const v of ["S$2,000.00", "S$1,300.00", "US$1,000.00", "S$700.00", "US$12.00", "US$6.51"]) {
      expect.soft(values.some((x) => x.includes(v)), `summary shows ${v}`).toBe(true);
    }
    expect.soft(values.some((x) => /-\s?US\$5\.49|US\$\s?-5\.49/.test(x)), "net fees after rebates -5.49").toBe(true);
    expect.soft(await cells("Per ticker", "ZZTA")).toEqual(["ZZTA", "5", "106.00", "530.00", "4.34", "0.00", "2", "91.4"]);
    expect.soft(await cells("Per ticker", "ZZTB")).toEqual(["ZZTB", "1", "50.00", "50.00", "2.17", "0.00", "1", "8.6"]);
    // A rebate on a day with two tickers is left for the user; with one ticker it is filled in.
    await records("Rebates");
    const rows = await app.page.getByRole("tabpanel", { name: "Rebates" }).getByRole("row").allInnerTexts();
    expect.soft(rows.find((r) => r.includes("10 Feb"))).toContain("ZZTA");
    expect.soft(rows.find((r) => r.includes("8 Jan"))).toMatch(/Maybe|Choose/);
  }, 40_000);

  it("reduces shares and invested first in, first out after a sale added by hand", async () => {
    await app.goto("/investments");
    await records("Trades");
    await app.page.getByRole("button", { name: "Add a trade" }).click();
    const form = app.page.getByRole("dialog", { name: "Add a trade" });
    await form.getByRole("radio", { name: "Sell" }).click();
    await form.getByRole("textbox", { name: "Ticker" }).fill("ZZTA");
    await form.getByRole("textbox", { name: "Shares" }).fill("3");
    await form.getByRole("textbox", { name: "Price (USD)" }).fill("120.00");
    await form.getByRole("textbox", { name: "Commission" }).fill("1.00");
    await form.getByRole("textbox", { name: "Platform fee" }).fill("1.00");
    await form.getByRole("textbox", { name: "GST" }).fill("0.18");
    await form.getByRole("button", { name: "Add trade" }).click();
    await soft(see(form).toHaveCount(0));
    await app.page.waitForLoadState("networkidle");
    // The sale takes both January shares and one February share: 2 shares at 110.00 are left.
    expect.soft(await cells("Per ticker", "ZZTA")).toEqual(["ZZTA", "2", "110.00", "220.00", "6.52", "0.00", "2", "81.5"]);
    expect.soft(await cells("Per ticker", "ZZTB")).toEqual(["ZZTB", "1", "50.00", "50.00", "2.17", "0.00", "1", "18.5"]);
    expect.soft((await summary()).all.some((v) => v.includes("US$8.69")), "total fees 8.69").toBe(true);
  }, 40_000);

  it("adds a dividend and a deposit by hand, and flags the deposit with no bank transfer", async () => {
    await app.goto("/investments");
    await records("Dividends");
    await app.page.getByRole("button", { name: "Add a dividend" }).click();
    let form = app.page.getByRole("dialog", { name: /Add a dividend/ });
    await form.getByRole("textbox", { name: /Ticker/ }).fill("ZZTA");
    await form.getByRole("textbox", { name: /Gross/ }).fill("10.00");
    await form.getByRole("textbox", { name: /Tax/ }).fill("3.00");
    await form.getByRole("button", { name: /^Add dividend/ }).click();
    await soft(see(form).toHaveCount(0));
    await app.page.waitForLoadState("networkidle");
    const { figures } = await summary();
    expect.soft(figures["Total dividends"]).toMatch(/US\$7\.00|US\$10\.00/);

    await records("Deposits");
    await app.page.getByRole("button", { name: "Add a deposit" }).click();
    form = app.page.getByRole("dialog", { name: /Add a deposit/ });
    await form.getByRole("textbox", { name: /Amount/ }).fill("123.00");
    await form.getByRole("button", { name: /^Add deposit/ }).click();
    await soft(see(form).toHaveCount(0));
    await app.page.waitForLoadState("networkidle");
    const panel = app.page.getByRole("tabpanel", { name: "Deposits" });
    await soft(see(panel).toContainText("No match"));
    await soft(see(panel).toContainText("2,123.00"));
    expect.soft((await summary()).figures["Total deposited"]).toBe("S$2,123.00");
  }, 40_000);

  it("keeps SGD and USD apart and shows every chart", async () => {
    await app.goto("/investments");
    const text = await app.page.getByRole("main").innerText();
    expect.soft(text).not.toMatch(/record of what you did|live prices|market value/i);
    for (const tab of ["Invested over time", "Split by ticker", "Deposits", "Fees and rebates", "Exchange rate"]) {
      await app.page.getByRole("tablist", { name: "Charts" }).getByRole("tab", { name: tab }).click();
      const panel = app.page.getByRole("tabpanel", { name: tab });
      await soft(see(panel).not.toBeEmpty());
      const shown = await panel.innerText();
      expect.soft(/SGD|S\$/.test(shown.replace(/US\$/g, "")) && /USD|US\$/.test(shown) && tab !== "Exchange rate", `${tab}: one currency only`).toBe(false);
    }
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 30_000);
});
