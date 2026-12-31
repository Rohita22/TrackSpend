import { createHash } from "node:crypto";
import type { Account } from "@/shared/types";
import type { Database } from "../connection";
import { RepoError } from "./util";

export function hashAccountNumber(bank: string, accountNumber: string): string {
  return createHash("sha256").update(bank + accountNumber.replace(/\D/g, "")).digest("hex");
}

/** The number is hashed here and never stored. The name is only used for a new account. */
export function findOrCreateAccount(
  db: Database,
  input: { bank: string; name: string; accountNumber: string; currency: string },
): number {
  const hash = hashAccountNumber(input.bank, input.accountNumber);
  return db.transaction(() => {
    const id = db.prepare("SELECT id FROM accounts WHERE number_hash = ? AND currency = ?").pluck()
      .get(hash, input.currency) as number | undefined;
    if (id !== undefined) return id;
    const last4 = input.accountNumber.replace(/\D/g, "").slice(-4);
    return Number(
      db.prepare("INSERT INTO accounts (bank, name, number_hash, last4, currency) VALUES (?,?,?,?,?)")
        .run(input.bank, input.name, hash, last4, input.currency).lastInsertRowid,
    );
  })();
}

const SELECT = `
  SELECT a.id, a.bank, a.name, a.last4, a.currency,
         p.closing_cents AS latestBalanceCents, p.period_end AS latestBalanceDate
  FROM accounts a
  LEFT JOIN statement_periods p ON p.id =
    (SELECT id FROM statement_periods WHERE account_id = a.id ORDER BY period_end DESC, id DESC LIMIT 1)`;

export function listAccounts(db: Database): Account[] {
  return db.prepare(`${SELECT} ORDER BY a.bank, a.id`).all() as Account[];
}

export function getAccount(db: Database, id: number): Account {
  const account = db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as Account | undefined;
  if (!account) throw new RepoError("No such account.", "not_found");
  return account;
}

export function renameAccount(db: Database, id: number, name: string): Account {
  if (!name.trim()) throw new RepoError("The name is empty.");
  db.prepare("UPDATE accounts SET name = ? WHERE id = ?").run(name.trim(), id);
  return getAccount(db, id);
}
