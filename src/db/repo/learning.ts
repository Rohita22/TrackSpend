/** Rules and filings: what the app has learned. */
import type { Direction, IsoDate, MerchantKind, MerchantKnowledge, Treatment } from "@/shared/types";
import type { Database } from "../connection";
import { pairInvestment } from "./filing";

export interface Rule {
  merchantId: number;
  direction: Direction;
  categoryId: number | null;
  treatment: Treatment;
  setOn: IsoDate;
}

export interface FilingRow {
  transactionId: number;
  merchantId: number;
  direction: Direction;
  categoryId: number | null;
  treatment: Treatment;
  date: IsoDate;
  teaches: boolean;
}

const silence = (db: Database, merchantId: number, direction: Direction) =>
  db.prepare("UPDATE filings SET teaches = 0 WHERE merchant_id = ? AND direction = ?").run(merchantId, direction);

/** Older filings stop teaching. */
export function setRule(db: Database, rule: Rule): void {
  db.transaction(() => {
    const { categoryId, treatment } = pairInvestment(db, rule);
    db.prepare(`INSERT INTO rules (merchant_id, direction, category_id, treatment, set_on) VALUES (?,?,?,?,?)
        ON CONFLICT(merchant_id, direction) DO UPDATE SET
          category_id = excluded.category_id, treatment = excluded.treatment, set_on = excluded.set_on`)
      .run(rule.merchantId, rule.direction, categoryId, treatment, rule.setOn);
    silence(db, rule.merchantId, rule.direction);
  })();
}

export function deleteRule(db: Database, merchantId: number, direction: Direction): void {
  db.transaction(() => {
    db.prepare("DELETE FROM rules WHERE merchant_id = ? AND direction = ?").run(merchantId, direction);
    silence(db, merchantId, direction);
  })();
}

/** One filing per transaction: filing it again replaces the earlier one. `teaches: false` = "just this one". */
export function addFiling(db: Database, f: FilingRow): void {
  db.transaction(() => {
    const { categoryId, treatment } = pairInvestment(db, f);
    db.prepare("DELETE FROM filings WHERE transaction_id = ?").run(f.transactionId);
    db.prepare(`INSERT INTO filings (transaction_id, merchant_id, direction, category_id, treatment, date, teaches)
        VALUES (?,?,?,?,?,?,?)`)
      .run(f.transactionId, f.merchantId, f.direction, categoryId, treatment, f.date, Number(f.teaches));
  })();
}

interface Head { id: number; name: string; key: string; kind: MerchantKind; alwaysAsk: number }

function knowledge(db: Database, direction: Direction, where: string, id: number): MerchantKnowledge[] {
  const params = { direction, id };
  const heads = db.prepare(`SELECT m.id, m.name, m.kind, m.always_ask AS alwaysAsk,
      COALESCE((SELECT key FROM merchant_aliases WHERE merchant_id = m.id ORDER BY id LIMIT 1), '') AS key
      FROM merchants m WHERE ${where} ORDER BY m.id`).all(params) as Head[];
  const out = heads.map((h): MerchantKnowledge => ({
    merchantId: h.id, name: h.name, key: h.key, kind: h.kind, alwaysAsk: h.alwaysAsk === 1, rule: null, filings: [],
  }));
  const byId = new Map(out.map((m) => [m.merchantId, m]));
  const mine = `merchant_id IN (SELECT m.id FROM merchants m WHERE ${where})`;

  const rules = db.prepare(`SELECT merchant_id AS merchantId, category_id AS categoryId, treatment, set_on AS setOn
      FROM rules WHERE direction = @direction AND ${mine}`)
    .all(params) as { merchantId: number; categoryId: number | null; treatment: Treatment; setOn: IsoDate }[];
  for (const { merchantId, ...rule } of rules) byId.get(merchantId)!.rule = rule;

  const filings = db.prepare(`SELECT merchant_id AS merchantId, category_id AS categoryId, treatment, date
      FROM filings WHERE direction = @direction AND teaches = 1 AND ${mine}
      ORDER BY date, id`)
    .all(params) as { merchantId: number; categoryId: number | null; treatment: Treatment; date: IsoDate }[];
  for (const { merchantId, ...filing } of filings) byId.get(merchantId)!.filings.push(filing);
  return out;
}

export function getKnowledge(db: Database, merchantId: number, direction: Direction): MerchantKnowledge | null {
  return knowledge(db, direction, "m.id = @id", merchantId)[0] ?? null;
}

/** Every other merchant with a rule or teaching filings for this direction. */
export function listKnowledge(db: Database, direction: Direction, exceptMerchantId = 0): MerchantKnowledge[] {
  return knowledge(db, direction, `m.id <> @id AND m.id IN (
      SELECT merchant_id FROM rules WHERE direction = @direction
      UNION SELECT merchant_id FROM filings WHERE direction = @direction AND teaches = 1)`,
    exceptMerchantId);
}
