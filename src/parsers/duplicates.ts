import type { Cents } from "../shared/money";
import type { Direction, IsoDate, ParsedBankRow } from "../shared/types";

/** A transaction already saved for the same account. */
export interface ExistingRow {
  id: number;
  date: IsoDate;
  direction: Direction;
  amountCents: Cents;
  rawText: string;
  balanceCents: Cents | null;
}

const key = (r: Omit<ExistingRow, "id">) =>
  JSON.stringify([r.date, r.direction, r.amountCents, r.balanceCents, r.rawText.replace(/\s+/g, " ").trim().toUpperCase()]);

/** Pairs each new row with at most one existing row and the other way round, so genuine repeats are kept. */
export function findDuplicates(rows: ParsedBankRow[], existing: ExistingRow[]): { rowSeq: number; existingTxId: number }[] {
  const free = new Map<string, number[]>();
  for (const e of existing) free.set(key(e), [...(free.get(key(e)) ?? []), e.id]);
  const out: { rowSeq: number; existingTxId: number }[] = [];
  for (const r of rows) {
    const id = free.get(key(r))?.shift();
    if (id !== undefined) out.push({ rowSeq: r.seq, existingTxId: id });
  }
  return out;
}
