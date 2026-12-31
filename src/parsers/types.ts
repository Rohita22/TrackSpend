import type { ParsedStatement, StatementType, UploadResult } from "../shared/types";

/** One run of text. x and y are points from the page's top-left corner; y is the baseline. */
export interface TextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Side text printed at an angle. */
  rotated: boolean;
}

export interface PageText {
  /** 1-based. */
  page: number;
  width: number;
  height: number;
  /** In the order pdfjs returned them, which is not the visual order. */
  items: TextItem[];
}

/** One module per statement type. Add a bank by writing one of these and listing it in index.ts. */
export interface StatementParser {
  type: StatementType;
  detect(pages: PageText[]): boolean;
  parse(pages: PageText[]): ParsedStatement;
}

export type StatementErrorCode = Extract<UploadResult, { ok: false }>["code"];

export class StatementError extends Error {
  constructor(
    readonly code: StatementErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StatementError";
  }
}
