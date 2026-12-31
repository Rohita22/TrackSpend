/** Local-only access rules and CSV export. */
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { connect } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { client } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { card, ocbcPdf } from "../helpers/statements";

describe.skipIf(!API_ENABLED)("local only", () => {
  let server: Server;
  const api = client(() => server);
  beforeAll(async () => { server = await startServer(); }, 60_000);
  afterAll(async () => server?.stop());

  const status = (host: string) =>
    new Promise<number>((resolve, reject) => {
      request({ host: "127.0.0.1", port: server.port, path: "/api/health", headers: { host } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on("error", reject).end();
    });

  it("answers health and refuses a foreign Host", async () => {
    expect(await api.call("GET", "/api/health")).toEqual({ ok: true, app: "trackspend" });
    expect(await status(`localhost:${server.port}`)).toBe(200);
    expect(await status("example.com")).toBeGreaterThanOrEqual(400);
  });

  it("refuses a write from another origin", async () => {
    const res = await fetch(`${server.url}/api/categories`, {
      method: "POST",
      headers: { origin: "http://example.com", "content-type": "application/json" },
      body: JSON.stringify({ name: "Intruder", kind: "spending", color: "#000000" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect((await api.categories()).some((c) => c.name === "Intruder")).toBe(false);
  });

  it("does not listen on the network address", async () => {
    const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal);
    if (!lan) return;
    const reached = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: lan.address, port: server.port });
      socket.setTimeout(1000);
      const done = (v: boolean) => { socket.destroy(); resolve(v); };
      socket.on("connect", () => done(true)).on("error", () => done(false)).on("timeout", () => done(false));
    });
    expect(reached).toBe(false);
  });

  it("escapes formula cells in the CSV export", async () => {
    await api.importPdf(ocbcPdf({ month: "2025-01", opening: 10_000, rows: [card("2025-01-02", "PLAIN SHOP", 100)] }));
    const tx = (await api.rows("PLAIN SHOP"))[0]!;
    await api.file(tx.id, { categoryId: await api.category("Miscellaneous"), treatment: "normal", note: "=1+1" });
    const csv = await (await api.raw("GET", "/api/transactions/export")).text();
    expect(csv).toContain("=1+1");
    expect(csv).not.toMatch(/(^|,)"?=1\+1/m);
  });
});
