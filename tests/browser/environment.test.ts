/** Every screen at three widths in both themes: local only, no console errors, no native pickers, no sideways scroll. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { tigerPdf } from "../helpers/tiger";
import { atm, card, dbsCard, dbsPdf, fromPerson, ocbcPdf, payNowPerson } from "../helpers/statements";

/** Set to a folder to keep screenshots of the made-up data for a look by eye. */
const SHOTS = process.env.TRACKSPEND_SHOTS;
const PAGES = ["/", "/?year=2025", "/transactions", "/investments", "/merchants", "/categories", "/imports", "/backup"];

describe.skipIf(!BROWSER)("screens", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  }, 120_000);
  afterAll(async () => app?.close());

  async function check(where: string, shot: string) {
    const found = await app.page.evaluate(() => ({
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      natives: document.querySelectorAll("select, datalist, input[type=date], input[type=month], input[type=time]").length,
      banned: /record of what you did|no live prices|market values/i.test(document.body.innerText),
      figtree: getComputedStyle(document.body).fontFamily,
    }));
    expect.soft(found.sideways, `${where}: the page scrolls sideways (px)`).toBeLessThanOrEqual(0);
    expect.soft(found.natives, `${where}: native pickers`).toBe(0);
    expect.soft(found.banned, `${where}: text about what the app does not do`).toBe(false);
    expect.soft(found.figtree, `${where}: font`).toMatch(/figtree/i);
    if (SHOTS) await app.page.screenshot({ path: join(SHOTS, `${shot}.png`), fullPage: true });
  }

  const background = () => app.page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  it("works on an empty app", async () => {
    for (const width of [1440, 400]) {
      await app.page.setViewportSize({ width, height: 900 });
      for (const path of PAGES) {
        await app.goto(path);
        await check(`empty ${path} at ${width}`, `empty-${width}-${path.replace(/\W+/g, "_")}`);
        expect.soft((await app.page.getByRole("main").innerText()).trim(), `${path}: says something`).not.toBe("");
      }
    }
  }, 50_000);

  it("works with data at 1440, 1024 and 400px, light and dark", async () => {
    for (const month of ["2025-01", "2025-02"]) {
      await app.api.importPdf(ocbcPdf({ month, opening: 1_000_000, rows: [
        card(`${month}-02`, "A VERY LONG MADE UP MERCHANT NAME HOLDINGS", 123_456), payNowPerson(`${month}-03`, "PERSON ONE", 700),
        atm(`${month}-04`, 5000), fromPerson(`${month}-05`, "PERSON TWO", 250_000),
      ] }));
      await app.api.importPdf(dbsPdf({ month, opening: 1_000_000, rows: [dbsCard(`${month}-09`, "QUOKKA BOOKS", 900)] }));
      await app.api.importPdf(tigerPdf({
        month, deposits: [{ date: `${month}-06`, sgd: 100_000 }], fx: [{ date: `${month}-07`, time: "05:00:00", sgd: 65_000, usd: 50_000 }],
        buys: [{ date: `${month}-08`, time: "10:00:00", ticker: "ZZTA", name: "Made Up Alpha", shares: 2, price: 10_000, commission: 99, platform: 100, gst: 18 }],
        rebates: [{ date: `${month}-08`, type: "Order Rebate", usd: 600 }],
      }));
    }
    const colours = new Set<string>();
    for (const scheme of ["light", "dark"] as const) {
      await app.page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      for (const width of [1440, 1024, 400]) {
        await app.page.setViewportSize({ width, height: 900 });
        for (const path of PAGES) {
          await app.goto(path);
          await check(`${scheme} ${path} at ${width}`, `${scheme}-${width}-${path.replace(/\W+/g, "_")}`);
        }
        colours.add(`${scheme}:${await background()}`);
        // The review pop-up fits the window.
        await app.goto("/");
        await app.page.getByRole("button", { name: /^Finish \d+ cards?/ }).or(app.page.getByRole("link", { name: /^Finish \d+ cards?/ })).first().click();
        const box = (await app.reviewing().boundingBox())!;
        expect.soft(box.x >= 0 && box.x + box.width <= width + 1, `${scheme} ${width}: review fits`).toBe(true);
        await soft(see(app.reviewing().getByRole("button", { name: /^Save and / })).toBeVisible());
        await check(`${scheme} review at ${width}`, `${scheme}-${width}-review`);
        await app.closeDialog();
      }
    }
    expect.soft(new Set([...colours].map((c) => c.split(":")[1])).size, "light and dark differ").toBeGreaterThan(1);
    expect(app.external).toEqual([]);
    expect(app.errors).toEqual([]);
  }, 100_000);
});
