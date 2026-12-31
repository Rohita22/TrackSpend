/** A long dropdown must scroll with the wheel, also while the pointer moves over its rows. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, openApp, type App } from "../helpers/browser";
import { card, fromPerson, ocbcPdf } from "../helpers/statements";

describe.skipIf(!BROWSER)("dropdown", () => {
  let app: App;
  beforeAll(async () => {
    app = await openApp();
    await app.api.importPdf(ocbcPdf({ month: "2025-01", opening: 1_000_000, rows: [
      card("2025-01-02", "ZEBRA NOODLES", 3000), ...Array.from({ length: 24 }, (_, i) => card(`2025-01-${String(3 + (i % 9)).padStart(2, "0")}`, "OTTER MART", 100 + i)),
      fromPerson("2025-01-15", "PAYER ALPHA", 1198),
    ] }));
    // Only the payback waits, so its card comes first.
    const { rows } = await (await app.page.request.get(`${app.server.url}/api/transactions?limit=100`)).json() as { rows: { id: number; direction: string }[] };
    const { id: category } = (await (await app.page.request.get(`${app.server.url}/api/categories`)).json() as { id: number; name: string }[]).find((c) => c.name === "Groceries")!;
    const filed = await app.page.request.post(`${app.server.url}/api/transactions/bulk`, {
      headers: { Origin: app.server.url }, data: { ids: rows.filter((r) => r.direction === "out").map((r) => r.id), categoryId: category },
    });
    expect(filed.ok()).toBe(true);
  }, 120_000);
  afterAll(async () => app?.close());

  it.each([1440, 1100])("scrolls to its last category in the details of a transaction, %i wide", async (width) => {
    const { page } = app;
    await page.setViewportSize({ width, height: 700 });
    await app.goto("/transactions");
    await page.getByRole("main").getByRole("button", { name: /Zebra Noodles/ }).first().click();
    await page.getByRole("dialog").getByRole("combobox", { name: /^Category/ }).first().click();
    const list = page.getByRole("listbox");
    await see(list).toBeVisible();
    const box = (await list.boundingBox())!;
    const top = () => list.evaluate((l) => l.scrollTop);
    const end = await list.evaluate((l) => l.scrollHeight - l.clientHeight);
    expect(end).toBeGreaterThan(50);
    // Small steps with the pointer near the top edge, as a finger on a trackpad gives them.
    await list.evaluate((l) => { l.scrollTop = 0; });
    await page.mouse.move(box.x + 60, box.y + 8);
    for (let i = 0; i < 80 && await top() < end - 1; i++) { await page.mouse.wheel(0, 14); await page.waitForTimeout(16); }
    await expect.poll(top).toBeGreaterThanOrEqual(end - 1);
    // Moving over other rows leaves the list where it is.
    for (const y of [40, 90, 150, 210]) await page.mouse.move(box.x + 60, box.y + y);
    await page.waitForTimeout(150);
    expect(await top()).toBeGreaterThanOrEqual(end - 1);
    await list.getByRole("option").last().click();
    await see(list).toHaveCount(0);

    // Opened again, it shows what is chosen.
    await page.getByRole("dialog").getByRole("combobox", { name: /^Category/ }).first().click();
    await see(list.getByRole("option", { selected: true })).toBeInViewport({ ratio: 0.9 });
    expect(app.errors).toEqual([]);
  }, 30_000);

  it("scrolls every page, panel and list with the wheel", async () => {
    const { page } = app;
    const stuck: string[] = [];
    /** Turns the wheel over the middle of each area that has more than fits, and expects it to move. */
    const turn = async (where: string) => {
      const areas = await page.evaluate(() => {
        const front = [...document.querySelectorAll("dialog:modal")].at(-1);
        const inside = [...(front ?? document.body).querySelectorAll<HTMLElement>("*"), ...(front ? [front as HTMLElement] : [])]
          .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 0);
        document.querySelectorAll("[data-wheel]").forEach((e) => e.removeAttribute("data-wheel"));
        inside.forEach((e, i) => { e.dataset.wheel = String(i); e.scrollTop = 0; });
        const root = document.scrollingElement!;
        root.scrollTop = 0;
        return { inside: inside.length, page: !front && root.scrollHeight > innerHeight + 4 };
      });
      for (let i = 0; i < areas.inside; i++) {
        const area = page.locator(`[data-wheel="${i}"]`);
        const box = (await area.boundingBox())!;
        // Near the left edge, where no smaller list inside takes the wheel.
        await page.mouse.move(box.x + 12, Math.min(box.y + box.height / 2, 690));
        await page.mouse.wheel(0, 60);
        await page.waitForTimeout(120);
        if (await area.evaluate((e) => e.scrollTop) === 0) stuck.push(`${where}: ${await area.evaluate((e) => e.outerHTML.slice(0, 120))}`);
      }
      if (areas.page) {
        await page.mouse.move(700, 350);
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(120);
        if (await page.evaluate(() => document.scrollingElement!.scrollTop) === 0) stuck.push(`${where}: the page`);
      }
      return areas.inside + (areas.page ? 1 : 0);
    };
    let tried = 0;
    for (const [width, height] of [[1440, 500], [1024, 500], [400, 700]] as const) {
      await page.setViewportSize({ width, height });
      for (const path of ["/", "/?year=2025", "/transactions", "/investments", "/merchants", "/categories", "/imports", "/backup"]) {
        await app.goto(path);
        tried += await turn(`${path} at ${width}`);
        for (const tab of path === "/" ? ["Money flow", "Every day"] : []) {
          await page.getByRole("tab", { name: tab }).click();
          tried += await turn(`${tab} at ${width}`);
        }
      }
      await app.goto("/transactions");
      await page.getByRole("main").getByRole("button", { name: /Otter Mart/ }).first().click();
      await page.waitForTimeout(250);
      tried += await turn(`details at ${width}`);
      await app.goto("/");
      await page.getByRole("button", { name: /^Finish \d+ cards?/ }).first().click();
      await see(app.reviewing()).toBeVisible();
      await app.key("b");
      await see(app.reviewing()).toContainText("Which expense does this repay?");
      await see(app.reviewing().getByRole("button", { name: /Otter Mart/ }).first()).toBeVisible();
      tried += await turn(`review at ${width}`);
    }
    expect(stuck).toEqual([]);
    expect(tried).toBeGreaterThan(20);
    expect(app.errors).toEqual([]);
  }, 100_000);
});
