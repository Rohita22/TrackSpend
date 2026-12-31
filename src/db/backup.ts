import Sqlite from "better-sqlite3";
import {
  closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  readSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import type { BackupInfo } from "@/shared/types";
import { closeDb, defaultDbFile, getDb, migrate, type Database } from "./connection";
import { SCHEMA_VERSION } from "./migrations";

export class BackupError extends Error {
  override name = "BackupError";
}

type Reason = BackupInfo["reason"];
const NAME =
  /^tracker-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)(\d{3})Z-(before_import|manual|before_restore|before_migration|before_undo)(?:-(\d+))?\.db$/;
export const KEEP_BACKUPS = 20;

export function backupDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.TRACKSPEND_BACKUP_DIR || "backups");
}

function freeName(reason: Reason): string {
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  for (let n = 1; ; n++) {
    const name = `tracker-${stamp}-${reason}${n > 1 ? `-${n}` : ""}.db`;
    if (!existsSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ backupDir(), name))) return name;
  }
}

function info(name: string): BackupInfo | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const stat = lstatSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ backupDir(), name), { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  return {
    name,
    createdAt: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}.${m[7]}Z`,
    bytes: stat.size,
    reason: m[8] as Reason,
  };
}

/** Newest first. */
export function listBackups(): BackupInfo[] {
  if (!existsSync(/*turbopackIgnore: true*/ backupDir())) return [];
  const n = (name: string) => Number(NAME.exec(name)?.[9] ?? 1);
  return readdirSync(/*turbopackIgnore: true*/ backupDir())
    .map(info)
    .filter((b): b is BackupInfo => b !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || n(b.name) - n(a.name));
}

export function pruneBackups(keep: number = KEEP_BACKUPS): void {
  for (const old of listBackups().slice(keep)) rmSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ backupDir(), old.name), { force: true });
}

/** A consistent snapshot of the open database, safe under WAL. */
export function createBackup(reason: Reason, db: Database = getDb()): BackupInfo {
  mkdirSync(/*turbopackIgnore: true*/ backupDir(), { recursive: true });
  const name = freeName(reason);
  const file = path.join(/*turbopackIgnore: true*/ backupDir(), name);
  const partial = `${file}.partial`;
  rmSync(/*turbopackIgnore: true*/ partial, { force: true });
  try {
    db.prepare("VACUUM INTO ?").run(partial);
    renameSync(/*turbopackIgnore: true*/ partial, file);
  } finally {
    rmSync(/*turbopackIgnore: true*/ partial, { force: true });
  }
  pruneBackups(KEEP_BACKUPS);
  return info(name)!;
}

/** The whole database as one file, for the export button. */
export function exportDatabase(db: Database = getDb()): Uint8Array {
  mkdirSync(/*turbopackIgnore: true*/ backupDir(), { recursive: true });
  const dir = mkdtempSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ backupDir(), ".export-"));
  try {
    const file = path.join(/*turbopackIgnore: true*/ dir, "export.db");
    db.prepare("VACUUM INTO ?").run(file);
    return readFileSync(/*turbopackIgnore: true*/ file);
  } finally {
    rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
  }
}

/** The path of a backup given by name. Anything that is not a plain file in the backup folder is refused. */
function pathOf(name: string): string {
  if (name !== path.basename(name) || name.includes("\\") || name.startsWith(".")) {
    throw new BackupError("That is not the name of a backup.");
  }
  const file = path.join(/*turbopackIgnore: true*/ backupDir(), name);
  if (!lstatSync(/*turbopackIgnore: true*/ file, { throwIfNoEntry: false })?.isFile()) throw new BackupError("That backup does not exist.");
  return file;
}

function hasSqliteHeader(file: string): boolean {
  const head = Buffer.alloc(16);
  const fd = openSync(/*turbopackIgnore: true*/ file, "r");
  try {
    readSync(fd, head, 0, 16, 0);
  } finally {
    closeSync(fd);
  }
  return head.toString("latin1") === "SQLite format 3\0";
}

const schemaOf = (db: Database) =>
  JSON.stringify(
    db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all(),
  );

function expectedSchema(version: number): string {
  const db = new Sqlite(":memory:");
  try {
    migrate(db, version);
    return schemaOf(db);
  } finally {
    db.close();
  }
}

function assertIntact(db: Database): void {
  if (db.pragma("integrity_check", { simple: true }) !== "ok") throw new BackupError("The file is damaged.");
  if ((db.pragma("foreign_key_check") as unknown[]).length > 0) {
    throw new BackupError("The file is damaged: some records point at missing ones.");
  }
}

/** Validates a private copy and migrates it to the current schema. Throws BackupError when unusable. */
function prepareCopy(file: string): void {
  if (!hasSqliteHeader(file)) throw new BackupError("This is not a database file.");
  let db: Database | undefined;
  try {
    db = new Sqlite(file);
    db.pragma("trusted_schema = OFF");
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version > SCHEMA_VERSION) throw new BackupError("This backup was made by a newer version of the app.");
    if (version < 1 || schemaOf(db) !== expectedSchema(version)) {
      throw new BackupError("This database is not a Trackspend backup.");
    }
    assertIntact(db);
    if (version < SCHEMA_VERSION) {
      migrate(db);
      assertIntact(db);
    }
    db.pragma("journal_mode = DELETE"); // leave one self-contained file
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(`The file could not be read: ${(error as Error).message}`);
  } finally {
    db?.close();
  }
}

/** `source` is a backup name, or the bytes of an uploaded file. The original is never modified. */
function withCheckedCopy<T>(source: string | Uint8Array, workIn: string, use: (copy: string) => T): T {
  const from = typeof source === "string" ? pathOf(source) : null;
  mkdirSync(/*turbopackIgnore: true*/ workIn, { recursive: true });
  const dir = mkdtempSync(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ workIn, ".restore-"));
  try {
    const copy = path.join(/*turbopackIgnore: true*/ dir, "candidate.db");
    if (from) copyFileSync(/*turbopackIgnore: true*/ from, copy);
    else writeFileSync(/*turbopackIgnore: true*/ copy, source as Uint8Array);
    prepareCopy(copy);
    return use(copy);
  } finally {
    rmSync(/*turbopackIgnore: true*/ dir, { recursive: true, force: true });
  }
}

export function validateBackup(source: string | Uint8Array): { ok: true } | { ok: false; error: string } {
  try {
    mkdirSync(/*turbopackIgnore: true*/ backupDir(), { recursive: true });
    return withCheckedCopy(source, backupDir(), () => ({ ok: true as const }));
  } catch (error) {
    if (error instanceof BackupError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Keeps what is there now before it is replaced, even when it is too damaged to open. */
function safetyCopy(target: string): string {
  try {
    return createBackup("before_restore").name;
  } catch (error) {
    let healthy = false;
    try {
      healthy = getDb().pragma("quick_check", { simple: true }) === "ok";
    } catch {
      /* cannot be opened */
    }
    if (healthy || !existsSync(/*turbopackIgnore: true*/ target)) throw error;
    const name = freeName("before_restore");
    copyFileSync(/*turbopackIgnore: true*/ target, path.join(/*turbopackIgnore: true*/ backupDir(), name));
    if (existsSync(/*turbopackIgnore: true*/ `${target}-wal`)) copyFileSync(/*turbopackIgnore: true*/ `${target}-wal`, path.join(/*turbopackIgnore: true*/ backupDir(), `${name}-wal`));
    return name;
  }
}

/**
 * Replaces the live database. Synchronous on purpose, so no request can run in the middle of it.
 * Every step before the final rename leaves the current database untouched.
 */
export function restoreBackup(source: string | Uint8Array): { restored: true; safetyBackup: string } {
  const target = defaultDbFile();
  // The copy lives beside the database so the swap is a rename, and is made before pruning can remove the source.
  return withCheckedCopy(source, path.dirname(target), (copy) => {
    const safetyBackup = safetyCopy(target);
    const previous = `${target}.previous`;
    try {
      try {
        getDb().pragma("wal_checkpoint(TRUNCATE)");
      } catch {
        /* damaged database: the safety copy holds it */
      }
      closeDb();
      if (existsSync(/*turbopackIgnore: true*/ target)) copyFileSync(/*turbopackIgnore: true*/ target, previous);
      rmSync(/*turbopackIgnore: true*/ `${target}-wal`, { force: true });
      rmSync(/*turbopackIgnore: true*/ `${target}-shm`, { force: true });
      renameSync(/*turbopackIgnore: true*/ copy, target); // atomic: there is always a database at `target`
      try {
        getDb();
      } catch (error) {
        closeDb();
        rmSync(/*turbopackIgnore: true*/ `${target}-wal`, { force: true });
        rmSync(/*turbopackIgnore: true*/ `${target}-shm`, { force: true });
        if (existsSync(/*turbopackIgnore: true*/ previous)) renameSync(/*turbopackIgnore: true*/ previous, target);
        throw error;
      }
      return { restored: true as const, safetyBackup };
    } finally {
      rmSync(/*turbopackIgnore: true*/ previous, { force: true });
    }
  });
}
