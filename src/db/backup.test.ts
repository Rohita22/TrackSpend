import Sqlite from "better-sqlite3";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createBackup, exportDatabase, listBackups, pruneBackups, restoreBackup, validateBackup,
} from "./backup";
import { closeDb, defaultDbFile, getDb } from "./connection";
import { createCategory } from "./repo/categories";
import { insertInvestment, setDepositMatch } from "./repo/investments";
import { setSetting } from "./repo/settings";
import { setSplits, setTags } from "./repo/transactions";
import { category, dump, folders, merchant, savedImport, tx, useTempDirs } from "./testing";

useTempDirs();

function fill(): void {
  const db = getDb();
  const importId = savedImport(db, "hash-a");
  const id = tx(db, { importId, merchantId: merchant(db, "Sample Cafe") });
  setSplits(db, id, [{ categoryId: category(db, "Food & Drinks"), amountCents: 3000 }]);
  setTags(db, id, ["trip"]);
  setDepositMatch(db, insertInvestment(db, "deposits", { date: "2026-01-09", amountCents: 3000 }, null), id, true);
  setSetting(db, "queue", "1");
}

const change = () => createCategory(getDb(), { name: "Added later", kind: "spending", color: "#000000" });
const leftovers = () => [...readdirSync(folders.data), ...readdirSync(folders.backups)]
  .filter((f) => /^\.|previous|partial/.test(f));

describe("backup and restore", () => {
  it("restores identical data, from a name or from bytes", () => {
    fill();
    const before = dump();
    const bytes = exportDatabase();
    const backup = createBackup("manual");
    expect(backup).toMatchObject({ reason: "manual" });
    for (const source of [backup.name, bytes]) {
      change();
      const old = getDb();
      const result = restoreBackup(source);
      expect(old.open).toBe(false);
      expect(dump()).toEqual(before);
      expect(result.safetyBackup).toMatch(/before_restore/);
      // the safety copy holds what was there before
      expect(validateBackup(result.safetyBackup)).toEqual({ ok: true });
    }
    expect(leftovers()).toEqual([]);
  });

  it("refuses bad files and leaves the current data alone", () => {
    fill();
    const good = createBackup("manual");
    const goodBytes = readFileSync(path.join(folders.backups, good.name));
    const unrelated = path.join(folders.root, "other.db");
    const other = new Sqlite(unrelated);
    other.exec("CREATE TABLE things (a)");
    other.pragma("user_version = 1");
    other.close();
    const damaged = Buffer.from(goodBytes);
    damaged.fill(0xab, 4096, 4096 * 6);
    const variant = (name: string, sql: string) => {
      const file = path.join(folders.root, name);
      writeFileSync(file, goodBytes);
      const db = new Sqlite(file);
      db.pragma("foreign_keys = OFF");
      db.exec(sql);
      db.close();
      return readFileSync(file);
    };
    const bad: (Uint8Array | string)[] = [
      Buffer.from("not a database at all"),
      new Uint8Array(),
      readFileSync(unrelated),
      damaged,
      goodBytes.subarray(0, 8192),
      variant("newer.db", "PRAGMA user_version = 99"),
      variant("missing.db", "DROP TABLE settings"),
      variant("trigger.db", "CREATE TRIGGER extra AFTER INSERT ON tags BEGIN SELECT 1; END"),
      variant("orphan.db", "UPDATE transactions SET account_id = 999"),
      "../data/tracker.db",
      path.join(folders.backups, good.name),
      "nothing.db",
    ];
    change();
    const before = dump();
    const count = listBackups().length;
    bad.forEach((source, i) => {
      expect(validateBackup(source).ok, `case ${i}`).toBe(false);
      expect(() => restoreBackup(source), `case ${i}`).toThrow();
    });
    expect(dump()).toEqual(before);
    expect(listBackups()).toHaveLength(count);
    expect(leftovers()).toEqual([]);
  });

  it("keeps the last 20 with distinct names and can restore the oldest", () => {
    fill();
    const first = createBackup("manual").name;
    for (let i = 0; i < 19; i++) createBackup("before_import");
    expect(new Set(listBackups().map((b) => b.name)).size).toBe(20);
    expect(listBackups().at(-1)!.name).toBe(first);
    change();
    restoreBackup(first); // the safety copy pushes `first` out, after it has been read
    expect(listBackups()).toHaveLength(20);
    expect(existsSync(path.join(folders.backups, first))).toBe(false);
    pruneBackups(3);
    expect(listBackups()).toHaveLength(3);
  });

  it("restores over a damaged database", () => {
    fill();
    const backup = createBackup("manual");
    const before = dump();
    closeDb();
    writeFileSync(defaultDbFile(), "garbage".repeat(1000));
    restoreBackup(backup.name);
    expect(dump()).toEqual(before);
  });
});
