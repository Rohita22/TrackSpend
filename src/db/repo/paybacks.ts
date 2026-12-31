import type { Database } from "../connection";
import { RepoError } from "./util";

/** Replaces every link of one payback. The schema refuses amounts beyond the payback or an expense. */
export function setPaybackLinks(
  db: Database, paybackTxId: number, links: { expenseTxId: number; amountCents: number }[],
): void {
  db.transaction(() => {
    db.prepare("DELETE FROM payback_links WHERE payback_tx_id = ?").run(paybackTxId);
    const insert = db.prepare("INSERT INTO payback_links (payback_tx_id, expense_tx_id, amount_cents) VALUES (?,?,?)");
    for (const link of links) {
      try {
        insert.run(paybackTxId, link.expenseTxId, link.amountCents);
      } catch (error) {
        throw new RepoError((error as Error).message, "invalid");
      }
    }
  })();
}
