import { formatCents } from "@/shared/money";
import type { UndoImpact } from "@/shared/types";
import { createBackup } from "../backup";
import type { Database } from "../connection";
import { RepoError } from "./util";

interface Who { txId: number; date: string; amount: number; merchant: string | null }

const label = (w: Who) => `${w.date} ${w.merchant ?? "Transaction"} ${formatCents(w.amount)}`;
const WHO = "t.id AS txId, t.date, t.amount_cents AS amount, m.name AS merchant";
const FROM = "FROM transactions t LEFT JOIN merchants m ON m.id = t.merchant_id";

/** Another import also covers this row, so it survives the undo of import @id. */
const shared = (alias: string, table: string) =>
  `EXISTS (SELECT 1 FROM import_matches x WHERE x.table_name = '${table}' AND x.row_id = ${alias}.id
     AND x.import_id <> @id)`;
/** The row will really be deleted. */
const gone = (alias: string, table: string) => `(${alias}.import_id IS @id AND NOT ${shared(alias, table)})`;
const txGone = (alias: string) => gone(alias, "transactions");

const INVESTMENT_TABLES = ["trades", "inv_deposits", "inv_rebates", "inv_fx", "inv_dividends"];

/** Everything done by hand that undoing this import would throw away. */
export function undoImpact(db: Database, importId: number): UndoImpact {
  if (!db.prepare("SELECT 1 FROM imports WHERE id = ?").get(importId)) {
    throw new RepoError("No such import.", "not_found");
  }
  const manualWork: UndoImpact["manualWork"] = [];
  const add = (w: Who, what: string) => manualWork.push({ txId: w.txId, label: label(w), what });
  const each = <T>(sql: string) => db.prepare(sql).all({ id: importId }) as T[];

  for (const t of each<Who & {
    filed: number; note: string | null; person: string | null; tags: string | null; splits: number;
  }>(`SELECT ${WHO}, t.filed_by IS 'user' AS filed, t.note, p.name AS person,
        (SELECT group_concat(g.name, ', ') FROM transaction_tags tt JOIN tags g ON g.id = tt.tag_id
           WHERE tt.transaction_id = t.id) AS tags,
        (SELECT COUNT(*) FROM splits s WHERE s.transaction_id = t.id) AS splits
      ${FROM} LEFT JOIN people p ON p.id = t.person_id
      WHERE ${txGone("t")} ORDER BY t.date, t.id`)) {
    if (t.filed) add(t, "your filing");
    if (t.note) add(t, "note");
    if (t.person) add(t, `person: ${t.person}`);
    if (t.tags) add(t, `tags: ${t.tags}`);
    if (t.splits) add(t, `split into ${t.splits} parts`);
  }

  // A link is lost when either end is deleted. The row named is the end that stays, if one does.
  for (const l of each<Who & { linked: number }>(
    `SELECT ${WHO}, k.amount_cents AS linked
     FROM payback_links k
     JOIN transactions pt ON pt.id = k.payback_tx_id
     JOIN transactions et ON et.id = k.expense_tx_id
     JOIN transactions t ON t.id = CASE WHEN ${txGone("pt")} THEN et.id ELSE pt.id END
     LEFT JOIN merchants m ON m.id = t.merchant_id
     WHERE ${txGone("pt")} OR ${txGone("et")} ORDER BY k.id`)) {
    add(l, `payback link of ${formatCents(l.linked)}`);
  }

  for (const t of each<Who>(
    `SELECT ${WHO} FROM transfer_pairs k
     JOIN transactions o ON o.id = k.out_tx_id
     JOIN transactions i ON i.id = k.in_tx_id
     JOIN transactions t ON t.id = CASE WHEN ${txGone("o")} THEN o.id ELSE i.id END
     LEFT JOIN merchants m ON m.id = t.merchant_id
     WHERE k.status = 'confirmed' AND (${txGone("o")} OR ${txGone("i")}) ORDER BY k.id`)) {
    add(t, "confirmed transfer");
  }

  const investments: [string, string, string][] = [
    ["trades", "us_date || ' ' || ticker || ' trade'", "edited trade"],
    ["inv_deposits", "date || ' deposit'", "edited deposit"],
    ["inv_rebates", "date || ' ' || type", "edited rebate"],
    ["inv_fx", "us_date || ' currency conversion'", "edited conversion"],
    ["inv_dividends", "date || ' ' || ticker || ' dividend'", "edited dividend"],
  ];
  let investmentRows = 0;
  for (const [table, text, what] of investments) {
    investmentRows += db.prepare(`SELECT COUNT(*) FROM ${table} r WHERE ${gone("r", table)}`)
      .pluck().get({ id: importId }) as number;
    for (const label of db.prepare(`SELECT ${text} FROM ${table} r WHERE ${gone("r", table)} AND edited = 1 ORDER BY id`)
      .pluck().all({ id: importId }) as string[]) {
      manualWork.push({ txId: null, label, what });
    }
  }

  for (const d of each<{ date: string; amount: number; txId: number | null }>(
    `SELECT d.date, d.amount_cents AS amount, k.tx_id AS txId FROM deposit_matches k
     JOIN inv_deposits d ON d.id = k.deposit_id LEFT JOIN transactions t ON t.id = k.tx_id
     WHERE k.manual = 1 AND (${gone("d", "inv_deposits")} OR ${txGone("t")}) ORDER BY k.id`)) {
    manualWork.push({ txId: d.txId, label: `${d.date} deposit ${formatCents(d.amount)}`, what: "manual deposit match" });
  }

  return {
    transactions: db.prepare(`SELECT COUNT(*) FROM transactions t WHERE ${txGone("t")}`)
      .pluck().get({ id: importId }) as number,
    investmentRows,
    manualWork,
  };
}

/** Passes rows that another import also covers to the earliest such import. */
function handOver(db: Database, importId: number): void {
  for (const table of ["transactions", ...INVESTMENT_TABLES]) {
    db.prepare(`UPDATE ${table} SET import_id = (SELECT MIN(x.import_id) FROM import_matches x
          WHERE x.table_name = '${table}' AND x.row_id = ${table}.id AND x.import_id <> @id)
        WHERE import_id = @id AND ${shared(table, table)}`).run({ id: importId });
    // The new owner no longer needs its match entry.
    db.prepare(`DELETE FROM import_matches WHERE table_name = '${table}' AND EXISTS
        (SELECT 1 FROM ${table} r WHERE r.id = row_id AND r.import_id = import_matches.import_id)`).run();
  }
}

/**
 * Backs up, then removes the import and every row that no other import covers. Merchants, rules, categories
 * and accounts stay. The same file can be imported again afterwards.
 */
export function undoImport(db: Database, importId: number): { backup: string } {
  if (!db.prepare("SELECT 1 FROM imports WHERE id = ?").get(importId)) {
    throw new RepoError("No such import.", "not_found");
  }
  const backup = createBackup("before_undo", db).name;
  db.transaction(() => {
    db.prepare("DELETE FROM undo_log").run();
    handOver(db, importId);
    db.prepare("DELETE FROM imports WHERE id = ?").run(importId); // cascades
  })();
  return { backup };
}
