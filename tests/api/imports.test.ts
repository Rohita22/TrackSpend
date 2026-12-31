/** Upload, duplicates, balance checks, undo, backup and restore, with made-up statements. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BackupInfo, UndoImpact } from "@/shared/types";
import { client } from "../helpers/api";
import { writePdf } from "../helpers/pdf";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import { card, ocbcPdf } from "../helpers/statements";

describe.skipIf(!API_ENABLED)("imports and backups", () => {
  let server: Server;
  const api = client(() => server);
  beforeAll(async () => { server = await startServer(); }, 60_000);
  afterAll(async () => server?.stop());

  const count = async () => (await api.transactions()).total;
  const month = (m: string, merchant: string) =>
    ocbcPdf({ month: m, opening: 100_000, rows: [card(`${m}-02`, merchant, 500), card(`${m}-03`, merchant, 600)] });

  it("adds nothing when the same file is imported twice", async () => {
    const pdf = month("2025-01", "KOALA KIOSK");
    await api.importPdf(pdf);
    const before = await count();
    const [again] = await api.upload({ name: "again.pdf", bytes: pdf });
    expect(again).toMatchObject({ ok: false, code: "duplicate_file" });
    expect(await count()).toBe(before);
  });

  it("keeps two identical same-day purchases, and skips both in an overlapping statement", async () => {
    const twin = () => card("2025-02-05", "PENGUIN TEA", 450);
    const before = await count();
    await api.importPdf(ocbcPdf({ month: "2025-02", opening: 100_000, rows: [twin(), twin()] }));
    expect(await count()).toBe(before + 2);
    // A different file that repeats those two rows and adds a third.
    await api.importPdf(ocbcPdf({ month: "2025-02", opening: 100_000, rows: [twin(), twin(), card("2025-02-20", "PENGUIN TEA", 300)] }));
    expect(await count()).toBe(before + 3);
  });

  it("fails the balance check on an altered amount, names the row and blocks saving", async () => {
    const rows = [1, 2, 3, 4].map((d) => card(`2025-03-0${d}`, "OTTER SUPPLIES", 1000 + d));
    const pdf = ocbcPdf({ month: "2025-03", opening: 100_000, rows, alter: { row: 3, by: 1 } });
    const [result] = await api.upload({ name: "altered.pdf", bytes: pdf });
    if (!result?.ok) throw new Error(`Upload failed: ${result?.message}`);
    const preview = await api.preview(result.importId);
    expect(preview.checksOk).toBe(false);
    expect(preview.checks.some((c) => !c.ok && c.rowSeq === 3 && /3/.test(c.message))).toBe(true);
    const before = await count();
    expect((await api.raw("POST", `/api/imports/${result.importId}/save`, {})).status).toBe(409);
    expect(await count()).toBe(before);
    await api.save(result.importId, { override: true, reason: "test" });
    expect(await count()).toBe(before + 4);
  });

  it("rejects a picture PDF, an unrelated PDF and a file that is not a PDF", async () => {
    const page = { width: 594, height: 792, size: 9 };
    const results = await api.upload(
      { name: "picture.pdf", bytes: writePdf([[]], page) },
      { name: "letter.pdf", bytes: writePdf([[{ x: 50, y: 700, text: "Dear reader, this is a made-up letter about a garden and has nothing to do with a bank." }]], page) },
      { name: "notes.pdf", bytes: new TextEncoder().encode("not a pdf") },
    );
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual(["picture_pdf", "unknown_type", "not_pdf"]);
    expect(results[0]!.ok ? "" : results[0]!.message).toMatch(/eStatement/i);
  });

  it("undoes an import, listing manual work first and backing up", async () => {
    const before = await count();
    const summary = await api.importPdf(month("2025-04", "BADGER BOOKS"));
    const tx = (await api.rows("BADGER"))[0]!;
    await api.file(tx.id, { categoryId: await api.category("Shopping"), treatment: "normal", note: "made-up note" });
    const id = summary.import.id;
    const impact = await api.call<UndoImpact>("GET", `/api/imports/${id}/undo`);
    expect(impact.transactions).toBe(2);
    expect(impact.manualWork.map((w) => w.txId)).toContain(tx.id);
    const { backup } = await api.call<{ backup: string }>("POST", `/api/imports/${id}/undo`, { confirm: true });
    expect(backup).toBeTruthy();
    expect(await count()).toBe(before);
  });

  it("gives identical data after backup and restore", async () => {
    await api.importPdf(month("2025-05", "HEDGEHOG HARDWARE"));
    await api.file((await api.rows("HEDGEHOG"))[0]!.id, { categoryId: await api.category("Shopping"), treatment: "normal", tags: ["made-up tag"], personName: "Person Placeholder" });
    const snapshot = async () => ({
      transactions: (await api.transactions({ sort: "date", order: "asc" })).rows,
      categories: await api.categories(),
      merchants: await api.merchants(),
      accounts: await api.accounts(),
      investments: await api.investments(),
    });
    const before = await snapshot();
    const backup = await api.call<BackupInfo>("POST", "/api/backups", {});
    await api.importPdf(month("2025-06", "FERRET FLORIST"));
    expect(await count()).toBe(before.transactions.length + 2);
    const restored = await api.call<{ restored: boolean; safetyBackup: string }>("POST", "/api/backups/restore", { name: backup.name });
    expect(restored.restored).toBe(true);
    expect(restored.safetyBackup).toBeTruthy();
    expect(await snapshot()).toEqual(before);
  });

  it("refuses to restore something that is not a backup and keeps the data", async () => {
    const before = await count();
    const form = new FormData();
    form.append("file", new Blob(["not a database"]), "broken.db");
    expect((await api.raw("POST", "/api/backups/restore", form)).status).toBeGreaterThanOrEqual(400);
    expect(await count()).toBe(before);
  });

  it("backs up before every import and keeps the last 20", async () => {
    for (let i = 0; i < 22; i++) await api.call("POST", "/api/backups", {});
    await api.importPdf(month("2025-07", "LEMUR LAUNDRY"));
    const list = await api.call<BackupInfo[]>("GET", "/api/backups");
    expect(list.length).toBeLessThanOrEqual(20);
    expect(list.some((b) => b.reason === "before_import")).toBe(true);
  });
});
