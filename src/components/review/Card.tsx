"use client";

import { BankSlip, Button, CategoryButton, cx, Icon, Kbd } from "@/components/ui";
import { useAccounts } from "@/lib/client/queries";
import { dayLabel, flow, flowLabel } from "@/lib/client/format";
import type { ReviewController } from "@/lib/client/reviewController";
import { cardChoices, currentCard, isHandled, type ReviewState } from "@/lib/client/reviewSession";
import { accountLabels } from "../dashboard/labels";
import { Details } from "./Details";
import { NewCategory } from "./NewCategory";
import { Payback } from "./Payback";
import { Split } from "./Split";

export function Card({ state, controller }: { state: ReviewState; controller: ReviewController }) {
  const { tx, reason } = currentCard(state)!;
  const draft = state.draft!;
  const accounts = useAccounts().data;
  const account = accounts ? accountLabels(accounts)[tx.accountId] : undefined;
  const dispatch = controller.dispatch;
  const inward = tx.direction === "in";
  const busy = !!draft.splits || draft.treatment !== "normal";
  const filled = [draft.personName, draft.note, ...draft.tags].filter(Boolean).join(", ");
  const toggle = "inline-flex min-h-9 max-w-full items-center gap-2 rounded-md px-2 text-muted hover:bg-hover hover:text-ink";
  const treatments = [
    ["pass_through", "Pass-through", "P"],
    ["own_transfer", "Own transfer", "M"],
  ] as ["pass_through" | "own_transfer", string, string][];

  // Money in may be someone paying the user back. It is a choice among the categories, never made by the app.
  const person = tx.merchantKind === "person";
  const paidBack = inward && <PaidMeBack onClick={() => dispatch({ type: "treatment", treatment: "payback" })} />;

  return (
    <div className={cx("grid gap-x-8 gap-y-4 pt-5 lg:grid-cols-[300px_minmax(0,1fr)]",
      state.motion === 1 ? "motion-safe:animate-card-next" : "motion-safe:animate-card-back")}>
      <div className="min-w-0">
        <h3 className="text-title tracking-tight wrap-anywhere">{tx.merchantName}</h3>
        <p className="text-title font-semibold"><span className="sr-only">{flowLabel(tx.direction)} </span>{flow(tx.amountCents, tx.direction)}</p>
        <p className="text-muted">{dayLabel(tx.date)}{account && `, ${account}`}</p>
        {tx.rawText && <BankSlip text={tx.rawText} className="mt-3" />}
        <p className="mt-3 text-small text-muted">{isHandled(state) ? "Already filed." : reason}</p>
      </div>
      <div className="min-w-0">
        {draft.newCategory ? <NewCategory state={state} controller={controller} />
          : draft.splits ? <Split state={state} controller={controller} />
          : draft.treatment === "payback" ? <Payback state={state} controller={controller} />
          : draft.treatment !== "normal" ? (
            <p className="py-3">
              {draft.treatment === "pass_through"
                ? "This money only passes through you, so it counts as neither spending nor income."
                : "A transfer between your own accounts counts as neither spending nor income."}
            </p>
          ) : (
            <div role="group" aria-label="Category" className="grid grid-cols-2 gap-x-3 gap-y-0.5 md:grid-cols-3">
              {person && paidBack}
              {cardChoices(state).map(({ category, key }) => (
                <CategoryButton key={category.id} category={category} kbd={key || undefined} selected={draft.categoryId === category.id}
                  onClick={() => dispatch({ type: "category", id: category.id })} />
              ))}
              {!person && paidBack}
              <CategoryButton category="new" kbd="A" onClick={() => dispatch({ type: "newCategory" })} />
            </div>
          )}
        <div className="mt-2 flex flex-wrap gap-x-4">
          <button type="button" aria-expanded={draft.detailsOpen} onClick={() => dispatch({ type: "details" })} className={toggle}>
            <span className="truncate">{filled && !draft.detailsOpen ? `Details: ${filled}` : "Add details"}</span>
            <Icon name="chevron" />
          </button>
          <button type="button" aria-expanded={draft.moreOpen || busy} onClick={() => dispatch({ type: "more" })} className={toggle}>
            More
            <Icon name="chevron" />
          </button>
        </div>
        {(draft.moreOpen || busy) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {treatments.map(([treatment, label, key]) => (
              <Button key={treatment} kbd={key} aria-pressed={draft.treatment === treatment}
                className="aria-pressed:border-accent! aria-pressed:bg-selected"
                onClick={() => dispatch({ type: "treatment", treatment })}>{label}</Button>
            ))}
            {!inward && (
              <Button kbd="S" aria-pressed={!!draft.splits} className="aria-pressed:border-accent! aria-pressed:bg-selected"
                onClick={() => dispatch({ type: "split" })}>Split</Button>
            )}
          </div>
        )}
      </div>
      {draft.detailsOpen && <Details state={state} controller={controller} />}
    </div>
  );
}

/** Looks like a category tile, with a drawing of its own: a coin coming back. */
function PaidMeBack({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-enter-passes="" onClick={onClick}
      className="grid min-h-10.75 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.25 rounded-md px-2 py-1.25 text-left leading-tight hover:bg-hover">
      <span aria-hidden className="grid size-7 flex-none place-items-center rounded-sm"
        style={{ color: "var(--unreviewed)", background: "color-mix(in srgb, var(--unreviewed) var(--tint), var(--surface))" }}>
        <svg viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 5L4 9.500 9 14M4 9.500h10.500a5 5 0 0 1 0 10H11" />
        </svg>
      </span>
      <span>Paid me back</span>
      <Kbd>B</Kbd>
    </button>
  );
}
