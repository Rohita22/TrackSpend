/** Merchants and their rules. */
import type { Database } from "@/db";
import { deleteRule } from "@/db/repo/learning";
import { getMerchant, listMerchants, type MerchantData } from "@/db/repo/merchants";
import { getTransaction } from "@/db/repo/transactions";
import { RepoError } from "@/db/repo/util";
import type { CleanedMerchant, Direction, MerchantRow, Transaction, Treatment } from "@/shared/types";
import { matchDeposits } from "./deposits";
import { checkCategory, cleanedFor, decider, fileRemaining } from "./filing";
import { applyRule } from "./transactions";

/** The newest row of a merchant tells the learning code what kind of row it is. */
function sample(db: Database, m: MerchantData, direction: Direction): { tx: Transaction; cleaned: CleanedMerchant } {
  const id = db.prepare("SELECT id FROM transactions WHERE merchant_id = ? AND direction = ? ORDER BY date DESC, id DESC")
    .pluck().get(m.id, direction) as number | undefined;
  if (id !== undefined) {
    const tx = getTransaction(db, id);
    return { tx, cleaned: cleanedFor(tx) };
  }
  const tx = { merchantId: m.id, direction } as Transaction;
  return { tx, cleaned: { name: m.name, key: m.aliases[0] ?? "", kind: m.kind, paymentType: "", system: null } };
}

/**
 * The names the bank used for each merchant, newest first. Stored aliases are matching keys ("mykampung"), so
 * the names are read again from the bank text. Rows added by hand have none.
 */
function bankNames(db: Database, merchants: MerchantData[]): Map<number, string[]> {
  const rows = db.prepare(`SELECT merchant_id AS merchantId, raw_text AS rawText, bank_type AS bankType, direction
      FROM transactions WHERE merchant_id IN (SELECT value FROM json_each(?)) AND raw_text <> ''
      ORDER BY date DESC, id DESC`)
    .all(JSON.stringify(merchants.map((m) => m.id))) as
    { merchantId: number; rawText: string; bankType: string; direction: Direction }[];
  // Keyed by lower case, so the newest spelling is the one kept.
  const names = new Map<number, Map<string, string>>();
  for (const { merchantId, ...row } of rows) {
    const { name } = cleanedFor({ ...row, merchantName: "" });
    const seen = names.get(merchantId) ?? new Map<string, string>();
    names.set(merchantId, seen);
    if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  }
  return new Map([...names].map(([id, seen]) => [id, [...seen.values()]]));
}

function toRow(
  db: Database, m: MerchantData, judge: ReturnType<typeof decider>, names: Map<number, string[]>,
): MerchantRow {
  const filed = new Set(db.prepare(`SELECT direction FROM transactions WHERE merchant_id = @id AND status = 'filed'
      UNION SELECT direction FROM filings WHERE merchant_id = @id AND teaches = 1`)
    .pluck().all({ id: m.id }) as Direction[]);
  const rules = m.directions.filter((d) => d.rule || filed.has(d.direction)).map((d) => {
    const { tx, cleaned } = sample(db, m, d.direction);
    const decision = judge(tx, cleaned);
    const file = decision.action === "file";
    return {
      direction: d.direction,
      state: file ? "auto" as const : "ask" as const,
      categoryId: d.rule ? d.rule.categoryId : file ? decision.categoryId : decision.suggestedCategoryId,
      treatment: d.rule?.treatment ?? (file ? decision.treatment : decision.suggestedTreatment ?? "normal"),
      used: d.used,
      explanation: decision.reason,
    };
  });
  return {
    id: m.id, name: m.name, kind: m.kind, alwaysAsk: m.alwaysAsk, aliases: names.get(m.id) ?? [], rules,
    txCount: m.txCount, lastSeen: m.lastSeen,
  };
}

export function merchantRows(db: Database, q?: string): MerchantRow[] {
  const judge = decider(db);
  const merchants = listMerchants(db, { q });
  const names = bankNames(db, merchants);
  return merchants.map((m) => toRow(db, m, judge, names));
}

export function merchantRow(db: Database, id: number): MerchantRow {
  const [m] = listMerchants(db, { id });
  if (!m) throw new RepoError("No such merchant.", "not_found");
  return toRow(db, m, decider(db), bankNames(db, [m]));
}

export function putRule(
  db: Database, id: number, direction: Direction,
  input: { categoryId: number | null; treatment: Treatment; updatePast?: boolean },
): MerchantRow {
  db.transaction(() => {
    getMerchant(db, id);
    let { categoryId, treatment } = input;
    if (treatment === "investment") {
      categoryId = db.prepare("SELECT id FROM categories WHERE system_key = 'investment'").pluck().get() as number;
    } else if (treatment === "normal") {
      if (categoryId === null) throw new RepoError("Choose a category.");
      const system = db.prepare("SELECT system_key FROM categories WHERE id = ?").pluck().get(categoryId);
      if (system === "investment") treatment = "investment";
      checkCategory(db, categoryId, direction, treatment);
    } else categoryId = null;
    applyRule(db, id, direction, { categoryId, treatment }, input.updatePast === true);
    fileRemaining(db, id, direction);
    matchDeposits(db);
  })();
  return merchantRow(db, id);
}

export function removeRule(db: Database, id: number, direction: Direction): MerchantRow {
  getMerchant(db, id);
  deleteRule(db, id, direction);
  return merchantRow(db, id);
}
