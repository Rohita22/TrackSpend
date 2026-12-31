import type { Account, Category } from "@/shared/types";

/** "OCBC", or "OCBC 0417" when there is more than one account at a bank. */
export function accountLabels(accounts: Account[]): Record<number, string> {
  return Object.fromEntries(accounts.map((a) => {
    const many = accounts.filter((b) => b.bank === a.bank).length > 1;
    return [a.id, many ? `${a.bank} ${a.last4}` : a.bank];
  }));
}

export const categoryMap = (categories: Category[] | null | undefined) =>
  new Map((categories ?? []).map((c) => [c.id, c]));
