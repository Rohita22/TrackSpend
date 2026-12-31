/** On a payback card, what was spent after the payback's date must be as easy to reach as what came before. */
import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, openApp, type App } from "../helpers/browser";
import { card, fromPerson, ocbcPdf } from "../helpers/statements";

const day = (d: number) => `2025-01-${String(d).padStart(2, "0")}`;
// More than 30 expenses come before the payback.
const rows = [
  ...Array.from({ length: 40 }, (_, i) => card(day(1 + Math.floor(i / 4)), "OTTER MART", 100 + i)),
  fromPerson(day(15), "PAYER ALPHA", 1198), card(day(17), "ZEBRA NOODLES", 2400), card(day(20), "QUOKKA BOOKS", 900),
];

describe.skipIf(!BROWSER)("payback list by date", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.api.importPdf(ocbcPdf({ month: "2025-01", opening: 1_000_000, rows }));
  }, 120_000);
  afterAll(async () => app?.close());

  it("shows later and earlier expenses together and links a later one", async () => {
    const { page } = app;
    await app.goto("/");
    await page.getByRole("button", { name: /^Finish \d+ cards/ }).first().click();
    await see(app.reviewing()).toBeVisible();
    for (let i = 0; i < 5 && !(await app.card()).bank.includes("PAYER ALPHA"); i++) await app.answer(() => app.key("2", "Enter"));
    await app.key("b");
    const d = app.reviewing();
    // Without another click, both what came after the payback and what came before is in sight.
    const inView = { ratio: 0.9 };
    await see(d.getByText("Paid to you on 15 Jan")).toBeInViewport(inView);
    await see(d.getByRole("button", { name: /Zebra Noodles/ })).toBeInViewport(inView);
    await see(d.getByRole("button", { name: /Quokka Books/ })).toBeInViewport(inView);
    await see(d.getByRole("button", { name: /Otter Mart/ }).first()).toBeInViewport(inView);
    await see(d.getByRole("button", { name: /Otter Mart/ })).toHaveCount(30);
    // "Show earlier" adds the rest and the list stays put; nothing later is left, so there is no button for it.
    await see(d.getByRole("button", { name: "Show later" })).toHaveCount(0);
    const shots = process.env.TRACKSPEND_SHOTS;
    if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/payback-after.png` }); }
    await d.getByRole("button", { name: "Show earlier" }).click();
    await see(d.getByRole("button", { name: /Otter Mart/ })).toHaveCount(40);
    await see(d.getByRole("button", { name: "Show earlier" })).toHaveCount(0);
    // Clearing a search opens the list at the payback again.
    const search = d.getByRole("textbox", { name: "Search recent expenses" });
    await search.fill("quokka");
    await see(d.getByRole("button", { name: /Otter Mart/ })).toHaveCount(0);
    await search.fill("");
    await see(d.getByRole("button", { name: /Otter Mart/ })).toHaveCount(40);
    await see(d.getByText("Paid to you on 15 Jan")).toBeInViewport(inView);
    await see(d.getByRole("button", { name: /Zebra Noodles/ })).toBeInViewport(inView);
    await d.getByRole("button", { name: /Zebra Noodles/ }).click();
    await see(d).toContainText("Fully linked");
    // Enter still saves the card after a click in the list.
    await app.answer(() => app.key("Enter"));
    const response = await page.request.get(`${app.server.url}/api/transactions?q=zebra`);
    const { rows: found } = await response.json() as { rows: { paybacks: { amountCents: number }[] }[] };
    expect(found[0]!.paybacks.map((l) => l.amountCents)).toEqual([1198]);
    expect(app.errors).toEqual([]);
  }, 60_000);

  it("adds later expenses on top without moving the list", async () => {
    const { page } = app;
    // February has 45 expenses, more than fit at first, and most are over 10 days away.
    const opening = 1_000_000 + rows.reduce((n, r) => n + (r.in ?? 0) - (r.out ?? 0), 0);
    await app.api.importPdf(ocbcPdf({
      month: "2025-02", opening, rows: Array.from({ length: 45 }, (_, i) => card(`2025-02-${String(1 + Math.floor(i / 2)).padStart(2, "0")}`, "IGUANA CABS", 200 + i)),
    }));
    await app.goto("/transactions?month=2025-01");
    await page.getByRole("main").getByRole("button", { name: /Payer Alpha/ }).first().click();
    const panel = page.getByRole("dialog").last();
    await panel.getByRole("button", { name: /^Unlink/ }).click();
    const cabs = panel.getByRole("button", { name: /Iguana Cabs/ });
    await see(cabs).toHaveCount(28);
    await see(panel.getByText("Paid to you on 15 Jan")).toBeInViewport();
    const more = panel.getByRole("button", { name: "Show later" });
    await more.scrollIntoViewIfNeeded();
    const top = cabs.first();
    const text = await top.innerText(), y = (await top.boundingBox())!.y;
    await more.click();
    await see(cabs).toHaveCount(45);
    await see(more).toHaveCount(0);
    const same = panel.getByRole("button", { name: /Iguana Cabs/ }).filter({ hasText: text.split("\n").at(-1)! });
    expect(Math.abs((await same.boundingBox())!.y - y), "the row the user looked at stays").toBeLessThan(50);
    const shots = process.env.TRACKSPEND_SHOTS;
    if (shots) await page.screenshot({ path: `${shots}/payback-panel.png` });
    expect(app.errors).toEqual([]);
  }, 40_000);
});
