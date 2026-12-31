"use client";
import { useState } from "react";
import { AmountField, Button, Dropdown, Icon, IconButton } from "@/components/ui";
import { api } from "@/lib/client/api";
import { money } from "@/lib/client/format";
import type { Category, Transaction } from "@/shared/types";
import { categoryOptions, Problem, useSave } from "./parts";

interface Part { key: number; categoryId: number | null; amountCents: number | null; note: string | null }

interface Props { tx: Transaction; categories: Category[]; currency: string; onSaved: (text: string) => void }

/** One purchase shared over categories. The parts must add up to the cent. */
export function SplitEditor({ tx, categories, currency, onSaved }: Props) {
  const start = (): Part[] => tx.splits.length
    ? tx.splits.map((s, key) => ({ key, categoryId: s.categoryId, amountCents: s.amountCents, note: s.note }))
    : [{ key: 0, categoryId: tx.categoryId, amountCents: null, note: null },
      { key: 1, categoryId: null, amountCents: null, note: null }];
  const [parts, setParts] = useState<Part[] | null>(() => (tx.splits.length ? start() : null));
  const [dirty, setDirty] = useState(false);
  const save = useSave();

  if (!parts) {
    return <Button onClick={() => { setParts(start()); setDirty(true); }}>Split into parts</Button>;
  }
  const left = tx.amountCents - parts.reduce((sum, p) => sum + (p.amountCents ?? 0), 0);
  const ready = left === 0 && parts.length > 1 && parts.every((p) => p.categoryId !== null && (p.amountCents ?? 0) > 0);
  const change = (next: Part[]) => { setParts(next); setDirty(true); save.setError(null); };
  const update = (key: number, patch: Partial<Part>) => change(parts.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const submit = async () => {
    if (!ready) return save.setError("Give every part a category and an amount, adding up to the total.");
    const splits = parts.map((p) => ({ categoryId: p.categoryId!, amountCents: p.amountCents!, note: p.note }));
    if (await save.run(() => api.editTransaction(tx.id, { splits, treatment: "normal" }))) {
      setDirty(false);
      onSaved("Split saved.");
    }
  };
  const remove = async () => {
    if (!tx.splits.length) return setParts(null);
    const categoryId = tx.categoryId;
    if (await save.run(() => api.editTransaction(tx.id, { splits: [], scope: "once", ...(categoryId ? { categoryId } : {}) }))) {
      onSaved("Split removed.");
    }
  };

  return (
    <section aria-label="Split" className="space-y-2">
      <h3 className="font-semibold">Split</h3>
      {parts.map((part, i) => (
        <div key={part.key} className="flex items-start gap-2">
          <div className="min-w-0 flex-1"><Dropdown label={`Category of part ${i + 1}`} placeholder="Category" className="w-full"
            options={categoryOptions(categories, "out", part.categoryId, false)} value={part.categoryId}
            onChange={(categoryId) => update(part.key, { categoryId })} /></div>
          <AmountField hideLabel label={`Amount of part ${i + 1}`} value={part.amountCents} placeholder="0.00"
            onChange={(amountCents) => update(part.key, { amountCents })} className="w-24 flex-none" />
          <IconButton icon="close" label={`Remove part ${i + 1}`} disabled={parts.length <= 2}
            onClick={() => change(parts.filter((p) => p.key !== part.key))} />
        </div>
      ))}
      <p role="status" className={left === 0 ? "text-small text-ok" : "text-small text-warn"}>
        {left === 0 ? <><Icon name="tick" className="mr-1.5" />Adds up exactly</>
          : left > 0 ? `${money(left, currency)} left to place` : `${money(-left, currency)} too much`}
      </p>
      <Problem text={save.error} />
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="link" icon="plus"
          onClick={() => change([...parts, { key: Math.max(...parts.map((p) => p.key)) + 1, categoryId: null, amountCents: left > 0 ? left : null, note: null }])}>
          Add a part
        </Button>
        {dirty && <Button busy={save.busy} notReady={!ready} onClick={() => void submit()}>Save split</Button>}
        <Button variant="quiet" busy={save.busy} onClick={() => void remove()}>{tx.splits.length ? "Remove split" : "Cancel"}</Button>
      </div>
    </section>
  );
}
