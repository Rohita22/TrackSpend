"use client";
import { useState, type FormEvent } from "react";
import {
  AmountField, Button, Combobox, DateField, Dialog, Dropdown, Field, MultiCombobox, Segmented, TextField, today, toast,
} from "@/components/ui";
import { api } from "@/lib/client/api";
import type { Account, Category, Direction } from "@/shared/types";
import { useNames } from "./EditForm";
import { accountLabel, categoryOptions, Problem, useSave } from "./parts";

export function AddByHand({ accounts, categories, onClose }: { accounts: Account[]; categories: Category[]; onClose: () => void }) {
  const [direction, setDirection] = useState<Direction>("out");
  const [date, setDate] = useState(today);
  const [accountId, setAccountId] = useState((accounts.find((a) => a.currency === "SGD") ?? accounts[0])?.id ?? 0);
  const [merchantName, setMerchantName] = useState("");
  const [amountCents, setAmount] = useState<number | null>(null);
  const [categoryId, setCategory] = useState<number | null>(null);
  const [personName, setPerson] = useState("");
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const merchants = useNames("merchants");
  const people = useNames("people");
  const tagNames = useNames("tags");
  const save = useSave();
  const investment = categories.find((c) => c.id === categoryId)?.systemKey === "investment";
  const NEEDS = "Give a merchant, an amount above zero and a category.";
  const ready = merchantName.trim() && amountCents !== null && amountCents > 0 && categoryId !== null;

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return save.setError(NEEDS);
    const ok = await save.run(() => api.addTransaction({
      accountId, date, direction, amountCents: amountCents!, merchantName: merchantName.trim(), categoryId,
      treatment: investment ? "investment" : "normal", personName: personName.trim() || null, note: note.trim() || null, tags,
    }));
    if (ok) {
      toast(`Added ${merchantName.trim()}.`);
      onClose();
    }
  };

  return (
    <Dialog open onClose={onClose} title="Add by hand"
      footer={<>
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.busy} notReady={!ready} onClick={() => void submit()}>Add transaction</Button>
      </>}>
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
        <Segmented label="Direction" value={direction} className="md:col-span-2"
          onChange={(v) => { setDirection(v); setCategory(null); }}
          options={[{ value: "out", label: "Money out" }, { value: "in", label: "Money in" }]} />
        <Field label="Merchant or person" htmlFor="add-merchant">
          <Combobox id="add-merchant" label="Merchant or person" value={merchantName} onChange={setMerchantName}
            suggestions={merchants.suggestions} onSearch={merchants.onSearch} />
        </Field>
        <AmountField label={`Amount (${accounts.find((a) => a.id === accountId)?.currency ?? "SGD"})`} value={amountCents} onChange={setAmount} placeholder="0.00" />
        <Field label="Date" htmlFor="add-date">
          <DateField id="add-date" label="Date" value={date} onChange={setDate} className="w-full" />
        </Field>
        <Field label="Account" htmlFor="add-account">
          <Dropdown id="add-account" label="Account" value={accountId} onChange={setAccountId} className="w-full"
            options={accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))} />
        </Field>
        <Field label="Category" htmlFor="add-category">
          <Dropdown id="add-category" label="Category" placeholder="Choose a category" value={categoryId} onChange={setCategory}
            options={categoryOptions(categories, direction)} className="w-full" />
        </Field>
        <Field label="With or for" htmlFor="add-person">
          <Combobox id="add-person" label="With or for" value={personName} onChange={setPerson}
            suggestions={people.suggestions} onSearch={people.onSearch} />
        </Field>
        <TextField label="Note" value={note} onChange={setNote} />
        <Field label="Tags" htmlFor="add-tags">
          <MultiCombobox id="add-tags" label="Tags" value={tags} onChange={setTags}
            suggestions={tagNames.suggestions} onSearch={tagNames.onSearch} />
        </Field>
        <Problem text={ready && save.error === NEEDS ? null : save.error} className="md:col-span-2" />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
