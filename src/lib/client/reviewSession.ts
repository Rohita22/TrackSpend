/**
 * The review pop-up as a pure reducer. The deck is the cards already handled (`past`, for Back) followed by the
 * server's waiting cards. Progress is kept by the server, so closing loses only the card on screen.
 */
import { toCents, formatCents, type Cents } from "@/shared/money";
import type { Category, FileInput, ReviewCard, ReviewQueue, Transaction, Treatment } from "@/shared/types";
import { assignKeys, cardCategories, type KeyMemory } from "./categoryKeys";
import { plural } from "./format";

export interface SplitPart { categoryId: number | null; amount: string }
export interface Link { expenseTxId: number; amountCents: Cents; availableCents: Cents }

export interface Draft {
  categoryId: number | null;
  /** Investment is chosen through its category; `fileInput` sets the treatment. */
  treatment: Exclude<Treatment, "investment">;
  personName: string;
  note: string;
  tags: string[];
  splits: SplitPart[] | null;
  links: Link[];
  paybackSearch: string;
  detailsOpen: boolean;
  moreOpen: boolean;
  newCategory: { name: string; color: string } | null;
}

/** `later`: set aside without an answer, so the row is still unreviewed. */
export interface Handled { card: ReviewCard; draft: Draft; skipped: boolean; later?: boolean }

export interface ReviewState {
  loaded: boolean;
  categories: Category[];
  keys: Record<number, string>;
  keyMemory: KeyMemory;
  /** Colour slots offered for a new category, from the design system. */
  colors: string[];
  past: Handled[];
  /**
   * What U would take back, oldest first. `before` is set for a correction: the answer the card had.
   * `later` is set for "Later", which the server never hears of.
   */
  log: { txId: number; before: Handled | null; later?: ReviewCard }[];
  /** Rows set aside in this round. One stays listed when another answer files it, so that undo sets it aside again. */
  later: number[];
  /** How many of those are still unreviewed. */
  aside: number;
  waiting: ReviewCard[];
  index: number;
  /** Answers still to give; one answer may file several of the waiting rows. */
  left: number;
  done: number;
  total: number;
  canUndo: boolean;
  draft: Draft | null;
  /** For the status line under the card. */
  message: string;
  error: string;
  /** 1 = the next card comes from the right, -1 = from the left. */
  motion: 1 | -1;
}

export type ReviewAction =
  | { type: "loaded"; queue: ReviewQueue; categories: Category[] }
  | { type: "categories"; categories: Category[] }
  | { type: "category"; id: number }
  | { type: "categoryKey"; key: string }
  | { type: "treatment"; treatment: "pass_through" | "own_transfer" | "payback" }
  | { type: "split" }
  | { type: "splitCategory"; part: number; categoryId: number | null }
  | { type: "splitAmount"; part: number; amount: string }
  | { type: "addPart" }
  | { type: "removePart"; part: number }
  | { type: "link"; expenseTxId: number; availableCents: Cents }
  | { type: "linkAmount"; expenseTxId: number; amountCents: Cents }
  | { type: "paybackSearch"; q: string }
  | { type: "unlinkAll" }
  | { type: "person"; name: string }
  | { type: "note"; note: string }
  | { type: "addTag"; name: string }
  | { type: "removeTag"; index: number }
  | { type: "tags"; tags: string[] }
  | { type: "details"; open?: boolean }
  | { type: "more" }
  | { type: "newCategory" }
  | { type: "newCategoryName"; name: string }
  | { type: "newCategoryColor"; color: string }
  | { type: "cancelNewCategory" }
  | { type: "categoryReady"; category: Category; existed: boolean }
  | { type: "back" }
  | { type: "filed"; queue: ReviewQueue; alsoFiled: Transaction[] }
  | { type: "refiled"; queue: ReviewQueue; alsoFiled: Transaction[] }
  | { type: "skipped"; queue: ReviewQueue }
  /** Set the card aside, or move past one that already is. */
  | { type: "later" }
  /** Takes back the last "Later". */
  | { type: "unlater" }
  /** "Do them now": the cards set aside are waiting again. */
  | { type: "resumeLater" }
  | { type: "undone"; queue: ReviewQueue }
  /** A skipped row chosen in the summary; saving it refiles it. */
  | { type: "reopen"; tx: Transaction }
  | { type: "failed"; message: string };

export function initialReview(colors: string[], keyMemory: KeyMemory = {}): ReviewState {
  return {
    loaded: false, categories: [], keys: {}, keyMemory, colors, past: [], log: [], later: [], aside: 0, waiting: [], index: 0, left: 0, done: 0, total: 0,
    canUndo: false, draft: null, message: "", error: "", motion: 1,
  };
}

/* ---------------------------------------------------------------- selectors */

export const currentCard = (s: ReviewState): ReviewCard | null =>
  s.index < s.past.length ? s.past[s.index]!.card : s.waiting[s.index - s.past.length] ?? null;

/** The card on screen was answered or skipped before: saving refiles it, and it cannot be skipped. */
export const isHandled = (s: ReviewState) => s.index < s.past.length && !s.past[s.index]!.later;

export const canUndo = (s: ReviewState) => s.canUndo || !!s.log.at(-1)?.later;

export type Phase = "loading" | "card" | "summary" | "empty";
export function phase(s: ReviewState): Phase {
  if (!s.loaded) return "loading";
  if (currentCard(s)) return "card";
  return s.total > 0 || s.past.length ? "summary" : "empty";
}

/** "12 of 31", and how far the progress bar is (0..1). */
export function progress(s: ReviewState): { position: number; total: number; fraction: number } {
  const back = Math.max(0, s.past.length - s.index);
  // A card set aside is passed, so the bar moves on; the total stays.
  const passed = s.done + s.aside;
  return {
    position: Math.max(1, Math.min(s.total, passed + 1 - back)),
    total: s.total,
    fraction: s.total ? Math.min(1, passed / s.total) : 0,
  };
}

/** Imports the handled cards came from, for the summary. */
export const sessionImportIds = (s: ReviewState) =>
  [...new Set(s.past.flatMap((h) => h.card.tx.importId ?? []))].sort((a, b) => a - b);

/** The category buttons of the card on screen, with their keys. */
export function cardChoices(s: ReviewState): { category: Category; key: string }[] {
  const card = currentCard(s);
  return card ? cardCategories(s.categories, card.tx.direction).map((c) => ({ category: c, key: s.keys[c.id] ?? "" })) : [];
}

/** Split parts may use these. */
export const splitChoices = (s: ReviewState) =>
  cardChoices(s).map((c) => c.category).filter((c) => c.systemKey !== "investment");

/** The amount typed for a split part, or null when it is not one. */
export function partCents(text: string): Cents | null {
  try {
    const cents = toCents(text);
    return cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}

/** Positive = still to place; negative = too much. */
export const splitLeft = (s: ReviewState): Cents =>
  (currentCard(s)?.tx.amountCents ?? 0)
  - (s.draft?.splits ?? []).reduce((sum, p) => sum + (partCents(p.amount) ?? 0), 0);

export const linkedCents = (d: Draft): Cents => d.links.reduce((sum, l) => sum + l.amountCents, 0);

export function canSave(s: ReviewState): boolean {
  const d = s.draft;
  if (!d || !currentCard(s) || d.newCategory) return false;
  if (d.splits) {
    return d.splits.every((p) => p.categoryId !== null && (partCents(p.amount) ?? 0) > 0) && splitLeft(s) === 0;
  }
  return d.categoryId !== null || d.treatment !== "normal";
}

/** What to send. Only call when `canSave`. */
export function fileInput(s: ReviewState): FileInput {
  const d = s.draft!;
  const plain = d.treatment === "normal" && !d.splits;
  const investment = plain && s.categories.find((c) => c.id === d.categoryId)?.systemKey === "investment";
  return {
    categoryId: plain ? d.categoryId : null,
    treatment: investment ? "investment" : d.treatment,
    personName: d.personName.trim() || null,
    note: d.note.trim() || null,
    tags: d.tags,
    splits: d.splits?.map((p) => ({ categoryId: p.categoryId!, amountCents: partCents(p.amount)! })) ?? [],
    paybackLinks: d.treatment === "payback"
      ? d.links.map(({ expenseTxId, amountCents }) => ({ expenseTxId, amountCents }))
      : [],
  };
}

export const freeColor = (s: ReviewState) => {
  const used = new Set(s.categories.map((c) => c.color));
  return s.colors.find((c) => !used.has(c)) ?? s.colors[s.categories.length % (s.colors.length || 1)] ?? "";
};

export const findByName = (s: ReviewState, name: string) => {
  const card = currentCard(s);
  const wanted = name.trim().toLowerCase();
  return card && cardCategories(s.categories, card.tx.direction).find((c) => c.name.toLowerCase() === wanted);
};

/* ------------------------------------------------------------------ drafts */

const plainAmount = (cents: Cents) => formatCents(cents).replaceAll(",", "");

function draftFor(card: ReviewCard, categories: Category[]): Draft {
  const { tx } = card;
  const investment = categories.find((c) => c.systemKey === "investment")?.id ?? null;
  // A payback is never pre-selected: only the user knows that money is being paid back.
  const suggested = card.suggestedTreatment === "payback" ? "normal" : card.suggestedTreatment ?? "normal";
  return {
    categoryId: suggested === "investment" ? investment
      : suggested === "normal" ? card.suggestedCategoryId : null,
    treatment: suggested === "investment" ? "normal" : suggested,
    personName: tx.personName ?? (tx.merchantKind === "person" ? tx.merchantName : ""),
    note: tx.note ?? "",
    tags: tx.tags.map((t) => t.name),
    splits: null, links: [], paybackSearch: "", detailsOpen: false, moreOpen: false, newCategory: null,
  };
}

/** A skipped card went to Miscellaneous, so that is what it shows when it is opened again. */
function inMisc(draft: Draft, card: ReviewCard, categories: Category[]): Draft {
  const misc = categories.find((c) => c.systemKey === (card.tx.direction === "out" ? "misc_out" : "misc_in"));
  return misc ? { ...draft, categoryId: misc.id, treatment: "normal", splits: null, links: [] } : draft;
}

/** Puts the screen on `index`, with that card's draft. */
function show(s: ReviewState, index: number): ReviewState {
  const next = { ...s, index, motion: (index < s.index ? -1 : 1) as 1 | -1, error: "" };
  const card = currentCard(next);
  const draft = index < next.past.length ? next.past[index]!.draft : card ? draftFor(card, next.categories) : null;
  return { ...next, draft: draft && { ...draft, detailsOpen: false, moreOpen: false, newCategory: null } };
}

function fromQueue(s: ReviewState, queue: ReviewQueue): ReviewState {
  const later = new Set(s.later);
  const waiting = queue.cards.filter((c) => !later.has(c.tx.id));
  return {
    ...s, waiting, aside: queue.cards.length - waiting.length,
    left: queue.left, done: queue.done, total: queue.total, canUndo: queue.canUndo,
  };
}

function withCategories(s: ReviewState, categories: Category[]): ReviewState {
  const { keys, memory } = assignKeys(categories, s.keyMemory);
  return { ...s, categories, keys, keyMemory: memory };
}

/** After a card was saved or skipped: remember it and move on. */
function advance(s: ReviewState, queue: ReviewQueue, skipped: boolean): ReviewState {
  const card = currentCard(s)!;
  const entry: Handled = { card, draft: skipped ? inMisc(s.draft!, card, s.categories) : s.draft!, skipped };
  const past = s.index < s.past.length
    ? s.past.map((h, i) => (i === s.index ? entry : h))
    : [...s.past, entry];
  const log = [...s.log, { txId: card.tx.id, before: isHandled(s) ? s.past[s.index]! : null }];
  const later = s.later.filter((id) => id !== card.tx.id);
  const next = fromQueue({ ...s, later, log }, queue);
  // Rows that came back to the queue are not "past" any more, and a row set aside is not once another answer filed it.
  const unreviewed = new Set(queue.cards.map((c) => c.tx.id));
  const kept = past.filter((h) => unreviewed.has(h.card.tx.id) === !!h.later);
  const to = next.waiting.length === 0 ? kept.length : kept.findIndex((h) => h.card.tx.id === card.tx.id) + 1;
  return show({ ...next, past: kept }, to);
}

function describe(s: ReviewState, alsoFiled: number): string {
  const d = s.draft!;
  const what = d.splits ? `split in ${d.splits.length}`
    : d.treatment === "payback" ? "Payback"
    : d.treatment === "pass_through" ? "Pass-through"
    : d.treatment === "own_transfer" ? "Own transfer"
    : s.categories.find((c) => c.id === d.categoryId)?.name ?? "filed";
  const more = alsoFiled ? ` ${plural(alsoFiled, "more", "more")} from this upload filed the same way.` : "";
  return `${currentCard(s)!.tx.merchantName}: ${what}.${more}`;
}

/* ----------------------------------------------------------------- reducer */

export function reviewReducer(s: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case "loaded": {
      // Loading again within a round, for example after a transfer was confirmed, keeps what was set aside.
      const unreviewed = new Set(action.queue.cards.map((c) => c.tx.id));
      const past = s.past.filter((h) => h.later && unreviewed.has(h.card.tx.id));
      const log = s.log.filter((l) => l.later && unreviewed.has(l.txId));
      const base = fromQueue({ ...withCategories(s, action.categories), loaded: true, past, log, message: "" }, action.queue);
      return show({ ...base, index: past.length }, past.length);
    }
    case "categories":
      return withCategories(s, action.categories);
    case "failed":
      return { ...s, error: action.message, loaded: true };
    case "filed":
      return { ...advance(s, action.queue, false), message: describe(s, action.alsoFiled.length) };
    case "refiled":
      return { ...advance(s, action.queue, false), message: describe(s, action.alsoFiled.length) };
    case "skipped":
      return {
        ...advance(s, action.queue, true),
        message: `${currentCard(s)!.tx.merchantName} went to Miscellaneous. Press U to bring it back.`,
      };
    case "later": {
      const card = currentCard(s);
      if (!card || !s.draft || isHandled(s)) return s;
      if (s.index < s.past.length) return { ...show(s, s.index + 1), message: "" };
      const id = card.tx.id;
      const past: Handled[] = [...s.past, { card, draft: s.draft, skipped: false, later: true }];
      const next = {
        ...s, past, later: [...s.later, id], aside: s.aside + 1,
        waiting: s.waiting.filter((c) => c.tx.id !== id), log: [...s.log, { txId: id, before: null, later: card }],
      };
      return {
        ...show(next, past.length), motion: 1,
        message: `${card.tx.merchantName} is set aside for later. Press U to bring it back.`,
      };
    }
    case "unlater": {
      const step = s.log.at(-1);
      if (!step?.later) return s;
      const card = s.past.find((h) => h.card.tx.id === step.txId)?.card ?? step.later;
      const past = s.past.filter((h) => h.card.tx.id !== step.txId);
      const next = {
        ...s, past, later: s.later.filter((id) => id !== step.txId), aside: Math.max(0, s.aside - 1),
        waiting: [card, ...s.waiting.filter((c) => c.tx.id !== step.txId)], log: s.log.slice(0, -1),
      };
      return { ...show(next, past.length), motion: -1, message: `Undone: ${card.tx.merchantName} is back.` };
    }
    case "resumeLater": {
      const past = s.past.filter((h) => !h.later);
      return { ...s, past, log: s.log.filter((l) => !l.later), later: [], aside: 0, index: past.length };
    }
    case "undone": {
      const later = new Set(s.later);
      // The rows the undo gave back; those set aside were unreviewed all along.
      const returnedCards = action.queue.cards.filter((c) => !later.has(c.tx.id));
      const back = new Set(returnedCards.map((c) => c.tx.id));
      const last = s.log.at(-1);
      // Taking back a correction leaves the card filed, so no handled card returns to the queue.
      if (last?.before && !s.past.some((h) => back.has(h.card.tx.id))) {
        const at = s.past.findIndex((h) => h.card.tx.id === last.txId);
        if (at >= 0) {
          const past = s.past.map((h, i) => (i === at ? last.before! : h));
          const next = fromQueue({ ...s, past, log: s.log.slice(0, -1) }, action.queue);
          return {
            ...show(next, at), motion: -1,
            message: `Undone: ${last.before.card.tx.merchantName} is as it was before.`,
          };
        }
      }
      const before = new Set(s.waiting.map((c) => c.tx.id));
      const lastHandled = [...s.past].reverse().find((h) => back.has(h.card.tx.id))?.card.tx.id;
      const first = lastHandled ?? returnedCards.find((c) => !before.has(c.tx.id))?.tx.id;
      const cards = [...action.queue.cards].sort((a, b) => Number(b.tx.id === first) - Number(a.tx.id === first));
      const past = s.past.filter((h) => !back.has(h.card.tx.id));
      const log = s.log.filter((l) => !back.has(l.txId));
      const next = fromQueue({ ...s, past, log }, { ...action.queue, cards });
      const returned = cards.find((c) => c.tx.id === first);
      return {
        ...show(next, past.length), motion: -1,
        message: returned ? `Undone: ${returned.tx.merchantName} is back.` : "Undone.",
      };
    }
    case "back":
      return s.index > 0 ? { ...show(s, s.index - 1), message: "" } : s;
    case "reopen": {
      const card: ReviewCard = {
        tx: action.tx, suggestedCategoryId: null, suggestedTreatment: null,
        reason: action.tx.reason ?? "",
      };
      const entry = { card, draft: inMisc(draftFor(card, s.categories), card, s.categories), skipped: true };
      const past = [...s.past.filter((h) => h.card.tx.id !== action.tx.id), entry];
      return { ...show({ ...s, past }, past.length - 1), message: "" };
    }
    default:
      return editDraft(s, action);
  }
}

function editDraft(s: ReviewState, action: ReviewAction): ReviewState {
  const d = s.draft;
  const card = currentCard(s);
  if (!d || !card) return s;
  const { amountCents, direction } = card.tx;
  const set = (patch: Partial<Draft>): ReviewState => ({ ...s, error: "", draft: { ...d, ...patch } });
  const choose = (id: number) => set({ categoryId: id, treatment: "normal", splits: null, links: [], newCategory: null });
  const setPart = (part: number, patch: Partial<SplitPart>) =>
    set({ splits: d.splits!.map((p, i) => (i === part ? { ...p, ...patch } : p)) });

  switch (action.type) {
    case "category":
      return cardChoices(s).some((c) => c.category.id === action.id) ? choose(action.id) : s;
    case "categoryKey": {
      const found = cardChoices(s).find((c) => c.key === action.key);
      return found ? choose(found.category.id) : s;
    }
    case "treatment": {
      if (action.treatment === "payback" && direction !== "in") return s;
      const treatment = d.treatment === action.treatment ? "normal" : action.treatment;
      return set({ treatment, links: [], ...(treatment === "normal" ? {} : { splits: null, categoryId: null }) });
    }
    case "split": {
      if (direction !== "out") return s;
      if (d.splits) return set({ splits: null });
      const first = splitChoices(s).some((c) => c.id === d.categoryId) ? d.categoryId : null;
      return set({
        treatment: "normal", links: [],
        splits: [{ categoryId: first, amount: plainAmount(amountCents) }, { categoryId: null, amount: "0.00" }],
      });
    }
    case "splitCategory":
      return d.splits ? setPart(action.part, { categoryId: action.categoryId }) : s;
    case "splitAmount": {
      if (!d.splits) return s;
      const next = setPart(action.part, { amount: action.amount });
      const typed = partCents(action.amount);
      // With two parts, the second takes what the first leaves.
      if (d.splits.length === 2 && action.part === 0 && typed !== null && typed <= amountCents) {
        next.draft!.splits![1] = { ...next.draft!.splits![1]!, amount: plainAmount(amountCents - typed) };
      }
      return next;
    }
    case "addPart":
      return d.splits
        ? set({ splits: [...d.splits, { categoryId: null, amount: plainAmount(Math.max(0, splitLeft(s))) }] })
        : s;
    case "removePart":
      return d.splits && d.splits.length > 2 ? set({ splits: d.splits.filter((_, i) => i !== action.part) }) : s;
    case "link": {
      if (d.treatment !== "payback") return s;
      if (d.links.some((l) => l.expenseTxId === action.expenseTxId)) {
        return set({ links: d.links.filter((l) => l.expenseTxId !== action.expenseTxId) });
      }
      const available = action.availableCents;
      const cents = Math.min(available, amountCents - linkedCents(d));
      return cents > 0
        ? set({ links: [...d.links, { expenseTxId: action.expenseTxId, amountCents: cents, availableCents: available }] })
        : s;
    }
    case "linkAmount": {
      const others = d.links.filter((l) => l.expenseTxId !== action.expenseTxId)
        .reduce((sum, l) => sum + l.amountCents, 0);
      return set({
        links: d.links.map((l) => (l.expenseTxId !== action.expenseTxId ? l : {
          ...l, amountCents: Math.max(1, Math.min(action.amountCents, l.availableCents, amountCents - others)),
        })),
      });
    }
    case "unlinkAll":
      return set({ links: [] });
    case "paybackSearch":
      return set({ paybackSearch: action.q });
    case "person":
      return set({ personName: action.name });
    case "note":
      return set({ note: action.note });
    case "addTag": {
      const name = action.name.trim();
      return !name || d.tags.some((t) => t.toLowerCase() === name.toLowerCase()) ? s : set({ tags: [...d.tags, name] });
    }
    case "tags":
      return set({ tags: action.tags });
    case "removeTag":
      return set({ tags: d.tags.filter((_, i) => i !== action.index) });
    case "details":
      return set({ detailsOpen: action.open ?? !d.detailsOpen });
    case "more":
      return set({ moreOpen: !d.moreOpen });
    case "newCategory":
      return set({ newCategory: { name: "", color: freeColor(s) } });
    case "newCategoryName":
      return d.newCategory ? set({ newCategory: { ...d.newCategory, name: action.name } }) : s;
    case "newCategoryColor":
      return d.newCategory ? set({ newCategory: { ...d.newCategory, color: action.color } }) : s;
    case "cancelNewCategory":
      return set({ newCategory: null });
    case "categoryReady": {
      const { category, existed } = action;
      const added = withCategories(s, [...s.categories.filter((c) => c.id !== category.id), category]);
      const key = added.keys[category.id];
      return {
        ...added, error: "",
        draft: { ...d, categoryId: category.id, treatment: "normal", splits: null, links: [], newCategory: null },
        message: existed ? `You already have ${category.name}, so that is selected.`
          : `${category.name} is ready and selected. ${key ? `Its key is ${key}.` : "There is no free key for it."}`,
      };
    }
    default:
      return s;
  }
}
