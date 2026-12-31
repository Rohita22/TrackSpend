import type { Database } from "../connection";
import { updateTransaction } from "./transactions";
import { RepoError } from "./util";

/** Equal amounts out of one account and into another within `days`, neither paired nor dismissed. */
export function transferCandidates(db: Database, days = 3): { outTxId: number; inTxId: number; daysApart: number }[] {
  return db.prepare(`
    SELECT o.id AS outTxId, i.id AS inTxId,
           CAST(abs(julianday(i.date) - julianday(o.date)) AS INTEGER) AS daysApart
    FROM transactions o
    JOIN accounts oa ON oa.id = o.account_id
    JOIN transactions i ON i.amount_cents = o.amount_cents AND i.direction = 'in' AND i.account_id <> o.account_id
    JOIN accounts ia ON ia.id = i.account_id AND ia.currency = oa.currency
    WHERE o.direction = 'out'
      AND o.treatment IN ('normal','own_transfer') AND i.treatment IN ('normal','own_transfer')
      AND abs(julianday(i.date) - julianday(o.date)) <= @days
      AND NOT EXISTS (SELECT 1 FROM transfer_pairs p WHERE p.status = 'confirmed'
                      AND (p.out_tx_id = o.id OR p.in_tx_id = i.id))
      AND NOT EXISTS (SELECT 1 FROM transfer_pairs p WHERE p.out_tx_id = o.id AND p.in_tx_id = i.id)
    ORDER BY daysApart, o.date, o.id, i.id`).all({ days }) as { outTxId: number; inTxId: number; daysApart: number }[];
}

const UPSERT = `INSERT INTO transfer_pairs (out_tx_id, in_tx_id, status) VALUES (?,?,?)
  ON CONFLICT(out_tx_id, in_tx_id) DO UPDATE SET status = excluded.status`;

/** Marks both rows as own transfers, filed by the user. Splits and payback links are not expected on them. */
export function confirmTransfer(db: Database, outTxId: number, inTxId: number): void {
  db.transaction(() => {
    try {
      db.prepare(UPSERT).run(outTxId, inTxId, "confirmed");
    } catch (error) {
      throw new RepoError((error as Error).message, "conflict");
    }
    for (const id of [outTxId, inTxId]) {
      db.prepare("DELETE FROM splits WHERE transaction_id = ?").run(id);
      updateTransaction(db, id, {
        treatment: "own_transfer", categoryId: null, status: "filed", filedBy: "user",
        reason: "You confirmed this as a transfer between your accounts",
      });
    }
  })();
}

export function dismissTransfer(db: Database, outTxId: number, inTxId: number): void {
  db.prepare(UPSERT).run(outTxId, inTxId, "dismissed");
}
