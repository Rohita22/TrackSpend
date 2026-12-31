import type { Category, CategoryKind } from "@/shared/types";
import type { Database } from "../connection";
import { RepoError, updateById } from "./util";

const SELECT = "SELECT id, name, kind, color, sort, archived, system_key AS systemKey FROM categories";
type Row = Omit<Category, "archived"> & { archived: number };
const toCategory = (r: Row): Category => ({ ...r, archived: r.archived === 1 });

export function listCategories(db: Database, options: { includeArchived?: boolean } = {}): Category[] {
  const where = options.includeArchived === false ? "WHERE archived = 0" : "";
  return (db.prepare(`${SELECT} ${where} ORDER BY kind DESC, sort, id`).all() as Row[]).map(toCategory);
}

export function getCategory(db: Database, id: number): Category {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as Row | undefined;
  if (!row) throw new RepoError("No such category.", "not_found");
  return toCategory(row);
}

export type SystemCategoryIds = Record<NonNullable<Category["systemKey"]>, number>;

export function systemCategoryIds(db: Database): SystemCategoryIds {
  const rows = db.prepare("SELECT system_key AS k, id FROM categories WHERE system_key IS NOT NULL").all() as {
    k: string; id: number;
  }[];
  return Object.fromEntries(rows.map((r) => [r.k, r.id])) as SystemCategoryIds;
}

function nameTaken(db: Database, kind: CategoryKind, name: string, except = 0): void {
  if (db.prepare("SELECT 1 FROM categories WHERE kind = ? AND name = ? AND id <> ?").get(kind, name, except)) {
    throw new RepoError("There is already a category with that name.", "conflict");
  }
}

export function createCategory(db: Database, input: { name: string; kind: CategoryKind; color: string }): Category {
  const name = input.name.trim();
  if (!name) throw new RepoError("The name is empty.");
  nameTaken(db, input.kind, name);
  const id = db.prepare(`INSERT INTO categories (name, kind, color, sort)
      VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM categories))`)
    .run(name, input.kind, input.color).lastInsertRowid;
  return getCategory(db, Number(id));
}

export function updateCategory(
  db: Database, id: number, patch: { name?: string; color?: string; sort?: number; archived?: boolean },
): Category {
  return db.transaction(() => {
    const current = getCategory(db, id);
    const name = patch.name?.trim();
    if (name !== undefined) {
      if (!name) throw new RepoError("The name is empty.");
      nameTaken(db, current.kind, name, id);
    }
    if (patch.archived && current.systemKey) {
      throw new RepoError("The app files into this category itself, so it cannot be archived.", "conflict");
    }
    updateById(db, "categories", { name: "name", color: "color", sort: "sort", archived: "archived" }, id,
      { ...patch, name });
    return getCategory(db, id);
  })();
}

/** Moves transactions, splits, rules and filings to `intoId`, then removes `id`. */
export function mergeCategory(db: Database, id: number, intoId: number): Category {
  return db.transaction(() => {
    const from = getCategory(db, id);
    const into = getCategory(db, intoId);
    if (id === intoId) throw new RepoError("A category cannot be merged into itself.");
    if (from.systemKey) throw new RepoError("This category cannot be merged away.", "conflict");
    if (into.systemKey === "investment") throw new RepoError("Nothing can be merged into Investment.", "conflict");
    if (from.kind !== into.kind) throw new RepoError("Spending and income categories cannot be merged.", "conflict");
    for (const table of ["transactions", "splits", "rules", "filings"]) {
      db.prepare(`UPDATE ${table} SET category_id = ? WHERE category_id = ?`).run(intoId, id);
    }
    db.prepare("DELETE FROM undo_log").run(); // old entries could name the removed category
    db.prepare("DELETE FROM categories WHERE id = ?").run(id);
    return getCategory(db, intoId);
  })();
}
