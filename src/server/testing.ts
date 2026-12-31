/** Made-up data for the tests of this folder. */
import type { Database } from "@/db";
import { account, category, savedImport, tx } from "@/db/testing";
import { getTransaction, type NewTransaction } from "@/db/repo/transactions";
import type { TxFilter } from "@/shared/types";
import { fileNewTransactions } from "./filing";
import { queryTransactions, totals } from "./money";

export const shop = (name: string) => ({ bankType: "DEBIT PURCHASE", rawText: `DEBIT PURCHASE\nxx-0000 ${name}` });
export const person = (name: string, direction: "in" | "out" = "out") => ({
  direction,
  bankType: "FAST PAYMENT",
  rawText: `FAST PAYMENT\nvia PayNow-Mobile\n${direction === "out" ? "to" : "from"} ${name}`,
});

let batch = 0;

/** Inserts rows as one saved import and files them the way saving an import does. Returns their ids. */
export function arrive(db: Database, rows: Partial<NewTransaction>[]): number[] {
  const importId = savedImport(db, `batch-${++batch}`);
  const ids = rows.map((r) => tx(db, { importId, ...r }));
  fileNewTransactions(db, ids);
  return ids;
}

export const row = (db: Database, id: number) => getTransaction(db, id);
export const sum = (db: Database, filter: TxFilter) => totals(queryTransactions(db, filter)).countedCents;
export const cat = category;
export const ocbc = (db: Database) => account(db, "OCBC", "000111222");
export const dbs = (db: Database) => account(db, "DBS", "000333444");
