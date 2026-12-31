"use client";

import { Button, CategoryIcon, ColorSwatches, NEW_CATEGORY_SLOTS, TextField } from "@/components/ui";
import type { ReviewController } from "@/lib/client/reviewController";
import type { ReviewState } from "@/lib/client/reviewSession";

export function NewCategory({ state, controller }: { state: ReviewState; controller: ReviewController }) {
  const { name, color } = state.draft!.newCategory!;
  const cancel = () => controller.dispatch({ type: "cancelNewCategory" });
  return (
    <div onKeyDown={(e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      cancel();
    }}>
      <h4 className="mb-3 font-semibold">New category</h4>
      <div className="flex items-end gap-3">
        <CategoryIcon category={{ id: 0, name: name.trim() || "?", color }} size={46} />
        <TextField label="Name of the new category" hideLabel placeholder="Name, such as Pets" maxLength={28} autoFocus value={name}
          onChange={(value) => controller.dispatch({ type: "newCategoryName", name: value })} className="flex-1" />
      </div>
      <div className="mt-4">
        <ColorSwatches colors={NEW_CATEGORY_SLOTS} value={color} onChange={(c) => controller.dispatch({ type: "newCategoryColor", color: c })} />
      </div>
      <div className="mt-4 flex justify-end gap-3">
        <Button variant="quiet" kbd="Esc" onClick={cancel}>Cancel</Button>
        <Button kbd="Enter" onClick={() => void controller.run({ type: "createCategory" })}>Create and select</Button>
      </div>
    </div>
  );
}
