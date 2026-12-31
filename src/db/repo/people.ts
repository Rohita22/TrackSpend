import type { Database } from "../connection";
import { RepoError } from "./util";

function findOrCreate(db: Database, table: "people" | "tags", name: string): number {
  const clean = name.trim();
  if (!clean) throw new RepoError("The name is empty.");
  db.prepare(`INSERT INTO ${table} (name) VALUES (?) ON CONFLICT(name) DO NOTHING`).run(clean);
  return db.prepare(`SELECT id FROM ${table} WHERE name = ?`).pluck().get(clean) as number;
}

export const findOrCreatePerson = (db: Database, name: string) => findOrCreate(db, "people", name);
export const findOrCreateTag = (db: Database, name: string) => findOrCreate(db, "tags", name);

/** Autocomplete. Names that start with `q` come first. */
export function suggest(
  db: Database, type: "people" | "tags" | "merchants", q: string, limit = 10,
): { id: number; name: string }[] {
  const table = type === "people" ? "people" : type === "tags" ? "tags" : "merchants";
  return db.prepare(`SELECT id, name FROM ${table} WHERE instr(lower(name), lower(@q)) > 0 OR @q = ''
      ORDER BY instr(lower(name), lower(@q)) <> 1, name COLLATE NOCASE LIMIT @limit`)
    .all({ q: q.trim(), limit }) as { id: number; name: string }[];
}
