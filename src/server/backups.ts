import { restoreBackup } from "@/db/backup";
import { body, formData, HttpError } from "./http";
import { restoreByName } from "./schemas";

const MAX_UPLOAD = 500 * 1024 * 1024;

/** By backup name (JSON) or from an uploaded file (form field `file`). */
export async function restore(req: Request) {
  if (/^multipart\/form-data/i.test(req.headers.get("content-type") ?? "")) {
    const file = (await formData(req, MAX_UPLOAD + 1024 * 1024)).get("file");
    if (!(file instanceof Blob)) throw new HttpError(400, "Choose a backup file to restore.");
    if (file.size > MAX_UPLOAD) throw new HttpError(400, "That file is too large to be a backup.");
    return restoreBackup(new Uint8Array(await file.arrayBuffer()));
  }
  return restoreBackup((await body(req, restoreByName)).name);
}
