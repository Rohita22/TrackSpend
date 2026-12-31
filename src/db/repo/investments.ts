import Decimal from "decimal.js";
import type {
  DepositRow, DividendRow, FxRow, ImportPreview, InvestmentTable, ParsedTigerStatement, RebateRow, TradeRow,
} from "@/shared/types";
import type { Database } from "../connection";
import { RepoError, updateById } from "./util";

const TABLES: Record<InvestmentTable, { table: string; order: string; columns: Record<string, string> }> = {
  trades: {
    table: "trades", order: "traded_at, seq, id",
    columns: {
      tradedAt: "traded_at", usDate: "us_date", settleDate: "settle_date", ticker: "ticker", name: "name",
      side: "side", shares: "shares", price: "price", currency: "currency", amountCents: "amount_cents",
      commissionCents: "commission_cents", platformFeeCents: "platform_fee_cents",
      settlementFeeCents: "settlement_fee_cents", otherFeeCents: "other_fee_cents", gstCents: "gst_cents",
    },
  },
  deposits: {
    table: "inv_deposits", order: "date, seq, id",
    columns: { date: "date", currency: "currency", amountCents: "amount_cents" },
  },
  rebates: {
    table: "inv_rebates", order: "date, seq, id",
    columns: {
      date: "date", type: "type", currency: "currency", amountCents: "amount_cents", ticker: "ticker",
      suggestedTicker: "suggested_ticker",
    },
  },
  fx: {
    table: "inv_fx", order: "traded_at, seq, id",
    columns: {
      tradedAt: "traded_at", usDate: "us_date", sgdOutCents: "sgd_out_cents", usdInCents: "usd_in_cents",
      usdQuantity: "usd_quantity", rate: "rate",
    },
  },
  dividends: {
    table: "inv_dividends", order: "date, seq, id",
    columns: {
      date: "date", ticker: "ticker", currency: "currency", grossCents: "gross_cents", taxCents: "tax_cents",
      netCents: "net_cents",
    },
  },
};

export interface InvestmentRows {
  trades: TradeRow;
  deposits: DepositRow;
  rebates: RebateRow;
  fx: FxRow;
  dividends: DividendRow;
}

/** The printed values that identify a row across overlapping statements. */
const KEY_FIELDS: Record<InvestmentTable, string[]> = {
  trades: ["tradedAt", "ticker", "side", "shares", "price", "amountCents"],
  fx: ["tradedAt", "sgdOutCents", "usdInCents"],
  deposits: ["date", "currency", "amountCents"],
  rebates: ["date", "type", "currency", "amountCents"],
  dividends: ["date", "ticker", "currency", "grossCents", "taxCents", "netCents"],
};

function importKey(kind: InvestmentTable, fields: object): string {
  return JSON.stringify(KEY_FIELDS[kind].map((name) => {
    const v = (fields as Record<string, unknown>)[name];
    // "1.50" and "1.5" are the same quantity.
    return name === "shares" || name === "price" ? new Decimal(v as string).toString() : v;
  }));
}

/**
 * Inserts the given fields; `importId` null means added by hand. An imported row also keeps its values as
 * imported in `import_key`, which edits never change.
 */
export function insertInvestment(
  db: Database, kind: InvestmentTable, fields: object, importId: number | null = null,
): number {
  const { table, columns } = TABLES[kind];
  const values: Record<string, unknown> = {
    import_id: importId,
    seq: (fields as { seq?: number }).seq ?? null,
    import_key: importId === null ? null : importKey(kind, fields),
  };
  for (const [key, column] of Object.entries(columns)) {
    const v = (fields as Record<string, unknown>)[key];
    if (v !== undefined) values[column] = v;
  }
  const names = Object.keys(values);
  return Number(
    db.prepare(`INSERT INTO ${table} (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`)
      .run(...names.map((n) => values[n])).lastInsertRowid,
  );
}

/** An edit by the user; marks the row as edited so that undoing its import warns. */
export function updateInvestment(db: Database, kind: InvestmentTable, id: number, patch: object): void {
  const { table, columns } = TABLES[kind];
  updateById(db, table, columns, id, patch, { edited: 1 });
}

export function deleteInvestment(db: Database, kind: InvestmentTable, id: number): void {
  const result = db.prepare(`DELETE FROM ${TABLES[kind].table} WHERE id = ?`).run(id);
  if (result.changes === 0) throw new RepoError("Not found.", "not_found");
}

/** The statement's rows by table. Cash moves become deposits, withdrawals with a negative amount. */
function statementRows(s: ParsedTigerStatement): [InvestmentTable, { seq: number }[]][] {
  const deposits = s.cashMoves.map((m) => ({
    ...m, amountCents: m.kind === "withdrawal" ? -Math.abs(m.amountCents) : Math.abs(m.amountCents),
  }));
  return [["trades", s.trades], ["deposits", deposits], ["rebates", s.rebates], ["fx", s.fx], ["dividends", s.dividends]];
}

/** Rows already recorded from an earlier statement. Each recorded row can absorb one new row. */
export function findBrokerDuplicates(db: Database, s: ParsedTigerStatement): ImportPreview["brokerDuplicates"] {
  const out: ImportPreview["brokerDuplicates"] = [];
  for (const [kind, rows] of statementRows(s)) {
    const recorded = db.prepare(`SELECT id, import_key AS key FROM ${TABLES[kind].table}
        WHERE import_key IS NOT NULL ORDER BY id`).all() as { id: number; key: string }[];
    const byKey = new Map<string, number[]>();
    for (const r of recorded) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r.id]);
    for (const row of rows) {
      const existingId = byKey.get(importKey(kind, row))?.shift();
      if (existingId !== undefined) out.push({ table: kind, seq: row.seq, existingId });
    }
  }
  return out;
}

/** Adds the rows not recorded yet, remembers which existing ones this statement also covers, and returns those. */
export function insertTigerStatement(
  db: Database, importId: number, s: ParsedTigerStatement,
): ImportPreview["brokerDuplicates"] {
  return db.transaction(() => {
    const duplicates = findBrokerDuplicates(db, s); // before inserting, so repeats inside one statement are kept
    const match = db.prepare("INSERT OR IGNORE INTO import_matches (import_id, table_name, row_id) VALUES (?,?,?)");
    for (const d of duplicates) match.run(importId, TABLES[d.table].table, d.existingId);
    const skip = new Set(duplicates.map((d) => `${d.table} ${d.seq}`));
    for (const [kind, rows] of statementRows(s)) {
      for (const row of rows) if (!skip.has(`${kind} ${row.seq}`)) insertInvestment(db, kind, row, importId);
    }
    return duplicates;
  })();
}

export function listInvestments<K extends InvestmentTable>(db: Database, kind: K, id?: number): InvestmentRows[K][] {
  const { table, order, columns } = TABLES[kind];
  const select = Object.entries(columns).map(([key, column]) => `${column} AS ${key}`);
  const rows = db.prepare(`SELECT id, import_id AS importId, edited, ${select.join(", ")} FROM ${table}
      WHERE @id IS NULL OR id = @id ORDER BY ${order}`)
    .all({ id: id ?? null }) as (Record<string, unknown> & { id: number; edited: number })[];
  const matches = kind === "deposits"
    ? new Map(listDepositMatches(db).map((m) => [m.depositId, m]))
    : null;
  return rows.map((r) => {
    const row: Record<string, unknown> = { ...r, edited: r.edited === 1 };
    if (kind === "trades") {
      const t = r as unknown as TradeRow;
      const fees = t.commissionCents + t.platformFeeCents + t.settlementFeeCents + t.otherFeeCents + t.gstCents;
      row.totalFeesCents = fees;
      row.totalCostCents = t.side === "buy" ? t.amountCents + fees : t.amountCents - fees;
    }
    if (matches) {
      const m = matches.get(r.id);
      row.match = { status: m?.txId ? "matched" : "unmatched", txId: m?.txId ?? null, manual: m?.manual ?? false };
    }
    return row as unknown as InvestmentRows[K];
  });
}

/** For rebate tickers: what was traded on which US date. */
export const tradedTickers = (db: Database) =>
  db.prepare("SELECT DISTINCT us_date AS usDate, ticker FROM trades ORDER BY us_date, ticker").all() as
    { usDate: string; ticker: string }[];

export interface DepositMatch { depositId: number; txId: number | null; manual: boolean }

export function listDepositMatches(db: Database): DepositMatch[] {
  return (db.prepare("SELECT deposit_id AS depositId, tx_id AS txId, manual FROM deposit_matches").all() as
    { depositId: number; txId: number | null; manual: number }[]).map((r) => ({ ...r, manual: r.manual === 1 }));
}

/** txId null with manual = the user removed the match; automatic matching should leave that deposit alone. */
export function setDepositMatch(db: Database, depositId: number, txId: number | null, manual: boolean): void {
  try {
    db.prepare(`INSERT INTO deposit_matches (deposit_id, tx_id, manual) VALUES (?,?,?)
        ON CONFLICT(deposit_id) DO UPDATE SET tx_id = excluded.tx_id, manual = excluded.manual`)
      .run(depositId, txId, Number(manual));
  } catch (error) {
    throw new RepoError(`That match is not possible: ${(error as Error).message}`, "conflict");
  }
}
