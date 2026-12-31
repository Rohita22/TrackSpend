import { getDb } from "@/db";
import { formData, route } from "@/server/http";
import { importList, MAX_FILE_BYTES, MAX_FILES, upload } from "@/server/imports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = route(() => importList(getDb()));

export const POST = route(async (req) => {
  // A little over the files themselves, for the form around them.
  const files = (await formData(req, MAX_FILES * MAX_FILE_BYTES + 1024 * 1024)).getAll("files").filter((f): f is File => f instanceof File);
  return upload(files);
});
