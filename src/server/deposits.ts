/** Links each Tiger deposit to the bank transfer of the same amount. */
import type { Database } from "@/db";
import { listDepositMatches, setDepositMatch } from "@/db/repo/investments";

/**
 * Same amount, at most 2 days apart (Tiger prints US dates), each transfer used once, closest first.
 * Run after anything changes on either side. Matches the user set or removed by hand are left alone.
 */
export function matchDeposits(db: Database): void {
  db.transaction(() => {
    db.prepare("DELETE FROM deposit_matches WHERE manual = 0").run();
    const manual = listDepositMatches(db);
    const deposits = new Set(manual.map((m) => m.depositId));
    const used = new Set(manual.map((m) => m.txId));
    const pairs = db.prepare(`SELECT d.id AS depositId, t.id AS txId FROM inv_deposits d
        JOIN transactions t ON t.amount_cents = abs(d.amount_cents)
          AND t.direction = CASE WHEN d.amount_cents > 0 THEN 'out' ELSE 'in' END
          AND abs(julianday(t.date) - julianday(d.date)) <= 2
        JOIN accounts a ON a.id = t.account_id AND a.currency = d.currency
        WHERE t.treatment IN ('normal', 'investment')
        ORDER BY abs(julianday(t.date) - julianday(d.date)), t.treatment <> 'investment', d.date, d.id, t.id`)
      .all() as { depositId: number; txId: number }[];
    for (const { depositId, txId } of pairs) {
      if (deposits.has(depositId) || used.has(txId)) continue;
      setDepositMatch(db, depositId, txId, false);
      deposits.add(depositId);
      used.add(txId);
    }
  })();
}
