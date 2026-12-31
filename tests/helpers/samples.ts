/** Access to the real statements. Files are chosen by detected type, never by name. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { StatementType } from "@/shared/types";

export const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** The override lets a build copy elsewhere read the statements in place instead of copying them. */
export const SAMPLES_DIR = process.env.TRACKSPEND_SAMPLES_DIR ?? join(ROOT, "samples");

export function samplePaths(): string[] {
  if (!existsSync(SAMPLES_DIR)) return [];
  return readdirSync(SAMPLES_DIR)
    .filter((f) => f.toLowerCase().endsWith(".pdf"))
    .sort()
    .map((f) => join(SAMPLES_DIR, f));
}

export const hasSamples = samplePaths().length > 0;

/** pdfjs may detach the buffer it is given, so always hand out a fresh copy. */
export const readPdf = (path: string): Uint8Array => new Uint8Array(readFileSync(path));

/** The one sample of a type. Fails (does not skip) when PDFs exist but none is of this type. */
export async function sampleOfType(type: StatementType): Promise<Uint8Array> {
  const { extractPages, detectType } = await import("@/parsers");
  for (const path of samplePaths()) {
    if (detectType(await extractPages(readPdf(path))) === type) return readPdf(path);
  }
  throw new Error(`No PDF in samples/ was detected as "${type}"`);
}
