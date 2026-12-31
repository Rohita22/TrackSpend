"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useHotkeys } from "@/components/ui/useHotkeys";
import { createReviewController, type ReviewOptions } from "./reviewController";
import { commandFor, focusOf, type FocusTarget } from "./reviewKeys";
import { currentCard, phase, type ReviewState } from "./reviewSession";

export interface UseReviewOptions extends Pick<ReviewOptions, "importId" | "colors"> {
  /** False keeps the keys and the loading off, for example while the upload step is on screen. */
  active: boolean;
  /** An element inside the dialog the keys belong to. */
  within: RefObject<Element | null>;
  /** Open the details and put the cursor in this field. */
  onFocusField: (field: "who" | "note" | "tags") => void;
}

const KEYS = ["Enter", "ArrowLeft", ..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** One review session while mounted. Escape belongs to the dialog; the keys run through `useHotkeys`. */
export function useReview(options: UseReviewOptions) {
  const [controller] = useState(() => createReviewController(options));
  const state: ReviewState = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });

  useEffect(() => {
    if (options.active) void controller.load();
  }, [controller, options.active]);

  const press = (event: KeyboardEvent) => {
    const now = controller.getState();
    const view = phase(now);
    const target = event.target instanceof Element ? event.target : null;
    let focus = focusOf(target as unknown as FocusTarget | null);
    // A suggestion list that did not use the key leaves it to the card.
    if (focus === "dropdown" && target?.tagName === "INPUT") focus = "field";
    const command = commandFor({ key: event.key }, {
      focus,
      view: view === "card" ? "card" : "summary",
      newCategoryOpen: !!now.draft?.newCategory,
      direction: currentCard(now)?.tx.direction ?? "out",
    });
    if (!command || command.type === "close" || command.type === "blur") return;
    if (command.type === "focus") {
      controller.dispatch({ type: "details", open: true });
      return latest.current.onFocusField(command.field);
    }
    if (command.type === "save" && focus !== "card") (target as HTMLElement | null)?.blur();
    // Leaving a field may have just added what was typed in it, so save after that has landed.
    void controller.run(command);
  };

  useHotkeys(Object.fromEntries(KEYS.map((key) => [key, press])), {
    enabled: options.active, within: options.within, enterInFields: true,
  });

  return { state, controller };
}
