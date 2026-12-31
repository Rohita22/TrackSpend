"use client";

import { AmountField, Button, CategoryIcon, Dropdown, Icon, IconButton } from "@/components/ui";
import { money } from "@/lib/client/format";
import type { ReviewController } from "@/lib/client/reviewController";
import { currentCard, partCents, splitChoices, splitLeft, type ReviewState } from "@/lib/client/reviewSession";
import { formatCents } from "@/shared/money";

export function Split({ state, controller }: { state: ReviewState; controller: ReviewController }) {
  const splits = state.draft!.splits!;
  const left = splitLeft(state);
  const options = splitChoices(state).map((c) => ({ value: c.id, label: c.name, icon: <CategoryIcon category={c} size={24} /> }));
  return (
    <div>
      <h4 className="mb-2 font-semibold">Split {money(currentCard(state)!.tx.amountCents)}</h4>
      {splits.map((part, i) => (
        <div key={i} className="mb-2 flex items-center gap-2">
          <Dropdown label={`Category of part ${i + 1}`} placeholder="Pick a category" options={options} value={part.categoryId}
            enterOpens={false} className="min-w-0 flex-1"
            onChange={(categoryId) => controller.dispatch({ type: "splitCategory", part: i, categoryId })} />
          <AmountField label={`Amount of part ${i + 1}`} hideLabel value={partCents(part.amount)} className="w-28"
            onChange={(cents) => controller.dispatch({
              type: "splitAmount", part: i, amount: cents === null ? "" : formatCents(cents).replaceAll(",", ""),
            })} />
          {splits.length > 2 && <IconButton icon="close" label={`Remove part ${i + 1}`} onClick={() => controller.dispatch({ type: "removePart", part: i })} />}
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="link" onClick={() => controller.dispatch({ type: "addPart" })}>Add a part</Button>
        {left === 0
          ? <b className="text-ok"><Icon name="tick" className="mr-1.5" />Adds up exactly</b>
          : <b className="text-warn">{money(Math.abs(left))} {left < 0 ? "too much" : "left to place"}</b>}
      </div>
    </div>
  );
}
