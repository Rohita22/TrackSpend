import type { CleanedMerchant, Direction, IsoDate, MerchantKind, Treatment } from "@/shared/types";
import type { Database } from "../connection";
import { RepoError, updateById } from "./util";

export interface Merchant {
  id: number;
  name: string;
  kind: MerchantKind;
  kindLocked: boolean;
  alwaysAsk: boolean;
}

/** What the Merchants page needs. The explanation and "auto"/"ask" state are the learning code's job. */
export interface MerchantData {
  id: number;
  name: string;
  kind: MerchantKind;
  alwaysAsk: boolean;
  aliases: string[];
  /** One entry per direction with a rule, a filing or a transaction. */
  directions: {
    direction: Direction;
    rule: { categoryId: number | null; treatment: Treatment; setOn: IsoDate } | null;
    /** Times it auto-filed something. */
    used: number;
  }[];
  txCount: number;
  lastSeen: IsoDate | null;
}

export function getMerchant(db: Database, id: number): Merchant {
  const r = db.prepare("SELECT id, name, kind, kind_locked, always_ask FROM merchants WHERE id = ?").get(id) as
    { id: number; name: string; kind: MerchantKind; kind_locked: number; always_ask: number } | undefined;
  if (!r) throw new RepoError("No such merchant.", "not_found");
  return { id: r.id, name: r.name, kind: r.kind, kindLocked: r.kind_locked === 1, alwaysAsk: r.always_ask === 1 };
}

export function findMerchantByKey(db: Database, key: string): Merchant | null {
  const id = db.prepare("SELECT merchant_id FROM merchant_aliases WHERE key = ?").pluck().get(key) as
    number | undefined;
  return id === undefined ? null : getMerchant(db, id);
}

type Named = Pick<CleanedMerchant, "name" | "key" | "kind"> & { paymentType?: string };

function createMerchant(db: Database, key: string, { name, kind }: Named): Merchant {
  const id = Number(db.prepare("INSERT INTO merchants (name, kind) VALUES (?, ?)").run(name, kind).lastInsertRowid);
  db.prepare("INSERT INTO merchant_aliases (key, merchant_id) VALUES (?, ?)").run(key, id);
  return getMerchant(db, id);
}

/**
 * The key a person and a shop of one name are kept apart under, or null when `found` will do. A merchant whose
 * kind the user set is theirs, and so is one that other names were merged into.
 */
function apartKey(db: Database, found: Merchant, cleaned: Named): string | null {
  if (found.kindLocked) return null;
  if (cleaned.kind === "person" && found.kind !== "person") return `person:${cleaned.key}`;
  // Only for bank rows: a name typed by hand means the merchant that has it.
  const shopRow = cleaned.kind === "business" && cleaned.paymentType !== undefined && cleaned.paymentType !== "Manual";
  if (shopRow && found.kind === "person") {
    const names = db.prepare("SELECT COUNT(*) FROM merchant_aliases WHERE merchant_id = ?").pluck().get(found.id);
    if (names === 1) return `shop:${cleaned.key}`;
  }
  return null;
}

/** Looks the key up among the aliases, so merged names land on the merchant they were merged into. */
export function findOrCreateMerchant(db: Database, cleaned: Named): Merchant {
  return db.transaction(() => {
    const found = findMerchantByKey(db, cleaned.key);
    if (!found) return createMerchant(db, cleaned.key, cleaned);
    const apart = apartKey(db, found, cleaned);
    return apart === null ? found : findMerchantByKey(db, apart) ?? createMerchant(db, apart, cleaned);
  })();
}

/** Setting `kind` locks it: the user's correction stays. */
export function updateMerchant(
  db: Database, id: number, patch: { name?: string; kind?: MerchantKind; alwaysAsk?: boolean },
): Merchant {
  const name = patch.name?.trim();
  if (name === "") throw new RepoError("The name is empty.");
  updateById(db, "merchants", { name: "name", kind: "kind", alwaysAsk: "always_ask" }, id, { ...patch, name },
    patch.kind ? { kind_locked: 1 } : {});
  return getMerchant(db, id);
}

/**
 * Moves aliases, transactions, filings and rules to `intoId` and removes `id`. Where both have a rule for a
 * direction, the one of `intoId` stays.
 */
export function mergeMerchants(db: Database, id: number, intoId: number): Merchant {
  return db.transaction(() => {
    if (id === intoId) throw new RepoError("A merchant cannot be merged into itself.");
    const from = getMerchant(db, id);
    const into = getMerchant(db, intoId);
    db.prepare("UPDATE OR IGNORE rules SET merchant_id = ? WHERE merchant_id = ?").run(intoId, id);
    for (const table of ["merchant_aliases", "transactions", "filings"]) {
      db.prepare(`UPDATE ${table} SET merchant_id = ? WHERE merchant_id = ?`).run(intoId, id);
    }
    // A person is never auto-filed, so merging one in keeps that unless the user has set the kind.
    const kind = from.kind === "person" && !into.kindLocked ? "person" : into.kind;
    db.prepare("UPDATE merchants SET kind = ?, always_ask = ? WHERE id = ?")
      .run(kind, Number(into.alwaysAsk || from.alwaysAsk), intoId);
    db.prepare("DELETE FROM undo_log").run(); // old entries could name the removed merchant
    db.prepare("DELETE FROM merchants WHERE id = ?").run(id); // cascades any rule that was not moved
    return getMerchant(db, intoId);
  })();
}

export function listMerchants(db: Database, options: { q?: string; id?: number } = {}): MerchantData[] {
  const params = { q: options.q?.trim() ?? "", id: options.id ?? null };
  const WHERE = `WHERE (@id IS NULL OR m.id = @id) AND (@q = '' OR instr(lower(m.name), lower(@q)) > 0 OR EXISTS
      (SELECT 1 FROM merchant_aliases a WHERE a.merchant_id = m.id AND instr(lower(a.key), lower(@q)) > 0))`;
  const rows = db.prepare(`SELECT m.id, m.name, m.kind, m.always_ask AS alwaysAsk, COUNT(t.id) AS txCount,
      MAX(t.date) AS lastSeen FROM merchants m LEFT JOIN transactions t ON t.merchant_id = m.id ${WHERE}
      GROUP BY m.id ORDER BY m.name COLLATE NOCASE, m.id`)
    .all(params) as (Omit<MerchantData, "aliases" | "directions" | "alwaysAsk"> & { alwaysAsk: number })[];
  const out = rows.map((r): MerchantData => ({ ...r, alwaysAsk: r.alwaysAsk === 1, aliases: [], directions: [] }));
  const byId = new Map(out.map((m) => [m.id, m]));
  const mine = `IN (SELECT m.id FROM merchants m ${WHERE})`;

  const aliases = db.prepare(`SELECT merchant_id AS merchantId, key FROM merchant_aliases
      WHERE merchant_id ${mine} ORDER BY id`).all(params) as { merchantId: number; key: string }[];
  for (const a of aliases) byId.get(a.merchantId)!.aliases.push(a.key);

  const directions = db.prepare(`SELECT d.merchant_id AS merchantId, d.direction, r.category_id AS categoryId,
        r.treatment, r.set_on AS setOn,
        (SELECT COUNT(*) FROM transactions t WHERE t.merchant_id = d.merchant_id AND t.direction = d.direction
           AND t.filed_by = 'auto') AS used
      FROM (SELECT merchant_id, direction FROM rules UNION SELECT merchant_id, direction FROM filings
            UNION SELECT merchant_id, direction FROM transactions WHERE merchant_id IS NOT NULL) d
      LEFT JOIN rules r ON r.merchant_id = d.merchant_id AND r.direction = d.direction
      WHERE d.merchant_id ${mine} ORDER BY d.direction DESC`)
    .all(params) as {
      merchantId: number; direction: Direction; categoryId: number | null; treatment: Treatment | null;
      setOn: IsoDate | null; used: number;
    }[];
  for (const d of directions) {
    byId.get(d.merchantId)!.directions.push({
      direction: d.direction,
      used: d.used,
      rule: d.setOn ? { categoryId: d.categoryId, treatment: d.treatment!, setOn: d.setOn } : null,
    });
  }
  return out;
}
