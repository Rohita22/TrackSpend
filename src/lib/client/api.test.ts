import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, createApi } from "./api";

const answer = (body: unknown, status = 200) => Response.json(body, { status });
function setup(response: () => Response | Promise<Response>) {
  const fetcher = vi.fn<typeof fetch>(async () => response());
  const changed = vi.fn();
  return { api: createApi(fetcher, changed), fetcher, changed };
}

describe("api", () => {
  it("sends the server's message, code and details in one error type", async () => {
    const { api, changed } = setup(() => answer({ error: "Checks failed.", code: "checks_failed", details: [1] }, 409));
    const error = await api.saveImport(3).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ message: "Checks failed.", status: 409, code: "checks_failed", details: [1] });
    expect(changed).toHaveBeenCalled();
  });

  it("explains a server that cannot be reached, and passes aborts on", async () => {
    const down = createApi(async () => { throw new TypeError("fetch failed"); }, () => {});
    await expect(down.listAccounts()).rejects.toMatchObject({ status: 0, code: "network" });
    const aborted = createApi(async () => { throw new DOMException("stop", "AbortError"); }, () => {});
    await expect(aborted.listAccounts()).rejects.toMatchObject({ name: "AbortError" });
  });

  it("announces successful writes only", async () => {
    const good = setup(() => answer([]));
    await good.api.listCategories();
    expect(good.changed).not.toHaveBeenCalled();
    await good.api.createBackup();
    expect(good.changed).toHaveBeenCalledTimes(1);
    const bad = setup(() => answer({ error: "No." }, 400));
    await expect(bad.api.createBackup()).rejects.toThrow("No.");
    expect(bad.changed).not.toHaveBeenCalled();
  });

  it("builds paths and bodies", async () => {
    const { api, fetcher } = setup(() => answer({}));
    await api.listTransactions({ accountId: "all", q: "a b", minCents: 0 }, { limit: 50 });
    await api.getDashboard();
    await api.fileCard(7, { categoryId: 1, treatment: "normal" }, 2);
    await api.restoreBackup({ file: new Blob(["x"]) });
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      "/api/transactions?accountId=all&q=a+b&minCents=0&limit=50",
      "/api/dashboard?account=all",
      "/api/review/7/file?importId=2",
      "/api/backups/restore",
    ]);
    expect(fetcher.mock.calls[2]![1]).toMatchObject({ method: "POST", headers: { "Content-Type": "application/json" } });
    expect(fetcher.mock.calls[3]![1]!.body).toBeInstanceOf(FormData);
  });
});
