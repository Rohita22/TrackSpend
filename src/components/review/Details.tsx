"use client";

import { useState } from "react";
import { Combobox, Field, MultiCombobox, TextField } from "@/components/ui";
import { useSuggestions } from "@/lib/client/queries";
import type { ReviewController } from "@/lib/client/reviewController";
import type { ReviewState } from "@/lib/client/reviewSession";

/** With or for, note and tags. The ids are what the W, N and T keys jump to. */
export function Details({ state, controller }: { state: ReviewState; controller: ReviewController }) {
  const draft = state.draft!;
  const [person, setPerson] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const people = useSuggestions("people", person ?? "").data?.map((p) => p.name) ?? [];
  const tags = useSuggestions("tags", tag ?? "").data?.map((t) => t.name) ?? [];
  return (
    <div className="grid gap-3 md:grid-cols-3 lg:col-span-2">
      <Field label="Who with or for" htmlFor="rv-who" kbd="W">
        <Combobox id="rv-who" label="Who with or for" placeholder="Optional" value={draft.personName} suggestions={people}
          onSearch={setPerson} onChange={(name) => controller.dispatch({ type: "person", name })} className="w-full" />
      </Field>
      <TextField id="rv-note" label="Note" kbd="N" placeholder="Optional" value={draft.note}
        onChange={(note) => controller.dispatch({ type: "note", note })} />
      <Field label="Tags" htmlFor="rv-tags" kbd="T">
        <MultiCombobox id="rv-tags" label="Tags" placeholder="Optional, such as JB trip" value={draft.tags} suggestions={tags}
          onSearch={setTag} onChange={(list) => controller.dispatch({ type: "tags", tags: list })} />
      </Field>
    </div>
  );
}
