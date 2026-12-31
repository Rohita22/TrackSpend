"use client";
/** The fields that are simply typed: merchant, person, note and tags, and for rows added by hand also the rest. */
import { useState, type FormEvent } from "react";
import {
  AmountField, Button, Combobox, DateField, Dropdown, Field, MultiCombobox, Segmented, TextField,
} from "@/components/ui";
import { api, type TransactionEdit } from "@/lib/client/api";
import { useSuggestions } from "@/lib/client/queries";
import type { Account, Direction, Transaction } from "@/shared/types";
import { accountLabel, Problem, useSave } from "./parts";

export function useNames(type: "people" | "tags" | "merchants") {
  const [search, setSearch] = useState("");
  const found = useSuggestions(type, search);
  return { suggestions: found.data?.map((s) => s.name) ?? [], onSearch: setSearch, found: found.data ?? [] };
}

const initial = (tx: Transaction) => ({
  merchantName: tx.merchantName, personName: tx.personName ?? "", note: tx.note ?? "", tags: tx.tags.map((t) => t.name),
  date: tx.date, direction: tx.direction as Direction, amountCents: tx.amountCents as number | null, accountId: tx.accountId,
});

export function EditForm({ tx, accounts, onSaved }: { tx: Transaction; accounts: Account[]; onSaved: () => void }) {
  const [draft, setDraft] = useState(() => initial(tx));
  const people = useNames("people");
  const tags = useNames("tags");
  const merchants = useNames("merchants");
  const save = useSave();
  const manual = tx.importId === null;
  const before = initial(tx);
  const changed = (key: keyof typeof before) => String(draft[key]) !== String(before[key]);
  const dirty = (Object.keys(before) as (keyof typeof before)[]).some(changed);
  const wrong = !draft.merchantName.trim() || (manual && (draft.amountCents === null || draft.amountCents <= 0));
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (wrong) return save.setError("Give a merchant and an amount above zero.");
    const edit: TransactionEdit = {};
    if (changed("merchantName")) edit.merchantName = draft.merchantName.trim();
    if (changed("personName")) edit.personName = draft.personName.trim() || null;
    if (changed("note")) edit.note = draft.note.trim() || null;
    if (changed("tags")) edit.tags = draft.tags;
    if (manual) {
      if (changed("date")) edit.date = draft.date;
      if (changed("direction")) edit.direction = draft.direction;
      if (changed("amountCents")) edit.amountCents = draft.amountCents!;
      if (changed("accountId")) edit.accountId = draft.accountId;
    }
    if (await save.run(() => api.editTransaction(tx.id, edit))) onSaved();
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-hairline pt-4">
      {manual && (
        <>
          <Segmented label="Direction" value={draft.direction} onChange={(v) => set("direction", v)}
            options={[{ value: "out", label: "Money out" }, { value: "in", label: "Money in" }]} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" htmlFor="edit-date">
              <DateField id="edit-date" label="Date" value={draft.date} onChange={(v) => set("date", v)} className="w-full" />
            </Field>
            <AmountField label={`Amount (${accounts.find((a) => a.id === draft.accountId)?.currency ?? "SGD"})`} value={draft.amountCents} onChange={(v) => set("amountCents", v)} />
          </div>
          <Field label="Account" htmlFor="edit-account">
            <Dropdown id="edit-account" label="Account" value={draft.accountId} onChange={(v) => set("accountId", v)}
              options={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))} className="w-full" />
          </Field>
        </>
      )}
      <Field label="Merchant" htmlFor="edit-merchant">
        <Combobox id="edit-merchant" label="Merchant" value={draft.merchantName} onChange={(v) => set("merchantName", v)}
          suggestions={merchants.suggestions} onSearch={merchants.onSearch} />
      </Field>
      <Field label="With or for" htmlFor="edit-person">
        <Combobox id="edit-person" label="With or for" value={draft.personName} onChange={(v) => set("personName", v)}
          suggestions={people.suggestions} onSearch={people.onSearch} />
      </Field>
      <TextField label="Note" value={draft.note} onChange={(v) => set("note", v)} maxLength={2000} />
      <Field label="Tags" htmlFor="edit-tags">
        <MultiCombobox id="edit-tags" label="Tags" value={draft.tags} onChange={(v) => set("tags", v)}
          suggestions={tags.suggestions} onSearch={tags.onSearch} />
      </Field>
      <Problem text={save.error} />
      {dirty && (
        <div className="flex gap-4">
          <Button type="submit" busy={save.busy}>Save changes</Button>
          <Button variant="quiet" onClick={() => { setDraft(before); save.setError(null); }}>Cancel</Button>
        </div>
      )}
    </form>
  );
}
