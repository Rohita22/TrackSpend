"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Dialog, ErrorState, NEW_CATEGORY_SLOTS, Progress, Skeleton, toast } from "@/components/ui";
import { plural } from "@/lib/client/format";
import { canSave, canUndo, currentCard, isHandled, phase, progress, sessionImportIds } from "@/lib/client/reviewSession";
import { useReview } from "@/lib/client/useReview";
import { Card } from "./Card";
import { releaseFocus } from "./releaseFocus";
import { Summary } from "./Summary";

/** The review cards one by one, then the summary of the upload. */
export function ReviewFlow({ importId, importIds, summaryOnly, onClose }: {
  importId?: number;
  /** The imports the summary covers, besides those the handled cards came from. */
  importIds: number[];
  summaryOnly?: boolean;
  onClose: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [focusField, setFocusField] = useState<{ field: string } | null>(null);
  const [forced, setForced] = useState(!!summaryOnly);
  const { state, controller } = useReview({
    importId, colors: [...NEW_CATEGORY_SLOTS], active: true, within: body,
    onFocusField: (field) => setFocusField({ field }),
  });
  const card = currentCard(state);
  const view = phase(state);
  const showSummary = view !== "loading" && (forced || view === "summary" || view === "empty");

  // The imports seen in this pop-up stay in the summary even after the session reloads.
  const seen = useRef(new Set(importIds));
  sessionImportIds(state).forEach((id) => seen.current.add(id));
  const ids = [...seen.current].sort((a, b) => a - b);

  useEffect(() => {
    if (focusField) document.getElementById(`rv-${focusField.field}`)?.focus();
  }, [focusField]);

  // A control that went away with its card must not take the keys with it.
  useEffect(() => {
    if (document.activeElement === document.body) body.current?.closest("dialog")?.focus({ preventScroll: true });
  });

  const { newCategory } = state.draft ?? {};
  const close = useCallback(() => {
    if (newCategory) return controller.dispatch({ type: "cancelNewCategory" });
    const { left } = controller.getState();
    if (left && !forced) toast(`Saved. ${plural(left, "card")} left, continue any time.`);
    onClose();
  }, [controller, newCategory, forced, onClose]);

  if (view === "loading" || (state.categories.length === 0 && !state.error)) {
    return (
      <Dialog open onClose={onClose} size="large" title="Review">
        <div ref={body} aria-busy className="grid gap-3 py-4"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-40" /></div>
      </Dialog>
    );
  }
  if (state.categories.length === 0) {
    return (
      <Dialog open onClose={onClose} size="large" title="Review">
        <div ref={body}><ErrorState message={state.error} onRetry={() => void controller.load()} /></div>
      </Dialog>
    );
  }

  if (showSummary) {
    return (
      <Summary bodyRef={body} ids={ids} state={state} controller={controller} onClose={onClose}
        onCards={() => setForced(false)} />
    );
  }

  if (!card || !state.draft) return null;
  const { position, total } = progress(state);
  const handled = isHandled(state);
  const behind = state.index < state.past.length;
  const last = behind ? state.waiting.length === 0 && state.index === state.past.length - 1
    : state.waiting.length <= 1 || (state.left <= 1 && state.aside === 0);
  const ready = canSave(state);
  const run = controller.run;

  return (
    <Dialog open onClose={close} size="large" quietTitle escapeLeavesField title={`${position} of ${total}`}
      footer={
        <div className="contents" onMouseDown={releaseFocus}>
          <div className="mr-auto flex flex-wrap gap-x-5">
            <Button variant="quiet" kbd="←" disabled={state.index === 0} onClick={() => void run({ type: "back" })}>Back</Button>
            <Button variant="quiet" kbd="L" disabled={handled} onClick={() => void run({ type: "later" })}>Later</Button>
            <Button variant="quiet" kbd="K" disabled={handled} onClick={() => void run({ type: "skip" })}>Skip<span className="max-md:sr-only"> to Miscellaneous</span></Button>
            <Button variant="quiet" kbd="U" disabled={!canUndo(state)} onClick={() => void run({ type: "undo" })}>Undo</Button>
          </div>
          <Button variant="primary" kbd="Enter" notReady={!ready} onClick={() => void run({ type: "save" })}>
            {last ? "Save and finish" : "Save and next"}
          </Button>
        </div>
      }>
      <div ref={body} onMouseDown={releaseFocus}>
        <Progress value={state.done} max={total} label={`${state.done} of ${total} cards`} />
        <Card key={card.tx.id} state={state} controller={controller} />
        <p role="status" className="mt-2 min-h-5 text-small text-muted">
          {state.error ? <b className="text-warn">{state.error}</b> : state.message}
        </p>
      </div>
    </Dialog>
  );
}
