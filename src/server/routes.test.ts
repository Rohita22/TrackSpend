import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { account, category, useTempDirs } from "@/db/testing";
import * as restore from "@/app/api/backups/restore/route";
import * as backups from "@/app/api/backups/route";
import * as rules from "@/app/api/merchants/[id]/rules/[direction]/route";
import * as refiling from "@/app/api/review/[txId]/refile/route";
import * as health from "@/app/api/health/route";
import * as categories from "@/app/api/categories/route";
import * as categoryOne from "@/app/api/categories/[id]/route";
import * as categoryMerge from "@/app/api/categories/[id]/merge/route";
import * as merchants from "@/app/api/merchants/route";
import * as merchantOne from "@/app/api/merchants/[id]/route";
import * as merchantMerge from "@/app/api/merchants/[id]/merge/route";
import * as summary from "@/app/api/investments/route";
import * as tables from "@/app/api/investments/[table]/route";
import * as tableRows from "@/app/api/investments/[table]/[id]/route";
import * as matching from "@/app/api/investments/deposits/[id]/match/route";
import * as bulkRoute from "@/app/api/transactions/bulk/route";
import * as one from "@/app/api/transactions/[id]/route";
import * as transactions from "@/app/api/transactions/route";
import * as exporting from "@/app/api/transactions/export/route";
import { guard } from "./http";

useTempDirs();

const HOST = "127.0.0.1:3000";
function request(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { host: HOST, ...(method === "GET" ? {} : { origin: `http://${HOST}` }) };
  let body: BodyInit | undefined;
  if (init.body instanceof FormData) body = init.body;
  else if (init.body !== undefined) {
    headers["content-type"] = "application/json";
    body = typeof init.body === "string" ? init.body : JSON.stringify(init.body);
  }
  return new Request(`http://${HOST}${path}`, { method, headers: { ...headers, ...init.headers }, body });
}
const params = <T>(p: T) => ({ params: Promise.resolve(p) });

describe("request guard", () => {
  const check = (method: string, headers: Record<string, string>) => () =>
    guard(new Request("http://x/", { method, headers }));

  it("accepts only this computer's names", () => {
    for (const host of ["127.0.0.1", "127.0.0.1:3000", "localhost:4567"]) expect(check("GET", { host })).not.toThrow();
    for (const host of ["evil.example", "127.0.0.1.evil.example", "localhost.evil:80", "0.0.0.0:3000", ""]) {
      expect(check("GET", { host })).toThrow();
    }
  });

  it("accepts writes only from the same origin", () => {
    expect(check("POST", { host: HOST, origin: `http://${HOST}` })).not.toThrow();
    expect(check("POST", { host: HOST, "sec-fetch-site": "same-origin" })).not.toThrow();
    expect(check("POST", { host: HOST })).toThrow();
    expect(check("POST", { host: HOST, origin: "http://evil.example" })).toThrow();
    expect(check("POST", { host: HOST, origin: "http://localhost:9999" })).toThrow();
    expect(check("DELETE", { host: HOST, origin: "null" })).toThrow();
    expect(check("PUT", { host: HOST, "sec-fetch-site": "cross-site" })).toThrow();
    expect(check("PUT", { host: HOST, origin: `http://${HOST}`, "sec-fetch-site": "same-site" })).toThrow();
  });
});

describe("routes", () => {
  it("adds, lists, edits, exports and deletes through the exported handlers", async () => {
    const db = getDb();
    const input = {
      accountId: account(db), date: "2026-01-02", direction: "out", amountCents: 450, merchantName: "Kopi Stall",
      categoryId: category(db, "Food & Drinks"), treatment: "normal",
    };
    const added = await transactions.POST(request("/api/transactions", { method: "POST", body: input }), {});
    expect(added.status).toBe(200);
    const tx = await added.json();

    const listed = await (await transactions.GET(request("/api/transactions?counts=spent&accountId=all&q="), {})).json();
    expect(listed).toMatchObject({ total: 1, countedCents: 450 });

    const patched = await one.PATCH(request(`/api/transactions/${tx.id}`, { method: "PATCH", body: { note: "hi" } }), params({ id: String(tx.id) }));
    expect((await patched.json()).tx.note).toBe("hi");

    const fetched = await one.GET(request(`/api/transactions/${tx.id}`), params({ id: String(tx.id) }));
    expect(await fetched.json()).toMatchObject({ id: tx.id, countedCents: 450 });
    const early = await refiling.POST(request("/x", { method: "POST", body: { categoryId: input.categoryId, treatment: "normal" } }), params({ txId: String(tx.id) }));
    expect((await early.json()).queue.canUndo).toBe(true);

    const csv = await exporting.GET(request("/api/transactions/export"), {});
    expect(csv.headers.get("content-disposition")).toContain("attachment");
    expect(await csv.text()).toContain("Kopi Stall");

    const gone = await one.DELETE(request(`/api/transactions/${tx.id}`, { method: "DELETE" }), params({ id: String(tx.id) }));
    expect(gone.status).toBe(200);
    const again = await one.DELETE(request(`/api/transactions/${tx.id}`, { method: "DELETE" }), params({ id: String(tx.id) }));
    expect(again.status).toBe(404);
  });

  it("answers errors with a clear sentence and no internals", async () => {
    const bad = await transactions.POST(request("/api/transactions", { method: "POST", body: { date: "no" } }), {});
    expect(bad.status).toBe(400);
    expect(Object.keys(await bad.json())).toEqual(["error"]);
    const text = await transactions.POST(request("/api/transactions", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }), {});
    expect((await text.json()).error).toMatch(/JSON/);
    const broken = await transactions.POST(request("/api/transactions", { method: "POST", body: "{" }), {});
    expect(broken.status).toBe(400);
    const foreign = await transactions.GET(request("/api/transactions", { headers: { host: "evil.example" } }), {});
    expect(foreign.status).toBe(403);
    const sideways = await rules.PUT(request("/x", { method: "PUT", body: { treatment: "normal" } }), params({ id: "1", direction: "up" }));
    expect(sideways.status).toBe(400);
    expect(await (await health.GET(request("/api/health"), {})).json()).toEqual({ ok: true, app: "trackspend" });
  });

  it("adds, edits, matches and deletes investment rows", async () => {
    const rows: Record<string, [object, object]> = {
      trades: [{ tradedAt: "2026-02-03T15:00:00Z", ticker: "ABC", side: "buy", shares: "1", price: "10" }, { shares: "2" }],
      deposits: [{ date: "2026-02-02", amountCents: 1000 }, { amountCents: 2000 }],
      rebates: [{ date: "2026-02-03", type: "Order Rebate", amountCents: 5 }, { ticker: "abc" }],
      fx: [{ tradedAt: "2026-02-03T15:00:00Z", sgdOutCents: 130, usdInCents: 100 }, { sgdOutCents: 140 }],
      dividends: [{ date: "2026-03-01", ticker: "ABC", grossCents: 10, taxCents: 3 }, { netCents: 6 }],
    };
    for (const [table, [fields, patch]] of Object.entries(rows)) {
      const made = await tables.POST(request("/x", { method: "POST", body: fields }), params({ table }));
      expect(made.status).toBe(200);
      const id = String((await made.json()).id);
      const changed = await tableRows.PATCH(request("/x", { method: "PATCH", body: patch }), params({ table, id }));
      expect(await changed.json()).toMatchObject({ edited: true });
      if (table === "deposits") {
        const match = await matching.POST(request("/x", { method: "POST", body: { txId: null } }), params({ id }));
        expect((await match.json()).match).toEqual({ status: "unmatched", txId: null, manual: true });
      }
      expect((await tableRows.DELETE(request("/x", { method: "DELETE" }), params({ table, id }))).status).toBe(200);
    }
    const unknown = await tables.POST(request("/x", { method: "POST", body: {} }), params({ table: "accounts" }));
    expect(unknown.status).toBe(404);
    const data = await (await summary.GET(request("/api/investments"), {})).json();
    expect(data.trades).toEqual([]);
  });

  it("creates, edits and merges categories and merchants, and bulk-edits", async () => {
    const db = getDb();
    const make = async (name: string) => (await categories.POST(
      request("/x", { method: "POST", body: { name, kind: "spending", color: "cat-1" } }), {})).json();
    const [first, second] = [await make("Pets"), await make("Plants")];
    const renamed = await categoryOne.PATCH(request("/x", { method: "PATCH", body: { name: "Cats" } }), params({ id: String(first.id) }));
    expect((await renamed.json()).name).toBe("Cats");
    const clash = await categoryOne.PATCH(request("/x", { method: "PATCH", body: { name: "Plants" } }), params({ id: String(first.id) }));
    expect(clash.status).toBe(409);

    const add = async (merchantName: string) => (await transactions.POST(request("/x", { method: "POST", body: {
      accountId: account(db), date: "2026-01-02", direction: "out", amountCents: 100, merchantName,
      categoryId: first.id, treatment: "normal",
    } }), {})).json();
    const [a, b] = [await add("Pet Shop"), await add("Garden Hut")];

    const edited = await bulkRoute.POST(request("/x", { method: "POST", body: { ids: [a.id, b.id], categoryId: second.id, addTags: ["home"] } }), {});
    expect(await edited.json()).toEqual({ updated: 2 });
    const merged = await categoryMerge.POST(request("/x", { method: "POST", body: { intoId: first.id } }), params({ id: String(second.id) }));
    expect((await merged.json()).id).toBe(first.id);
    const list = await (await categories.GET(request("/x"), {})).json();
    expect(list.map((c: { name: string }) => c.name)).not.toContain("Plants");

    const shop = await merchantMerge.POST(request("/x", { method: "POST", body: { intoId: a.merchantId } }), params({ id: String(b.merchantId) }));
    expect(await shop.json()).toMatchObject({ id: a.merchantId, txCount: 2 });
    const patched = await merchantOne.PATCH(request("/x", { method: "PATCH", body: { alwaysAsk: true } }), params({ id: String(a.merchantId) }));
    expect((await patched.json()).alwaysAsk).toBe(true);
    expect(await (await merchants.GET(request("/api/merchants?q=pet"), {})).json()).toHaveLength(1);
  });

  it("backs up and restores by name and by upload", async () => {
    getDb().prepare("INSERT INTO tags (name) VALUES ('before')").run();
    const made = await (await backups.POST(request("/api/backups", { method: "POST" }), {})).json();
    getDb().prepare("DELETE FROM tags").run();
    const restored = await restore.POST(request("/api/backups/restore", { method: "POST", body: { name: made.name } }), {});
    expect(await restored.json()).toMatchObject({ restored: true });
    expect(getDb().prepare("SELECT name FROM tags").pluck().all()).toEqual(["before"]);

    const form = new FormData();
    form.set("file", new Blob(["not a database"]), "x.db");
    const refused = await restore.POST(request("/api/backups/restore", { method: "POST", body: form }), {});
    expect(refused.status).toBe(400);
    const missing = await restore.POST(request("/api/backups/restore", { method: "POST", body: { name: "../x" } }), {});
    expect(missing.status).toBe(400);
  });
});
