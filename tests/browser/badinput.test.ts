/** Bad input: the app says what is wrong on that file's line and saves nothing it should not. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER, see, soft, openApp, pdf, type App } from "../helpers/browser";
import { writePdf } from "../helpers/pdf";
import { tigerPdf, type TigerSpec } from "../helpers/tiger";
import { card, ocbcPdf } from "../helpers/statements";

const page = { width: 594, height: 792, size: 9 };

describe.skipIf(!BROWSER)("bad input", () => {
  let app: App;
  beforeAll(async () => { app = await openApp(); await app.goto("/"); }, 120_000);
  afterAll(async () => app?.close());

  const count = async () => (await app.api.transactions()).total;
  const line = (text: string | RegExp) => app.dialog().getByRole("listitem").filter({ hasText: text });
  const good = ocbcPdf({ month: "2025-01", opening: 100_000, rows: [card("2025-01-02", "KOALA KIOSK", 500), card("2025-01-09", "KOALA KIOSK", 500)] });

  it("rejects a file that is not a PDF, a damaged one and a picture, and still saves the good one", async () => {
    await app.upload([
      pdf("notes.pdf", new TextEncoder().encode("just some text")),
      pdf("damaged.pdf", new TextEncoder().encode("%PDF-1.4\n1 0 obj << /Type /Cata")),
      pdf("picture.pdf", writePdf([[]], page)),
      pdf("letter.pdf", writePdf([[{ x: 50, y: 700, text: "A made-up letter that is not any kind of bank statement at all" }]], page)),
      pdf("good.pdf", good),
    ]);
    await soft(see(line("notes.pdf")).toContainText(/not a PDF/i));
    await soft(see(line("damaged.pdf")).toContainText(/damaged|could not|cannot|not a PDF/i));
    await soft(see(line("picture.pdf")).toContainText(/eStatement/));
    await soft(see(line("letter.pdf")).toContainText(/OCBC|DBS|Tiger|not .*statement/i));
    await app.save();
    expect(await count()).toBe(2);
    await app.closeDialog();
  }, 40_000);

  it("adds nothing for the same file twice and says it was seen", async () => {
    await app.goto("/");
    await app.upload([pdf("again.pdf", good)]);
    await soft(see(line("again.pdf")).toContainText(/already/i));
    await soft(see(app.dialog().getByRole("button", { name: /^Save \d/ })).toHaveCount(0));
    expect(await count()).toBe(2);
    await app.closeDialog();
  }, 30_000);

  it("adds only the new rows of an overlapping statement and keeps real repeats", async () => {
    await app.goto("/");
    await app.upload([pdf("overlap.pdf", ocbcPdf({ month: "2025-01", opening: 100_000, rows: [
      card("2025-01-02", "KOALA KIOSK", 500), card("2025-01-09", "KOALA KIOSK", 500),
      card("2025-01-20", "KOALA KIOSK", 700), card("2025-01-20", "KOALA KIOSK", 700),
    ] }))]);
    await app.save();
    expect(await count()).toBe(4);
    await app.closeDialog();
  }, 30_000);

  it("blocks a statement that does not add up, names the row, and accepts the corrected amount", async () => {
    await app.goto("/");
    const rows = [1, 2, 3, 4].map((d) => card(`2025-02-0${d}`, "OTTER SUPPLIES", 1000 + d));
    await app.upload([pdf("wrong.pdf", ocbcPdf({ month: "2025-02", opening: 100_000, rows, alter: { row: 3, by: 100 } }))]);
    await soft(see(app.dialog()).toContainText("Row 3"));
    const save = app.dialog().getByRole("button", { name: /^Save (\d|statement)/ });
    expect.soft(await save.isDisabled() || (await save.getAttribute("aria-disabled")) === "true", "saving is blocked").toBe(true);
    await app.dialog().getByRole("textbox", { name: "Amount out in row 3" }).fill("10.03");
    await app.key("Tab");
    await soft(see(app.dialog()).toContainText(/add up now/i));
    await app.save();
    expect(await count()).toBe(8);
    await app.closeDialog();
  }, 40_000);

  it("saves a statement that does not add up only after a reason is given", async () => {
    await app.goto("/");
    await app.upload([pdf("override.pdf", ocbcPdf({ month: "2025-03", opening: 100_000, rows: [card("2025-03-02", "BADGER BOOKS", 900)], alter: { row: 1, by: 1 } }))]);
    await app.dialog().getByRole("button", { name: "Save anyway" }).click();
    await app.dialog().getByRole("textbox", { name: "Why save it anyway?" }).fill("made-up reason");
    await app.dialog().getByRole("button", { name: /^Save/ }).last().click();
    await expect.poll(count).toBe(9);
    expect((await app.api.call<{ overridden: boolean }[]>("GET", "/api/imports")).filter((i) => i.overridden)).toHaveLength(1);
  }, 30_000);

  it("adds only the new rows of an overlapping Tiger statement, and says so", async () => {
    const spec: TigerSpec = {
      month: "2025-04", deposits: [{ date: "2025-04-02", sgd: 100_000 }],
      fx: [{ date: "2025-04-03", time: "05:00:00", sgd: 65_000, usd: 50_000 }],
      buys: [{ date: "2025-04-04", time: "10:00:00", ticker: "ZZTA", name: "Made Up Alpha", shares: 1, price: 10_000, commission: 99, platform: 100, gst: 18 }],
      rebates: [],
    };
    await app.goto("/");
    await app.upload([pdf("tiger1.pdf", tigerPdf(spec))]);
    await app.save();
    await app.closeDialog();
    await app.goto("/");
    await app.upload([pdf("tiger2.pdf", tigerPdf({ ...spec, deposits: [...spec.deposits, { date: "2025-04-20", sgd: 5000 }] }))]);
    await app.save();
    // Cards left over from the earlier uploads may pop up first.
    await app.reviewAll(() => app.key("k"));
    const text = await app.summary().innerText();
    expect.soft(text, "only the new deposit was added").toMatch(/1 deposit\b/);
    expect.soft(text).not.toMatch(/\d+ trades?\b|currency conversion/);
    const data = await app.api.investments();
    expect([data.deposits.length, data.trades.length, data.fx.length]).toEqual([2, 1, 1]);
    expect(app.external).toEqual([]);
    // A refused save is an expected answer; any other console error is not.
    expect.soft(app.errors.filter((m) => !/status of (400|409)/.test(m))).toEqual([]);
  }, 45_000);
});
