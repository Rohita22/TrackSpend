import type { Database } from "../connection";

export class RepoError extends Error {
  override name = "RepoError";
  constructor(message: string, readonly code: "not_found" | "conflict" | "invalid" = "invalid") {
    super(message);
  }
}

/** `?,?,?` for an IN list. */
export const marks = (items: readonly unknown[]) => items.map(() => "?").join(",");

export const now = () => new Date().toISOString();

/** "UPDATE table SET ... WHERE id = ?" for the defined keys. Column names come from `columns`, never from input. */
export function updateById(
  db: Database,
  table: string,
  columns: Record<string, string>,
  id: number,
  patch: object,
  extra: Record<string, unknown> = {},
): void {
  const values: Record<string, unknown> = { ...extra };
  for (const [key, column] of Object.entries(columns)) {
    const v = (patch as Record<string, unknown>)[key];
    if (v !== undefined) values[column] = typeof v === "boolean" ? Number(v) : v;
  }
  const names = Object.keys(values);
  if (names.length === 0) return;
  const result = db
    .prepare(`UPDATE ${table} SET ${names.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
    .run(...names.map((c) => values[c]), id);
  if (result.changes === 0) throw new RepoError("Not found.", "not_found");
}
