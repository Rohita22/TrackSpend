import type { ParsedStatement, StatementType } from "../shared/types";
import { dbs } from "./dbs";
import { ocbc } from "./ocbc";
import { extractPages } from "./pdf";
import { tiger } from "./tiger";
import { StatementError, type PageText, type StatementParser } from "./types";

export { checkStatement } from "./check";
export { findDuplicates, type ExistingRow } from "./duplicates";
export { extractPages };
export { StatementError, type PageText, type StatementErrorCode, type StatementParser, type TextItem } from "./types";

/** To support another bank, add its module here. */
export const parsers: StatementParser[] = [tiger, ocbc, dbs];

/** A scan can still carry a few stray characters, such as a stamp or a page number. */
const PICTURE_MAX_CHARACTERS = 40;

export function detectType(pages: PageText[]): StatementType | "picture" | null {
  const characters = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + i.str.replace(/\s/g, "").length, 0), 0);
  if (characters < PICTURE_MAX_CHARACTERS) return "picture";
  return parsers.find((p) => p.detect(pages))?.type ?? null;
}

/** Same as parseStatement, for text that has already been read from the PDF. */
export function parsePages(pages: PageText[]): ParsedStatement {
  const type = detectType(pages);
  if (type === "picture") {
    throw new StatementError(
      "picture_pdf",
      "This PDF is a picture with no text, so it cannot be read. A DBS Transaction History looks like this. Download the DBS eStatement (Consolidated Statement) instead and upload that.",
    );
  }
  const parser = parsers.find((p) => p.type === type);
  if (!parser) {
    throw new StatementError("unknown_type", "This is not a statement the app knows. It reads the OCBC account statement, the DBS Consolidated Statement and the Tiger Brokers monthly statement.");
  }
  try {
    return parser.parse(pages);
  } catch (e) {
    if (e instanceof StatementError) throw e;
    throw new StatementError("parse_error", `This ${parser.type === "tiger" ? "Tiger Brokers" : parser.type.toUpperCase()} statement could not be read. Its layout may have changed.`);
  }
}

export async function parseStatement(pdf: Uint8Array): Promise<ParsedStatement> {
  return parsePages(await extractPages(pdf));
}
