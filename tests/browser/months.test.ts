/** Going back month by month leaves the charts with fewer bars each time. No chart may break on the way. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, openApp, type App } from "../helpers/browser";
import { card, interest, ocbcPdf } from "../helpers/statements";

const months = ["2025-01", "2025-02", "2025-03", "2025-04", "2025-05"];
const names = ["January", "February", "March", "April", "May"];

describe.skipIf(!BROWSER)("moving between months", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    let opening = 1_000_000;
    for (const [i, month] of months.entries()) {
      const rows = [card(`${month}-03`, "ZEBRA NOODLES", 3000 + i), interest(`${month}-20`, 500)];
      await app.api.importPdf(ocbcPdf({ month, opening, rows }));
      opening += 500 - 3000 - i;
    }
  }, 120_000);
  afterAll(async () => app?.close());

  it.each(["Months", "In and out", "Money flow", "Every day", "Merchants", "Accounts and payment", "Auto-filing"])(
    "goes to the first month and back again with %s open", async (tab) => {
      const { page } = app;
      await app.goto("/?month=2025-05");
      await page.getByRole("tab", { name: tab, exact: true }).click();
      const title = (i: number) => see(page.getByRole("main").getByRole("combobox", { name: new RegExp(`${names[i]} 2025`) })).toBeVisible();
      const steps = [3, 2, 1, 0, 1, 2, 3, 4];
      let at = 4;
      for (const to of steps) {
        await page.getByRole("button", { name: to < at ? /previous|earlier|before/i : /next|later/i }).first().click();
        await title(to);
        at = to;
      }
      // Straight from the newest to the oldest through the address, as a link would.
      await app.goto("/?month=2025-01");
      await title(0);
      expect(app.errors).toEqual([]);
    }, 30_000);
});
