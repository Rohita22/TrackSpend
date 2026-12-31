/**
 * The keyboard key of each category, as in the mockup. A category never gets a different key later: adding,
 * renaming, archiving or merging others does not move it.
 */
import type { Category, Direction } from "@/shared/types";

/** Command keys of the review card: A new, B payback, K skip, L later, M own, N note, P pass, S split, T tags, U undo, W who. */
const RESERVED = "ABKLMNPSTUW";
const SPARE = "DEGHJOQRVYZ";
/** The seeded categories, ids 1 to 18 in the order of `src/db/migrations.ts`. */
const SEEDED = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "C", "I", "F", "X", "1", "2", "3", "4"];

export type KeyMemory = Record<string, string>;

/** `memory` holds keys handed out before; the returned copy includes any new ones. "" = no key left. */
export function assignKeys(categories: Category[], memory: KeyMemory = {}): { keys: Record<number, string>; memory: KeyMemory } {
  const keys: Record<number, string> = {};
  const next: KeyMemory = { ...memory };
  const used = new Set([...SEEDED, ...Object.values(memory)]);
  for (const category of [...categories].sort((a, b) => a.id - b.id)) {
    let key = SEEDED[category.id - 1] ?? next[category.id];
    // A key remembered from before it became a command is given up.
    if (!key || RESERVED.includes(key)) {
      delete next[category.id];
      const fromName = category.name.toUpperCase().replace(/[^A-Z]/g, "");
      key = [...fromName, ...SPARE].find((k) => !used.has(k) && !RESERVED.includes(k)) ?? "";
      if (key) next[category.id] = key;
    }
    used.add(key);
    keys[category.id] = key;
  }
  return { keys, memory: next };
}

export interface KeyStore {
  load(): KeyMemory;
  save(memory: KeyMemory): void;
}

const NAME = "trackspend.categoryKeys";

export const browserKeyStore: KeyStore = {
  load() {
    try {
      return JSON.parse(globalThis.localStorage.getItem(NAME) ?? "{}") as KeyMemory;
    } catch {
      return {};
    }
  },
  save(memory) {
    try {
      globalThis.localStorage.setItem(NAME, JSON.stringify(memory));
    } catch {
      // Without storage the keys are still the same as long as no category is renamed or merged.
    }
  },
};

/** The categories on a card, in their display order. */
export const cardCategories = (categories: Category[], direction: Direction) =>
  categories
    .filter((c) => !c.archived && c.kind === (direction === "in" ? "income" : "spending"))
    .sort((a, b) => Number(a.systemKey?.startsWith("misc") ?? false) - Number(b.systemKey?.startsWith("misc") ?? false)
      || a.sort - b.sort || a.id - b.id);
