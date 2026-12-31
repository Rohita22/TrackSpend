import type { MerchantKnowledge } from "../shared/types";

const THRESHOLD = 0.75;

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}

function score(a: string, b: string): number {
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 5) return 0;
  // A name cut off by the bank, or the same chain with a branch after it.
  if (long.startsWith(short)) return 0.9;
  return 1 - editDistance(a, b) / long.length;
}

/** The closest known name, only ever used as a suggestion. */
export function similarMerchant(
  key: string,
  others: MerchantKnowledge[],
): { match: MerchantKnowledge; score: number } | null {
  if (key.includes(":")) return null;
  let best: { match: MerchantKnowledge; score: number } | null = null;
  for (const match of others) {
    if (match.key.includes(":")) continue;
    const s = score(key, match.key);
    if (s >= THRESHOLD && (!best || s > best.score)) best = { match, score: s };
  }
  return best;
}
