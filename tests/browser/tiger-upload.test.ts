/** A Tiger statement has nothing to answer, so saving it must not bring back cards from earlier uploads. */
import { mkdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, openApp, pdf, type App } from "../helpers/browser";
import { card, dbsCard, dbsPdf, interest, ocbcPdf } from "../helpers/statements";
import { tigerPdf } from "../helpers/tiger";

const rows = [
  card("2025-01-02", "ZEBRA NOODLES", 3000), card("2025-01-03", "QUOKKA BOOKS", 4550), card("2025-01-04", "OTTER MART", 120),
  interest("2025-01-20", 111_111),
];

describe.skipIf(!BROWSER)("uploading a Tiger statement while cards wait", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.api.importPdf(ocbcPdf({ month: "2025-01", opening: 1_000_000, rows }));
  }, 120_000);
  afterAll(async () => app?.close());

  it("shows the summary, not the waiting cards, and keeps those behind Finish", async () => {
    const { page } = app;
    await app.goto("/");
    await app.upload([pdf("tiger.pdf", tigerPdf({
      month: "2025-01", deposits: [{ date: "2025-01-06", sgd: 100_000 }],
      fx: [{ date: "2025-01-07", time: "05:00:00", sgd: 65_000, usd: 50_000 }], buys: [], rebates: [],
    }))]);
    expect(await app.toReview()).toBe(0);
    await app.save();
    await see(app.summary()).toContainText("Saved your Tiger statement");
    expect(await app.reviewing().count()).toBe(0);
    await app.closeDialog();
    await page.getByRole("button", { name: /^Finish 3 cards/ }).first().click();
    await see(app.reviewing()).toBeVisible();
    await app.reviewAll(async (c) => app.key(c.bank.includes("ZEBRA") ? "1" : c.bank.includes("QUOKKA") ? "4" : "2", "Enter"));
    await app.closeDialog();

    // A bank statement with a new shop still asks.
    await app.upload([pdf("dbs.pdf", dbsPdf({ month: "2025-01", opening: 500_000, rows: [dbsCard("2025-01-08", "BADGER BAKERY", 640)] }))]);
    await app.save();
    await see(app.reviewing()).toBeVisible();
    await app.reviewAll(async () => app.key("1", "Enter"));
    await app.closeDialog();
    expect(app.errors).toEqual([]);
  }, 60_000);

  it("writes each value beside its name in the money flow", async () => {
    const { page } = app;
    for (const width of [1440, 400]) {
      await page.setViewportSize({ width, height: 900 });
      await app.goto("/?month=2025-01");
      await page.getByRole("tab", { name: "Money flow" }).click();
      const chart = page.getByRole("group", { name: "Where the money came from and where it went" });
      for (const text of ["1,111.11", "36.40", "45.50", "1.20"]) await see(chart).toContainText(text);
      // No label runs into another or out of the drawing.
      const clash = await chart.evaluate((svg) => {
        const all = [...svg.querySelectorAll("text")].map((t) => t.getBoundingClientRect()), edge = svg.getBoundingClientRect();
        return all.some((a, i) => a.left < edge.left - 1 || a.right > edge.right + 1 || a.bottom > edge.bottom + 1
          || all.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top + 2 < b.bottom && b.top + 2 < a.bottom));
      });
      expect(clash, `labels overlap at ${width}`).toBe(false);
      const ribbons = () => chart.locator("path").evaluateAll((all) => all.map((p) => p.getAttribute("opacity")));
      expect(new Set(await ribbons()).size).toBe(1);
      await chart.getByRole("button", { name: /^Food & Drinks/ }).hover();
      await expect.poll(async () => new Set(await ribbons()).size, { message: "one ribbon comes forward" }).toBe(2);
      await page.waitForTimeout(700);
      const shots = process.env.TRACKSPEND_SHOTS;
      if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/flow-${width}.png` }); }
    }
  }, 40_000);

  it("lets the other marks step back under the pointer", async () => {
    const { page } = app;
    const opening = 1_000_000 + rows.reduce((n, r) => n + (r.in ?? 0) - (r.out ?? 0), 0);
    await app.api.importPdf(ocbcPdf({ month: "2025-02", opening, rows: [card("2025-02-02", "ZEBRA NOODLES", 2500)] }));
    await page.setViewportSize({ width: 1440, height: 900 });
    await app.goto("/?month=2025-02");
    const shots = process.env.TRACKSPEND_SHOTS;
    await page.getByRole("tab", { name: "In and out" }).click();
    const marks = page.getByRole("tabpanel").locator("[data-mark]");
    const faded = () => marks.evaluateAll((all) => all.filter((m) => getComputedStyle(m).opacity === "0.4").length);
    await see(marks.nth(1)).toBeVisible();
    await marks.first().hover();
    await expect.poll(faded).toBe(await marks.count() - 1);
    if (shots) await page.screenshot({ path: `${shots}/hover-bars.png` });
    await app.goto("/?month=2025-01");
    await page.getByRole("tab", { name: "Every day" }).click();
    const day = page.getByRole("tabpanel").getByRole("button", { name: /^Fri.* 3 Jan/ });
    await day.hover();
    await expect.poll(() => day.evaluate((d) => getComputedStyle(d).scale)).toBe("1.06");
    if (shots) await page.screenshot({ path: `${shots}/hover-day.png` });
    // Someone who asked for less movement gets none.
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await day.evaluate((d) => getComputedStyle(d).transitionProperty)).toBe("none");
    expect(app.errors).toEqual([]);
  }, 30_000);
});
