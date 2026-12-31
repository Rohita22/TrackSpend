/** Made-up data for the tests of this folder. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach } from "vitest";
import type { ParsedStatement } from "@/shared/types";
import { closeDb, getDb, type Database } from "./connection";
import { findOrCreateAccount } from "./repo/accounts";
import { listCategories } from "./repo/categories";
import { createDraft, markSaved } from "./repo/imports";
import { findOrCreateMerchant } from "./repo/merchants";
import { insertTransaction, type NewTransaction } from "./repo/transactions";

export const folders = { root: "", data: "", backups: "" };

export function useTempDirs(): void {
  beforeEach(() => {
    folders.root = mkdtempSync(path.join(tmpdir(), "trackspend-db-"));
    folders.data = path.join(folders.root, "data");
    folders.backups = path.join(folders.root, "backups");
    process.env.TRACKSPEND_DATA_DIR = folders.data;
    process.env.TRACKSPEND_BACKUP_DIR = folders.backups;
  });
  afterEach(() => {
    closeDb();
    rmSync(folders.root, { recursive: true, force: true });
  });
}

export const account = (db: Database, bank = "OCBC", number = "000111222") =>
  findOrCreateAccount(db, { bank, name: `${bank} test`, accountNumber: number, currency: "SGD" });

export const category = (db: Database, name: string) => listCategories(db).find((c) => c.name === name)!.id;

export const merchant = (db: Database, name: string, kind: "business" | "person" = "business") =>
  findOrCreateMerchant(db, { name, key: name.toLowerCase(), kind }).id;

const statement: ParsedStatement = {
  type: "ocbc",
  warnings: [],
  accounts: [{
    bank: "OCBC", accountNumber: "000111222", accountName: "Test", currency: "SGD", periodStart: "2026-01-01",
    periodEnd: "2026-01-31", openingCents: 0, closingCents: 0, printedWithdrawalsCents: null,
    printedDepositsCents: null, rows: [],
  }],
};

export function savedImport(db: Database, hash: string): number {
  const id = createDraft(db, { type: "ocbc", fileName: `${hash}.pdf`, fileHash: hash, statement });
  markSaved(db, id, { overridden: false });
  return id;
}

export const tx = (db: Database, fields: Partial<NewTransaction> = {}) =>
  insertTransaction(db, {
    accountId: fields.accountId ?? account(db), date: "2026-01-10", direction: "out", amountCents: 3000, ...fields,
  });

/** Every row of every table, for comparing before and after. */
export function dump(db: Database = getDb()): Record<string, unknown[]> {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").pluck()
    .all() as string[];
  return Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]));
}
