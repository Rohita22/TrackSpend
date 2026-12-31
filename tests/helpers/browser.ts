/** Drives the built app in the installed Chrome. Run with TRACKSPEND_BROWSER_TESTS=1 (after `next build`). */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { chromium, expect as see, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { client } from "./api";
import { startServer, type Server } from "./server";

export { see };
/** A locator assertion that records a failure and lets the test go on. */
export const soft = (assertion: Promise<unknown>) => expect.soft(assertion).resolves.toBeUndefined();

export const BROWSER = process.env.TRACKSPEND_BROWSER_TESTS === "1";
if (!BROWSER) console.log("Browser tests skipped: build the app, then run with TRACKSPEND_BROWSER_TESTS=1");

/** At most three browsers at once, however many files Vitest runs side by side. */
async function browserSlot(): Promise<() => void> {
  for (;;) {
    for (let n = 0; n < 3; n++) {
      const dir = join(tmpdir(), `trackspend-browser-slot-${n}`);
      try {
        mkdirSync(dir);
        writeFileSync(join(dir, "pid"), String(process.pid));
        return () => rmSync(dir, { recursive: true, force: true });
      } catch {
        try {
          process.kill(Number(readFileSync(join(dir, "pid"), "utf8")), 0);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ESRCH") rmSync(dir, { recursive: true, force: true });
        }
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

export interface Upload { name: string; mimeType: string; buffer: Buffer }
export const pdf = (name: string, bytes: Uint8Array): Upload => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });

/** "S$1,234.56", "−5.00", "+13.00" -> cents, without sign. */
export function cents(text: string): number {
  const m = /(\d[\d,]*)\.(\d{2})/.exec(text);
  if (!m) throw new Error(`No amount in "${text}"`);
  return Number(m[1]!.replaceAll(",", "")) * 100 + Number(m[2]);
}

export interface Card { title: string; merchant: string; bank: string }

export async function openApp(options: { width?: number; height?: number; scheme?: "light" | "dark" } = {}) {
  const release = await browserSlot();
  const server: Server = await startServer();
  const browser: Browser = await chromium.launch({ channel: "chrome" });
  const context: BrowserContext = await browser.newContext({
    viewport: { width: options.width ?? 1440, height: options.height ?? 900 },
    colorScheme: options.scheme ?? "light",
    acceptDownloads: true,
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(8000);
  /** Requests to anywhere but this server, and console errors. */
  const external: string[] = [];
  const errors: string[] = [];
  context.on("request", (r) => {
    const u = new URL(r.url());
    if (["http:", "https:", "ws:", "wss:"].includes(u.protocol) && u.hostname !== "127.0.0.1") external.push(u.origin);
  });
  const page: Page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => errors.push(`${new URL(page.url()).pathname}: ${e.message.slice(0, 200)}`));

  const api = client(() => server);
  const dialog = () => page.getByRole("dialog").last();

  const app = {
    server, page, context, api, external, errors, dialog,
    async close() {
      await browser.close();
      await server.stop();
      release();
    },
    async goto(path = "/") {
      await page.goto(server.url + path);
      await page.waitForLoadState("networkidle");
    },
    /** Open the upload dialog and choose files the way a person does. */
    async upload(files: Upload[] | string[]) {
      await page.getByRole("button", { name: "Upload", exact: true }).first().click();
      const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        page.getByRole("button", { name: /Drop your PDFs here/ }).click(),
      ]);
      await chooser.setFiles(files as string[]);
      await see(dialog().getByRole("heading", { level: 2 })).not.toHaveText(/^(Upload statements|Reading)/, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
    },
    /** The "N cards to review" line of the upload dialog. It is counted after the files are read, so wait for it. */
    async toReview() {
      const line = dialog().getByText(/^\d+ cards? to review$/);
      await see(line).toBeVisible();
      return Number.parseInt(await line.innerText(), 10);
    },
    async save() {
      await dialog().getByRole("button", { name: /^Save (\d|statement)/ }).click();
      await see(page.getByRole("dialog", { name: /^\d+ of \d+$|^All done/ })).toBeVisible({ timeout: 15_000 });
    },
    reviewing: () => page.getByRole("dialog", { name: /^\d+ of \d+$/ }),
    summary: () => page.getByRole("dialog", { name: /^All done/ }),
    async card(timeout = 8000): Promise<Card> {
      const d = app.reviewing();
      return {
        title: (await d.getByRole("heading", { level: 2 }).innerText({ timeout })).trim(),
        merchant: (await d.getByRole("heading", { level: 3 }).innerText({ timeout })).trim(),
        bank: await d.getByRole("figure", { name: "Bank description" }).locator("pre").innerText({ timeout }),
      };
    },
    /** Run one action on the open card and wait until another card or the summary has settled. */
    async answer(action: () => Promise<unknown>) {
      const signature = async () =>
        (await app.summary().count()) ? "done" : JSON.stringify(await app.card(250).catch(() => null));
      const before = await signature();
      // The summary arrived while we were looking: there is nothing left to answer.
      if (before === "done") return false;
      await action();
      const until = Date.now() + 8000;
      for (let last = ""; ; ) {
        const now = await signature();
        if (now !== "null" && now !== before && now === last) return true;
        last = now;
        if (Date.now() > until) {
          throw new Error(`The card did not move on:\n${(await dialog().innerText().catch(() => "no dialog")).slice(0, 900)}`);
        }
        await page.waitForTimeout(120);
      }
    },
    /** Answer every card; returns how many were answered. */
    async reviewAll(act: (card: Card) => Promise<void>) {
      let answered = 0;
      while (!(await app.summary().count()) && (await app.reviewing().count())) {
        const card = await app.card();
        if (await app.answer(() => act(card))) answered++;
        if (answered > 60) throw new Error("Review does not end");
      }
      await page.waitForLoadState("networkidle");
      return answered;
    },
    async key(...keys: string[]) {
      for (const k of keys) await page.keyboard.press(k);
    },
    async closeDialog() {
      await dialog().getByRole("button", { name: "Close" }).first().click();
      await page.waitForLoadState("networkidle");
    },
    /** Pick from the design system's dropdown. */
    async choose(box: Locator, option: string | RegExp) {
      await box.click();
      await page.getByRole("option", { name: option, exact: typeof option === "string" }).first().click();
    },
    /** A headline figure on the dashboard, in cents. */
    async headline(label: "Spent" | "Money in" | "Invested") {
      const button = page.getByRole("main").getByRole("button", { name: new RegExp(`^${label} S\\$`) });
      return cents(await button.locator("strong").innerText());
    },
    /** Click a number and check the list it opens: its total and its rows both add up to it. */
    async drill(target: Locator, expected: number, what: string) {
      await target.click();
      const panel = page.getByRole("complementary").or(page.getByRole("dialog")).last();
      await see(panel.getByText(/\d+ transactions?, /).first(), what).toBeVisible();
      await page.waitForLoadState("networkidle");
      const head = (await panel.getByText(/\d+ transactions?, /).first().innerText()).trim();
      const rows = await panel.getByRole("listitem").getByRole("button").allInnerTexts();
      // A row that counts for less than its full amount reads "17.00 of 30.00".
      const amounts = rows.map((r) => cents(r.trim().replace(/\s+of\s+[\d,.]+$/, "").split(/\s+/).at(-1)!));
      expect.soft(cents(head.split(", ").slice(1).join(", ")), `${what}: total of the list "${head}"`).toBe(expected);
      expect.soft(Number.parseInt(head, 10), `${what}: rows shown`).toBe(rows.length);
      expect.soft(amounts.reduce((a, b) => a + b, 0), `${what}: amounts of the rows add up (${rows.length} rows)`).toBe(expected);
      await panel.getByRole("button", { name: "Close" }).first().click();
    },
  };
  return app;
}
export type App = Awaited<ReturnType<typeof openApp>>;
