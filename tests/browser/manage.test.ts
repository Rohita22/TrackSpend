/** Transactions, merchants, categories, undo of an upload, and backup and restore. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { atm, card, fromPerson, ocbcPdf, payNowPerson } from "../helpers/statements";

describe.skipIf(!BROWSER)("transactions, merchants, categories and backup", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.api.importPdf(ocbcPdf({ month: "2025-01", opening: 1_000_000, rows: [
      card("2025-01-02", "KOALA KIOSK", 500), card("2025-01-03", "KOALA CORNER", 700), card("2025-01-04", "OTTER MART", 2500),
      payNowPerson("2025-01-05", "PERSON ONE", 4000), atm("2025-01-06", 5000), fromPerson("2025-01-07", "PERSON TWO", 900),
    ] }));
    const food = await app.api.category("Food & Drinks");
    const groceries = await app.api.category("Groceries");
    for (const [text, category] of [["KOALA KIOSK", food], ["KOALA CORNER", food], ["OTTER MART", groceries], ["PERSON ONE", food]] as const) {
      await app.api.file((await app.api.rows(text))[0]!.id, { categoryId: category, treatment: "normal" });
    }
  }, 120_000);
  afterAll(async () => app?.close());

  const main = () => app.page.getByRole("main");
  const rows = () => main().getByRole("list").getByRole("listitem");
  const status = () => main().getByRole("status").first();
  const open = () => app.goto("/transactions?month=2025-01");

  it("searches, filters, sorts and exports what is shown", async () => {
    const { page } = app;
    await open();
    await soft(see(status()).toContainText("6 transactions, S$127.00 spent and S$9.00 in"));
    await page.getByRole("textbox", { name: "Search merchant or person" }).fill("koala");
    await soft(see(rows()).toHaveCount(2));
    await soft(see(status()).toContainText("S$12.00 spent"));
    await page.getByRole("textbox", { name: "Search merchant or person" }).fill("");
    await soft(see(status()).toContainText("6 transactions"));
    await app.choose(page.getByRole("combobox", { name: /^Category/ }).first(), /Groceries/);
    await soft(see(rows()).toHaveCount(1));
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export CSV" }).click()]);
    // A quoted bank description runs over several lines, so split only between records.
    const csv = readFileSync((await download.path())!, "utf8").trim().split(/\r?\n(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    expect.soft(csv.length, "CSV has the header and the one filtered row").toBe(2);
    expect.soft(csv[1]).toMatch(/Otter Mart/i);
    await app.choose(page.getByRole("combobox", { name: /^Category/ }).first(), "All categories");
    await app.choose(page.getByRole("combobox", { name: /^Sort/ }), /Largest/);
    await soft(see(rows().first()).toContainText("50.00"));
    await page.getByRole("button", { name: "More filters" }).click();
    await app.choose(page.getByRole("combobox", { name: /^Direction/ }), "Money in");
    await soft(see(rows()).toHaveCount(1));
  }, 40_000);

  it("edits several at once and adds one by hand", async () => {
    const { page } = app;
    await open();
    await page.getByRole("button", { name: "Select", exact: true }).click();
    for (const name of [/Koala Kiosk/, /Koala Corner/]) await page.getByRole("checkbox", { name }).check();
    await app.choose(page.getByRole("combobox", { name: "Category for selected" }), /Shopping/);
    await page.waitForLoadState("networkidle");
    const shopping = await app.api.category("Shopping");
    await expect.poll(async () => (await app.api.rows("KOALA")).map((t) => t.categoryId)).toEqual([shopping, shopping]);

    await open();
    await page.getByRole("button", { name: "Add by hand" }).click();
    const form = app.dialog();
    await form.getByRole("textbox", { name: /Amount/ }).fill("12.34");
    await form.getByRole("combobox", { name: /Merchant|Who|To or from|Paid to/ }).first().fill("Made Up Stall");
    await page.keyboard.press("Tab");
    await app.choose(form.getByRole("combobox", { name: /^Category/ }), /Food & Drinks/);
    await form.getByRole("button", { name: /^(Add|Save)/ }).last().click();
    await soft(see(form).toHaveCount(0));
    await expect.poll(async () => (await app.api.transactions()).total).toBe(7);
  }, 40_000);

  it("renames and merges merchants, and always asks when told to", async () => {
    const { page } = app;
    await app.goto("/merchants");
    await page.getByRole("button", { name: /^Koala Corner/ }).click();
    const panel = page.getByRole("dialog", { name: "Koala Corner" });
    await app.choose(panel.getByRole("combobox", { name: "Merge with" }), /Koala Kiosk/);
    const confirm = app.dialog().getByRole("button", { name: /^Merge/ });
    if (await confirm.count()) await confirm.click();
    await page.waitForLoadState("networkidle");
    await app.goto("/merchants");
    await soft(see(page.getByRole("button", { name: /^Koala Corner/ })).toHaveCount(0));
    await page.getByRole("button", { name: /^Koala Kiosk/ }).click();
    const kiosk = page.getByRole("dialog", { name: "Koala Kiosk" });
    await kiosk.getByRole("textbox", { name: "Name" }).fill("Koala Group");
    await kiosk.getByRole("textbox", { name: "Name" }).press("Enter");
    await page.waitForLoadState("networkidle");
    await app.goto("/transactions?month=2025-01");
    await soft(see(page.getByRole("button", { name: /^Koala Group/ })).toHaveCount(2));

    await app.goto("/merchants");
    await page.getByRole("switch", { name: "Always ask me about Otter Mart" }).click();
    await page.waitForLoadState("networkidle");
    // The merge is remembered and the switch holds at the next upload.
    const next = await app.api.importPdf(ocbcPdf({ month: "2025-02", opening: 1_000_000, rows: [
      card("2025-02-02", "KOALA CORNER", 800), card("2025-02-03", "OTTER MART", 900),
    ] }));
    expect.soft(next.autoFiled.map((t) => t.merchantName)).toEqual(["Koala Group"]);
    expect.soft(next.unreviewed).toBe(1);
    // Leave nothing waiting for the later steps.
    await app.api.file((await app.api.rows("OTTER")).at(-1)!.id, { categoryId: await app.api.category("Groceries"), treatment: "normal" });
  }, 40_000);

  it("asks 'Just this one' or 'Always' when a category is changed, and never offers Always for a person", async () => {
    const { page } = app;
    const change = async (merchant: RegExp, category: RegExp) => {
      await open();
      await page.getByRole("button", { name: merchant }).first().click();
      await app.choose(app.dialog().or(page.getByRole("complementary")).getByRole("combobox", { name: /^Category:/ }), category);
    };
    await change(/^Otter Mart/, /Transport/);
    await soft(see(page.getByRole("button", { name: "Just this one" })).toBeVisible());
    await page.getByRole("button", { name: /^Always from now on/ }).click();
    await page.waitForLoadState("networkidle");
    const next = await app.api.importPdf(ocbcPdf({ month: "2025-05", opening: 1_000_000, rows: [card("2025-05-02", "OTTER MART", 910)] }));
    // "Always ask me" is on for this merchant, so it is still asked, with the new choice ready.
    expect.soft(next.autoFiled).toHaveLength(0);
    const transport = await app.api.category("Transport");
    expect.soft((await app.api.queue()).cards.find((c) => c.tx.date === "2025-05-02")?.suggestedCategoryId).toBe(transport);
    await change(/^Person One/, /Gifts/);
    await page.waitForLoadState("networkidle");
    await soft(see(page.getByRole("button", { name: /^Always/ })).toHaveCount(0));
  }, 40_000);

  it("adds, renames and merges categories, updating old transactions", async () => {
    const { page } = app;
    await app.goto("/categories");
    await page.getByRole("button", { name: "Add a category" }).click();
    await app.dialog().getByRole("textbox", { name: "Name" }).fill("Pets");
    await app.dialog().getByRole("button", { name: "Add category" }).click();
    await soft(see(page.getByRole("button", { name: /^Pets/ })).toBeVisible());
    await page.getByRole("button", { name: /^Groceries/ }).click();
    await app.dialog().getByRole("textbox", { name: "Name" }).fill("Supermarket");
    await app.dialog().getByRole("button", { name: /^Save/ }).click();
    await soft(see(page.getByRole("button", { name: /^Supermarket \d/ })).toBeVisible());
    await page.getByRole("button", { name: /^Supermarket/ }).click();
    await app.choose(app.dialog().getByRole("combobox", { name: "Merge with" }), /Pets/);
    const confirm = app.dialog().getByRole("button", { name: /^Merge/ });
    if (await confirm.count()) await confirm.click();
    await soft(see(page.getByRole("button", { name: /^Pets \d/ })).toBeVisible());
    await soft(see(page.getByRole("button", { name: /^Supermarket/ })).toHaveCount(0));
    await app.goto("/transactions?month=2025-02");
    await soft(see(page.getByRole("button", { name: /^Otter Mart Pets/ }).first()).toBeVisible());
  }, 40_000);

  const snapshot = async () => ({
    transactions: (await app.api.transactions({ sort: "date", order: "asc" })).rows,
    categories: await app.api.categories(), merchants: await app.api.merchants(),
    accounts: await app.api.accounts(), investments: await app.api.investments(),
  });

  it("restores a backup to exactly the same data", async () => {
    const { page } = app;
    await app.goto("/backup");
    const before = await snapshot();
    const list = page.getByRole("list", { name: "Backups" }).getByRole("listitem");
    const had = await list.count();
    await page.getByRole("button", { name: "Back up now" }).click();
    await soft(see(list).toHaveCount(had + 1));
    await app.api.importPdf(ocbcPdf({ month: "2025-03", opening: 500_000, rows: [card("2025-03-02", "FERRET FLORIST", 600)] }));
    expect((await app.api.transactions()).total).toBe(before.transactions.length + 1);
    await app.goto("/backup");
    // Newest first: the backup made by the import is on top, the hand-made one is next.
    await list.filter({ hasNotText: /Before an upload|Before a restore|Before an undo/ }).first().getByRole("button", { name: /^Restore/ }).click();
    await app.dialog().getByRole("button", { name: "Restore this backup" }).click();
    await expect.poll(async () => (await app.api.transactions()).total).toBe(before.transactions.length);
    expect(await snapshot()).toEqual(before);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export everything" }).click()]);
    expect.soft(readFileSync((await download.path())!).subarray(0, 15).toString()).toBe("SQLite format 3");
  }, 40_000);

  it("undoes a whole upload after listing the work that would be lost", async () => {
    const { page } = app;
    const before = (await app.api.transactions()).total;
    await app.api.importPdf(ocbcPdf({ month: "2025-04", opening: 500_000, rows: [card("2025-04-02", "LEMUR LAUNDRY", 600)] }));
    await app.api.file((await app.api.rows("LEMUR"))[0]!.id, { categoryId: await app.api.category("Shopping"), treatment: "normal", note: "made-up note" });
    await app.goto("/imports");
    await page.getByRole("button", { name: "Undo April 2025" }).click();
    const dialog = page.getByRole("dialog", { name: "Undo this upload?" });
    await soft(see(dialog).toContainText("Lemur Laundry"));
    await dialog.getByRole("button", { name: "Undo this upload" }).click();
    await expect.poll(async () => (await app.api.transactions()).total).toBe(before);
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 40_000);
});
