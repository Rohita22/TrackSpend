/** The client against the real route handlers and a temporary database, with made-up rows. */
import { describe, expect, it, vi } from "vitest";
import * as categoriesRoute from "@/app/api/categories/route";
import * as review from "@/app/api/review/route";
import * as refileRoute from "@/app/api/review/[txId]/refile/route";
import * as fileRoute from "@/app/api/review/[txId]/file/route";
import * as skipRoute from "@/app/api/review/[txId]/skip/route";
import * as undoRoute from "@/app/api/review/undo/route";
import * as txOne from "@/app/api/transactions/[id]/route";
import * as txRoute from "@/app/api/transactions/route";
import * as dashboardRoute from "@/app/api/dashboard/route";
import { getDb } from "@/db";
import { useTempDirs } from "@/db/testing";
import { arrive, ocbc, shop } from "@/server/testing";
import { createApi } from "./api";
import { createReviewController } from "./reviewController";
import { currentCard, phase, progress } from "./reviewSession";
import { drill } from "./urlState";

useTempDirs();

type Handler = (req: Request, ctx: never) => Promise<Response>;
const HOST = "127.0.0.1:3000";

const routes: [RegExp, Record<string, unknown>][] = [
  [/^\/api\/categories$/, categoriesRoute],
  [/^\/api\/review$/, review],
  [/^\/api\/review\/undo$/, undoRoute],
  [/^\/api\/review\/(?<txId>\d+)\/file$/, fileRoute],
  [/^\/api\/review\/(?<txId>\d+)\/skip$/, skipRoute],
  [/^\/api\/review\/(?<txId>\d+)\/refile$/, refileRoute],
  [/^\/api\/transactions$/, txRoute],
  [/^\/api\/transactions\/(?<id>\d+)$/, txOne],
  [/^\/api\/dashboard$/, dashboardRoute],
];

const local = (async (input: string, init: RequestInit = {}) => {
  const url = new URL(input, `http://${HOST}`);
  const [pattern, module] = routes.find(([p]) => p.test(url.pathname))!;
  const headers = { ...(init.headers as Record<string, string>), host: HOST, origin: `http://${HOST}` };
  const handler = module[init.method ?? "GET"] as Handler;
  return handler(new Request(url, { ...init, headers }),
    { params: Promise.resolve({ ...pattern.exec(url.pathname)!.groups }) } as never);
}) as typeof fetch;

describe("client and server together", () => {
  it("reviews an upload: new category, file, skip, back and edit, undo, and totals that match", async () => {
    const db = getDb();
    const accountId = ocbc(db);
    arrive(db, ["MY KAMPUNG", "MY KAMPUNG", "BOOK NOOK", "PET CORNER"].map((name, i) =>
      ({ ...shop(name), accountId, date: `2026-10-0${i + 1}`, amountCents: 1000 * (i + 1) })));
    const changed = vi.fn();
    const api = createApi(local, changed);
    const session = createReviewController({ api, colors: ["#336699"], keyStore: { load: () => ({}), save: () => {} } });
    await session.load();
    const state = session.getState;
    expect(progress(state())).toMatchObject({ position: 1, total: 3 }); // the two Kampung rows are one answer
    expect(state().left).toBe(3);

    void session.run({ type: "categoryKey", key: "1" });
    void session.run({ type: "save" });
    await session.run({ type: "save" }); // a bare second Enter does nothing
    await session.settled();
    expect(currentCard(state())!.tx.merchantName).toBe("Book Nook");
    expect(state()).toMatchObject({ done: 1, left: 2, total: 3, error: "" });

    await session.run({ type: "skip" });
    expect(currentCard(state())!.tx.merchantName).toBe("Pet Corner");

    session.dispatch({ type: "newCategory" });
    session.dispatch({ type: "newCategoryName", name: "Pets" });
    await session.run({ type: "createCategory" });
    expect(state().draft!.categoryId).toBeGreaterThan(18);
    await session.run({ type: "save" });
    expect(phase(state())).toBe("summary");

    await session.run({ type: "back" });
    const corrected = currentCard(state())!.tx.id;
    const earlier = state().draft!.categoryId;
    await session.run({ type: "categoryKey", key: "3" });
    await session.run({ type: "save" });
    expect((await api.getTransaction(corrected)).categoryId).toBe(3);
    await session.run({ type: "undo" });
    expect((await api.getTransaction(corrected)).categoryId).toBe(earlier);
    expect(currentCard(state())!.tx.id).toBe(corrected);
    await session.run({ type: "categoryKey", key: "2" });
    await session.run({ type: "save" });
    expect(state().error).toBe("");
    expect(phase(state())).toBe("summary");

    const base = { accountId, from: "2026-10-01", to: "2026-10-31" };
    const dashboard = await api.getDashboard({ account: accountId, from: base.from, to: base.to });
    expect(dashboard.headline.spentCents).toBe(10000);
    expect((await api.listTransactions(drill.spent(base))).countedCents).toBe(10000);
    expect((await api.listTransactions(drill.category(base, 2))).countedCents).toBe(4000);

    await session.run({ type: "undo" }); // the correction
    expect(state()).toMatchObject({ done: 3, left: 0, total: 3 });
    expect((await api.getTransaction(currentCard(state())!.tx.id)).status).toBe("filed");
    await session.run({ type: "undo" }); // the filing
    expect(phase(state())).toBe("card");
    expect(changed).toHaveBeenCalled();

    // Closing and opening again keeps the progress.
    const again = createReviewController({ api, colors: [], keyStore: { load: () => ({}), save: () => {} } });
    await again.load();
    expect(again.getState()).toMatchObject({ done: 2, left: 1, total: 3 });
  });

  it("sets cards aside without filing or teaching, and brings them back on reopening", async () => {
    const db = getDb();
    const accountId = ocbc(db);
    arrive(db, ["MY KAMPUNG", "MY KAMPUNG", "BOOK NOOK"].map((name, i) =>
      ({ ...shop(name), accountId, date: `2026-10-0${i + 1}`, amountCents: 1000 * (i + 1) })));
    const api = createApi(local, () => {});
    const open = async () => {
      const made = createReviewController({ api, colors: [], keyStore: { load: () => ({}), save: () => {} } });
      await made.load();
      return made;
    };
    const session = await open();
    const state = session.getState;
    const first = currentCard(state())!.tx.id;
    await session.run({ type: "later" });
    expect((await api.getTransaction(first)).status).toBe("unreviewed");
    // The merchant's other row still comes, and is asked as before.
    expect(currentCard(state())!.tx.merchantName).toBe("My Kampung");
    await session.run({ type: "later" });
    await session.run({ type: "later" });
    expect([phase(state()), state().left, state().aside]).toEqual(["summary", 2, 3]);
    await session.run({ type: "undo" });
    expect(currentCard(state())!.tx.merchantName).toBe("Book Nook");
    await session.run({ type: "later" });
    await session.doLater();
    expect([currentCard(state())!.tx.id, state().aside, state().waiting.length]).toEqual([first, 0, 3]);

    // Closing the pop-up and a reload are both a new controller.
    await session.run({ type: "later" });
    const again = await open();
    expect([currentCard(again.getState())!.tx.id, again.getState().left]).toEqual([first, 2]);
  });

  it("shows a conflict and reloads when a card was filed elsewhere", async () => {
    const db = getDb();
    arrive(db, [shop("AAA STORE"), shop("ZZZ BAKERY")].map((s) => ({ ...s, accountId: ocbc(db) })));
    const api = createApi(local, () => {});
    const session = createReviewController({ api, colors: [], keyStore: { load: () => ({}), save: () => {} } });
    await session.load();
    const id = currentCard(session.getState())!.tx.id;
    await api.fileCard(id, { categoryId: 1, treatment: "normal" });
    await session.run({ type: "categoryKey", key: "2" });
    await session.run({ type: "save" });
    expect(session.getState().error).toMatch(/already been filed/);
    expect(currentCard(session.getState())!.tx.id).not.toBe(id);
  });
});
