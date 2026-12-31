import type { Treatment } from "@/shared/types";
import type { Database } from "../connection";

export const investmentCategoryId = (db: Database) =>
  db.prepare("SELECT id FROM categories WHERE system_key = 'investment'").pluck().get() as number;

/**
 * Category "Investment" and treatment `investment` go together. Fills in the one that follows from a change.
 * `change` holds only what the caller is setting; `current` is what is stored now.
 */
export function pairInvestment(
  db: Database,
  change: { categoryId?: number | null; treatment?: Treatment },
  current: { categoryId: number | null; treatment: Treatment } = { categoryId: null, treatment: "normal" },
): { categoryId: number | null; treatment: Treatment } {
  const inv = investmentCategoryId(db);
  let categoryId = change.categoryId === undefined ? current.categoryId : change.categoryId;
  let treatment = change.treatment ?? current.treatment;
  if (change.treatment === "investment") categoryId = inv;
  else if (change.categoryId === inv) treatment = "investment";
  else if (treatment === "investment" && categoryId !== inv) treatment = "normal"; // category changed away
  else if (categoryId === inv && treatment !== "investment") categoryId = null; // treatment changed away
  return { categoryId, treatment };
}
