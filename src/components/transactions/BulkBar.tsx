"use client";
import { useState } from "react";
import { Button, Dialog, Dropdown, Field, MultiCombobox, TREATMENT_NAMES } from "@/components/ui";
import { api, type BulkEdit } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import type { Category, Transaction } from "@/shared/types";
import { useNames } from "./EditForm";
import { categoryOption, Problem, useSave } from "./parts";

export function BulkBar({ ids, rows, categories, onClear }: {
  ids: number[]; rows: Transaction[]; categories: Category[]; onClear: () => void;
}) {
  const save = useSave();
  const [tagging, setTagging] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [done, setDone] = useState("");
  const names = useNames("tags");
  const apply = async (edit: Omit<BulkEdit, "ids">) => {
    setDone("");
    const ok = await save.run(() => api.bulkEdit({ ids, ...edit }));
    if (ok) setDone(`Changed ${plural(ids.length, "transaction")}.`);
    return ok;
  };
  const only = rows.every((r) => r.direction === "in") ? "income" : rows.every((r) => r.direction === "out") ? "spending" : null;
  return (
    <div role="region" aria-label="Selected transactions" className="sticky bottom-0 z-10 -mx-2 mt-3 border-t border-field bg-surface px-2 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <b>{ids.length} selected</b>
        <div className="w-44"><Dropdown<number> label="Category for selected" placeholder="Category" value={null} className="w-full"
          options={categories.filter((c) => !c.archived && (!only || c.kind === only || c.systemKey === "investment"))
            .map((c) => ({ ...categoryOption(c), hint: !only && c.kind === "income" ? "Money in" : undefined }))}
          onChange={(categoryId) => void apply({
            categoryId,
            treatment: categories.find((c) => c.id === categoryId)?.systemKey === "investment" ? "investment" : "normal",
          })} /></div>
        <Button onClick={() => { setTags([]); save.setError(null); setTagging(true); }}>Tags</Button>
        <div className="w-40"><Dropdown label="Treatment for selected" placeholder="Treatment" value={null} className="w-full"
          options={(["investment", "pass_through", "own_transfer", "payback"] as const).map((v) => ({
            value: v, label: TREATMENT_NAMES[v], disabled: v === "payback" && only !== "income",
          }))}
          onChange={(treatment) => void apply({ treatment })} /></div>
        <Button variant="quiet" onClick={onClear}>Clear</Button>
      </div>
      {!tagging && <Problem text={save.error} className="mt-2" />}
      <p role="status" className="mt-1 text-small text-ok empty:hidden">{done}</p>
      <Dialog open={tagging} onClose={() => setTagging(false)} size="small" title={`Add tags to ${plural(ids.length, "transaction")}`}
        footer={<>
          <Button variant="quiet" onClick={() => setTagging(false)}>Cancel</Button>
          <Button variant="primary" busy={save.busy} notReady={!tags.length}
            onClick={async () => { if (tags.length && await apply({ addTags: tags })) setTagging(false); }}>
            Add tags
          </Button>
        </>}>
        <Field label="Tags" htmlFor="bulk-tags">
          <MultiCombobox id="bulk-tags" label="Tags" value={tags} onChange={setTags}
            suggestions={names.suggestions} onSearch={names.onSearch} />
        </Field>
        <Problem text={save.error} className="mt-3" />
      </Dialog>
    </div>
  );
}
