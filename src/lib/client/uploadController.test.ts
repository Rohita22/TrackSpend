import { describe, expect, it, vi } from "vitest";
import { ApiRequestError, type Api } from "./api";
import { createUploadController } from "./uploadController";

const preview = (id: number) => ({ import: { id, type: "ocbc" }, checks: [], checksOk: true }) as never;
const fake = (over: Partial<Record<keyof Api, unknown>> = {}) => ({
  uploadStatements: vi.fn(async (files: File[]) =>
    files.map((f, i) => ({ fileName: f.name, ok: true, importId: i + 1, type: "ocbc" }))),
  getImport: vi.fn(async (id: number) => preview(id)),
  saveImport: vi.fn(async () => ({})),
  discardImport: vi.fn(async () => ({})),
  ...over,
}) as unknown as Api;
const files = [new File(["a"], "a.pdf"), new File(["b"], "b.pdf")];

describe("upload controller", () => {
  it("uploads, checks and saves every file, sending the override reason", async () => {
    const api = fake();
    const upload = createUploadController(api);
    await upload.add(files);
    upload.override("f2", " Checked ");
    expect(await upload.saveAll()).toBe(true);
    expect(api.saveImport).toHaveBeenNthCalledWith(1, 1, {});
    expect(api.saveImport).toHaveBeenNthCalledWith(2, 2, { override: true, reason: "Checked" });
  });

  it("keeps a file that would not save and says why", async () => {
    const save = vi.fn(async (id: number) => {
      if (id === 2) throw new ApiRequestError("The balance check failed.", 409);
      return {};
    });
    const upload = createUploadController(fake({ saveImport: save }));
    await upload.add(files);
    expect(await upload.saveAll()).toBe(false);
    expect(upload.getState().files.map((f) => [f.status, f.message])).toEqual(
      [["saved", null], ["ready", "The balance check failed."]]);
    await upload.remove("f2");
    expect(upload.getState().files).toHaveLength(1);
  });

  it("marks every file when the upload itself fails", async () => {
    const upload = createUploadController(fake({
      uploadStatements: vi.fn(async () => { throw new ApiRequestError("The app did not answer.", 0); }),
    }));
    await upload.add(files);
    expect(upload.getState().files.map((f) => f.status)).toEqual(["rejected", "rejected"]);
  });
});
