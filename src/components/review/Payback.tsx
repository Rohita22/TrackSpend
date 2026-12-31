"use client";

import { AmountField, Button, CategoryIcon, Icon, SearchField, Skeleton } from "@/components/ui";
import { amount, dayLabel, money } from "@/lib/client/format";
import { usePaybackCandidates } from "@/lib/client/queries";
import type { ReviewController } from "@/lib/client/reviewController";
import { currentCard, linkedCents, type ReviewState } from "@/lib/client/reviewSession";
import { categoryMap } from "../dashboard/labels";

/** Which expense this money repays. The user links it; nothing is chosen by the app. */
export function Payback({ state, controller }: { state: ReviewState; controller: ReviewController }) {
  const { tx } = currentCard(state)!;
  const draft = state.draft!;
  const found = usePaybackCandidates(tx.id, draft.paybackSearch);
  const categories = categoryMap(state.categories);
  const left = tx.amountCents - linkedCents(draft);
  const later = () => {
    controller.dispatch({ type: "unlinkAll" });
    void controller.run({ type: "save" });
  };
  return (
    <div>
      <h4 className="mb-2 font-semibold">Which expense does this repay?</h4>
      {/* The server orders the list: this person first, then the days before the payback. Above the list, so that both ways out are in sight on a small screen. */}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {draft.links.length === 0 && <Button onClick={later}>I&rsquo;ll link it later</Button>}
        <Button variant="quiet" kbd="B" onClick={() => controller.dispatch({ type: "treatment", treatment: "payback" })}>
          Choose a category instead
        </Button>
      </div>
      <SearchField label="Search recent expenses" value={draft.paybackSearch} onChange={(q) => controller.dispatch({ type: "paybackSearch", q })} />
      <ul className="mt-1 max-h-60 overflow-y-auto">
        {found.loading && <li aria-busy className="py-2"><Skeleton className="h-8" /></li>}
        {found.error && <li className="py-2 text-warn">{found.error}</li>}
        {found.data?.length === 0 && <li className="py-2 text-muted">No expense matches.</li>}
        {found.data?.map(({ tx: expense, availableCents }) => {
          const link = draft.links.find((l) => l.expenseTxId === expense.id);
          const category = expense.categoryId === null ? null : categories.get(expense.categoryId) ?? null;
          return (
            <li key={expense.id} className="flex items-center gap-2">
              <button type="button" data-enter-passes="" aria-pressed={!!link}
                onClick={() => controller.dispatch({ type: "link", expenseTxId: expense.id, availableCents })}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover aria-pressed:bg-selected">
                <CategoryIcon category={category} treatment={expense.treatment} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{expense.merchantName}</span>
                  <span className="block text-small text-muted">{dayLabel(expense.date)}{category && `, ${category.name}`}</span>
                </span>
                <span className="font-medium">{amount(expense.amountCents)}</span>
              </button>
              {link && (
                <AmountField label={`Amount repaid for ${expense.merchantName}`} hideLabel value={link.amountCents} className="w-24"
                  onChange={(cents) => cents !== null && cents > 0 && controller.dispatch({ type: "linkAmount", expenseTxId: expense.id, amountCents: cents })} />
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-right">
        {left === 0
          ? <b className="text-ok"><Icon name="tick" className="mr-1.5" />Fully linked</b>
          : <b className="text-warn">{money(left)} not linked yet</b>}
      </p>
    </div>
  );
}
