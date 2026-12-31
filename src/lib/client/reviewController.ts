/**
 * Runs the review reducer against the API. Commands run one after another, so keys pressed while a card is being
 * saved apply to the card that follows. No React.
 */
import type { Transaction } from "@/shared/types";
import { api as defaultApi, errorMessage, type Api } from "./api";
import { browserKeyStore, type KeyStore } from "./categoryKeys";
import type { Command } from "./reviewKeys";
import {
  canSave, currentCard, fileInput, findByName, initialReview, isHandled, phase, reviewReducer,
  type ReviewAction, type ReviewState,
} from "./reviewSession";

/** Commands the reducer and server handle; "focus", "blur" and "close" belong to the screen. */
export type SessionCommand = Exclude<Command, { type: "focus" | "blur" | "close" }>;

export interface ReviewOptions {
  importId?: number;
  colors: string[];
  api?: Api;
  keyStore?: KeyStore;
}

export function createReviewController({ importId, colors, api = defaultApi, keyStore = browserKeyStore }: ReviewOptions) {
  let state = initialReview(colors, keyStore.load());
  const listeners = new Set<() => void>();
  let chain: Promise<void> = Promise.resolve();
  let waiting = 0;
  let last: SessionCommand["type"] | null = null;

  const dispatch = (action: ReviewAction) => {
    const next = reviewReducer(state, action);
    if (next === state) return;
    if (next.keyMemory !== state.keyMemory) keyStore.save(next.keyMemory);
    state = next;
    listeners.forEach((l) => l());
  };

  const enqueue = (job: () => void | Promise<void>): Promise<void> => {
    waiting++;
    chain = chain.then(async () => {
      try {
        await job();
      } catch (error) {
        dispatch({ type: "failed", message: errorMessage(error) });
        // The card may have been filed elsewhere, so look again.
        if ((error as { status?: number }).status === 409) await load(errorMessage(error));
      } finally {
        waiting--;
      }
    });
    return chain;
  };

  async function load(keepError?: string) {
    const [queue, categories] = await Promise.all([api.getReviewQueue(importId), api.listCategories()]);
    dispatch({ type: "loaded", queue, categories });
    if (keepError) dispatch({ type: "failed", message: keepError });
  }

  async function perform(command: SessionCommand) {
    const card = currentCard(state);
    switch (command.type) {
      case "undo": {
        if (state.log.at(-1)?.later) return dispatch({ type: "unlater" });
        if (!state.canUndo) return;
        dispatch({ type: "undone", queue: await api.undoReview(importId) });
        return;
      }
      case "back":
        return dispatch({ type: "back" });
      case "later":
        if (state.draft?.newCategory) return;
        return dispatch({ type: "later" });
      case "skip": {
        if (!card || isHandled(state) || state.draft?.newCategory) return;
        dispatch({ type: "skipped", queue: await api.skipCard(card.tx.id, importId) });
        return;
      }
      case "save": {
        if (!card || !state.draft) return;
        if (!canSave(state)) {
          return dispatch({
            type: "failed",
            message: state.draft.splits
              ? "The parts need a category each and must add up to the full amount."
              : "Pick a category first.",
          });
        }
        const handled = isHandled(state);
        const send = handled ? api.refileCard : api.fileCard;
        const { queue, alsoFiled } = await send(card.tx.id, fileInput(state), importId);
        dispatch({ type: handled ? "refiled" : "filed", queue, alsoFiled });
        return;
      }
      case "createCategory": {
        const wanted = state.draft?.newCategory;
        if (!card || !wanted) return;
        const name = wanted.name.trim();
        if (!name) return dispatch({ type: "failed", message: "Type a name first." });
        const existing = findByName(state, name);
        const category = existing ?? await api.createCategory({
          name, color: wanted.color, kind: card.tx.direction === "in" ? "income" : "spending",
        });
        return dispatch({ type: "categoryReady", category, existed: !!existing });
      }
      case "split":
        return dispatch({ type: "split" });
      default:
        return dispatch(command);
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Opening, or resuming after the pop-up was closed. */
    load: () => enqueue(() => load()),
    /** Draft edits; they take effect at once. */
    dispatch,
    /** A key or button command. */
    run(command: SessionCommand): Promise<void> {
      // A second Enter or K, with nothing chosen in between, would act on a card nobody has seen.
      const moves = (type: string | null) => type === "save" || type === "skip" || type === "later";
      if (waiting > 0 && moves(command.type) && moves(last)) return chain;
      last = command.type;
      return enqueue(() => (phase(state) === "loading" ? undefined : perform(command)));
    },
    /** "Do them now": brings back the cards set aside. */
    doLater(): Promise<void> {
      dispatch({ type: "resumeLater" });
      return enqueue(() => load());
    },
    reopen: (tx: Transaction) => dispatch({ type: "reopen", tx }),
    /** True while a request is under way. */
    busy: () => waiting > 0,
    /** Resolves when everything asked so far is done. */
    settled: () => chain,
  };
}

export type ReviewController = ReturnType<typeof createReviewController>;
