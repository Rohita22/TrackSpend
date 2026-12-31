import Sqlite from "better-sqlite3";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createBackup } from "./backup";
import { MIGRATIONS, SCHEMA_VERSION } from "./migrations";

export type Database = Sqlite.Database;

export function defaultDbFile(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.TRACKSPEND_DATA_DIR || "data", "tracker.db");
}

/** Runs the missing migrations up to `target`, each in its own transaction. */
export function migrate(db: Database, target: number = SCHEMA_VERSION): void {
  const version = () => db.pragma("user_version", { simple: true }) as number;
  if (version() > SCHEMA_VERSION) throw new Error("This database was made by a newer version of the app.");
  for (let v = version(); v < target; v++) {
    db.transaction(() => {
      if (version() !== v) return; // another process got there first
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    }).immediate();
  }
}

export function openDb(file: string = defaultDbFile()): Database {
  if (file !== ":memory:") mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  const db = new Sqlite(file);
  try {
    db.pragma("busy_timeout = 5000");
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    const from = db.pragma("user_version", { simple: true }) as number;
    if (from > 0 && from < SCHEMA_VERSION) createBackup("before_migration", db);
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

interface Shared { db: Database; file: string; ino: number }
// On globalThis so that a dev hot reload, which re-evaluates this module, keeps the one connection.
const holder = globalThis as typeof globalThis & { __trackspendDb?: Shared };

const inode = (file: string) => statSync(/*turbopackIgnore: true*/ file, { throwIfNoEntry: false })?.ino ?? -1;

/** The shared connection. Do not keep the result across a restore; call this again. */
export function getDb(): Database {
  const file = defaultDbFile();
  const shared = holder.__trackspendDb;
  if (shared && shared.db.open && shared.file === file && shared.ino === inode(file)) return shared.db;
  closeDb();
  const db = openDb(file);
  holder.__trackspendDb = { db, file, ino: inode(file) };
  return db;
}

export function closeDb(): void {
  const shared = holder.__trackspendDb;
  holder.__trackspendDb = undefined;
  if (shared?.db.open) shared.db.close();
}
