/** Upload and one-by-one cards with the keyboard only. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { atm, card, netsQr, ocbcPdf, payNowPerson, fromPerson, type Row } from "../helpers/statements";

const rows: Row[] = [
  card("2025-01-02", "Mixed Case SHOP - EAST S", 500),
  netsQr("2025-01-03", "IBIS COFFEE STALL", 180),
  payNowPerson("2025-01-04", "PERSON ONE", 2000),
  card("2025-01-05", "WOMBAT PET SUPPLIES", 4200),
  atm("2025-01-06", 5000),
  fromPerson("2025-01-07", "PERSON TWO", 900),
];
const printed = new Map(rows.map((r) => [[r.type, ...r.details].join("\n"), r]));

describe.skipIf(!BROWSER)("review with the keyboard", () => {
  let app: App;
  beforeAll(async () => { app = await openApp(); }, 120_000);
  afterAll(async () => app?.close());

  /** Press Tab until the wanted control has focus. */
  async function tabTo(name: RegExp) {
    for (let i = 0; i < 40; i++) {
      await app.page.keyboard.press("Tab");
      const text = await app.page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText ?? "");
      if (name.test(text.trim())) return;
    }
    throw new Error(`Tab never reached ${name}`);
  }

  it("uploads, files, skips, undoes, closes, resumes, adds a category and sums up", async () => {
    const { page } = app;
    await app.goto("/");
    await tabTo(/^Upload$/);
    await app.key("Enter");
    await see(page.getByRole("dialog", { name: "Upload statements" })).toBeVisible();
    await tabTo(/Drop your PDFs here/);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("Enter")]);
    await chooser.setFiles([pdf("january.pdf", ocbcPdf({ month: "2025-01", opening: 100_000, rows }))]);
    const save = page.getByRole("button", { name: /^Save (\d|statement)/ });
    await see(save).toBeVisible();
    await soft(see(save, "Save has focus, so Enter goes on").toBeFocused());
    await soft(see(app.dialog()).toContainText("5 cards to review"));
    await save.focus();
    await app.key("Enter");
    await see(app.reviewing()).toBeVisible();
    await soft(see(app.reviewing().getByRole("heading", { level: 2 })).toHaveText("1 of 5"));

    const seen: string[] = [];
    const look = async () => {
      const c = await app.card();
      seen.push(c.bank);
      expect.soft(printed.has(c.bank), `bank text on the card is exactly as printed: ${JSON.stringify(c.bank)}`).toBe(true);
      await soft(see(app.reviewing().getByRole("figure", { name: "Bank description" }).locator("pre")).toBeVisible());
      return c;
    };

    // Enter with nothing chosen says what is missing.
    const first = await look();
    await app.key("Enter");
    await soft(see(app.reviewing()).toContainText("Pick a category first"));

    await app.answer(() => app.key("2", "Enter"));
    const second = await look();

    // Skip goes to Miscellaneous; Undo brings the card back.
    await app.answer(() => app.key("k"));
    await app.answer(() => app.key("u"));
    expect((await app.card()).bank).toBe(second.bank);

    // Left arrow goes back to the card before; Enter saves it again.
    await app.answer(() => app.key("ArrowLeft"));
    expect.soft((await app.card()).bank, "Back shows the card before").toBe(first.bank);
    await app.answer(() => app.key("Enter"));
    expect.soft((await app.card()).bank).toBe(second.bank);
    await app.answer(() => app.key("3", "Enter"));
    const third = await look();

    // Escape closes, keeps the progress and offers to go on.
    await app.key("Escape");
    await see(app.reviewing()).toHaveCount(0);
    const finish = page.getByRole("button", { name: "Finish 3 cards" }).or(page.getByRole("link", { name: "Finish 3 cards" }));
    await soft(see(finish.first()).toBeVisible());
    await app.goto("/transactions");
    await tabTo(/^Finish \d+ cards?$/);
    await app.key("Enter");
    await see(app.reviewing()).toBeVisible();
    expect.soft((await app.card()).bank, "resumes on the same card").toBe(third.bank);
    await soft(see(app.reviewing().getByRole("heading", { level: 2 })).toContainText(/ of /));

    // A new category from the card: name, colour already picked, Enter.
    await app.key("a");
    await see(page.getByRole("textbox", { name: "Name of the new category" })).toBeFocused();
    await soft(see(app.reviewing().getByRole("group", { name: "Colour" }).locator('[aria-pressed="true"]')).toHaveCount(1));
    await page.keyboard.type("Pets");
    await app.key("Enter");
    await see(app.reviewing().getByRole("button", { name: /^Pets/ })).toHaveAttribute("aria-pressed", "true");
    await app.answer(() => app.key("Enter"));

    // Note and tag from the keyboard, then skip the last card.
    await look();
    await app.key("n");
    await page.keyboard.type("made-up note");
    await app.key("Escape");
    await app.answer(async () => {
      await app.page.locator("body").press("2");
      await app.key("Enter");
    });
    await look();
    await app.answer(() => app.key("k"));

    await see(app.summary()).toBeVisible();
    const text = await app.summary().innerText();
    expect.soft(text).toMatch(/You skipped 1/);
    expect.soft(text).toMatch(/Filed by the app/);
    expect.soft(text).toMatch(/of 6 transactions filed themselves/);
    await soft(see(app.summary().getByRole("list", { name: "Filed by the app" }).getByRole("listitem")).toHaveCount(1));
    expect.soft(new Set(seen).size, "five different cards were shown").toBe(5);

    await app.closeDialog();
    await soft(see(page.getByRole("button", { name: /^Finish \d+ cards?/ })).toHaveCount(0));
    const filed = (await app.api.transactions({ sort: "date", order: "asc" })).rows;
    const categories = await app.api.categories();
    expect(filed.map((t) => categories.find((c) => c.id === t.categoryId)?.name))
      .toEqual(["Groceries", "Transport", "Pets", "Groceries", "Cash", expect.any(String)]);
    expect.soft(filed[5]!.reason).toBe("You skipped this, so it went to Miscellaneous");
    expect.soft(filed.some((t) => t.note === "made-up note"), "the note was saved").toBe(true);

    // The transaction details show the same bank text.
    await app.goto("/transactions");
    await page.getByRole("button", { name: /^Mixed Case Shop/i }).click();
    expect.soft(await page.getByRole("figure", { name: "Bank description" }).locator("pre").innerText())
      .toBe([rows[0]!.type, ...rows[0]!.details].join("\n"));
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 100_000);
});
