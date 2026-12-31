"use client";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Button, Dialog, Dropdown, Field, Segmented, SidePanel, Switch, TextField, toast,
} from "@/components/ui";
import { categoryOptions, Problem, useSave } from "@/components/transactions/parts";
import { api } from "@/lib/client/api";
import { plural } from "@/lib/client/format";
import { transactionsHref } from "@/lib/client/urlState";
import { useLoad } from "@/lib/client/useLoad";
import type { Category, Direction, MerchantKind, MerchantRow } from "@/shared/types";

interface Props {
  merchant: MerchantRow; merchants: MerchantRow[]; categories: Category[];
  onClose: () => void; onMerged: (id: number) => void;
}

const KIND_WORD = { person: "person", business: "shop", system: "bank" };

/** The name, with what it is when a shop and a person share it. */
export function merchantLabel(m: MerchantRow, all: MerchantRow[]): string {
  const shared = all.some((x) => x.id !== m.id && x.name.toLowerCase() === m.name.toLowerCase());
  return shared ? `${m.name} (${KIND_WORD[m.kind]})` : m.name;
}

export function MerchantPanel({ merchant: m, merchants, categories, onClose, onMerged }: Props) {
  const [name, setName] = useState(m.name);
  const [mergeId, setMergeId] = useState<number | null>(null);
  const save = useSave();
  const merge = useSave();
  const into = merchants.find((x) => x.id === mergeId);

  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || name.trim() === m.name) return;
    if (await save.run(() => api.editMerchant(m.id, { name: name.trim() }))) toast("Renamed.");
  };

  return (
    <SidePanel open onClose={onClose} title={m.name} subtitle={plural(m.txCount, "transaction")}>
      <div className="space-y-5">
        <form onSubmit={rename} className="space-y-2">
          <TextField label="Name" value={name} onChange={setName} maxLength={200} />
          {name.trim() !== m.name && name.trim() !== "" && <Button type="submit" busy={save.busy}>Rename</Button>}
        </form>
        <div>
          <p className="mb-1 text-small text-muted">Kind</p>
          <Segmented<MerchantKind> label="Kind" value={m.kind}
            options={[{ value: "person", label: "Person" }, { value: "business", label: "Business" }, { value: "system", label: "Bank" }]}
            onChange={(kind) => void save.run(() => api.editMerchant(m.id, { kind }))} />
        </div>
        <Problem text={save.error} />
        {m.aliases.some((alias) => alias.trim().toLowerCase() !== m.name.trim().toLowerCase()) && (
          <div>
            <p className="text-small text-muted">Names the bank uses</p>
            {m.aliases.map((alias) => <p key={alias} className="wrap-anywhere">{alias}</p>)}
          </div>
        )}

        {m.kind === "person" ? <p className="border-t border-hairline pt-4">Always asked. You choose the category each time.</p> : (
          <>
            {m.kind === "business" && (
              <Switch checked={m.alwaysAsk} label="Always ask me"
                onChange={(alwaysAsk) => void save.run(() => api.editMerchant(m.id, { alwaysAsk }))} />
            )}
            {(["out", "in"] as const).map((direction) => (
              <Rule key={`${direction} ${m.kind}`} merchant={m} direction={direction} categories={categories} />
            ))}
          </>
        )}

        <div className="space-y-3 border-t border-hairline pt-4">
          <Link href={transactionsHref({ merchantId: m.id })} className="block w-fit text-accent-ink underline-offset-3 hover:underline">
            See its transactions
          </Link>
          {merchants.length > 1 && (
            <Field label="Merge with" htmlFor="merge-with">
              <Dropdown id="merge-with" label="Merge with" className="w-full" value={mergeId} onChange={setMergeId} placeholder="Choose a merchant"
                options={merchants.filter((x) => x.id !== m.id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ value: x.id, label: merchantLabel(x, merchants) }))} />
            </Field>
          )}
        </div>
      </div>
      <Dialog open={into !== undefined} onClose={() => setMergeId(null)} size="small" title={`Merge into ${into && merchantLabel(into, merchants)}?`}
        footer={<>
          <Button variant="quiet" onClick={() => setMergeId(null)}>Cancel</Button>
          <Button variant="primary" busy={merge.busy} onClick={async () => {
            if (await merge.run(() => api.mergeMerchant(m.id, into!.id))) {
              toast(`${merchantLabel(m, merchants)} is now part of ${merchantLabel(into!, merchants)}.`);
              onMerged(into!.id);
            }
          }}>Merge</Button>
        </>}>
        <p>All {plural(m.txCount, "transaction")} of {merchantLabel(m, merchants)} move to {into && merchantLabel(into, merchants)}, and the bank names go with them.</p>
        <Problem text={merge.error} className="mt-3" />
      </Dialog>
    </SidePanel>
  );
}

const PASS = -1;

function Rule({ merchant: m, direction, categories }: { merchant: MerchantRow; direction: Direction; categories: Category[] }) {
  const rule = m.rules.find((r) => r.direction === direction);
  const current = !rule ? null : rule.treatment === "pass_through" ? PASS : rule.categoryId;
  const [pending, setPending] = useState<number | null>(null);
  const save = useSave();
  const investment = categories.find((c) => c.systemKey === "investment")?.id;
  const to = pending === null ? null : pending === PASS ? { categoryId: null, treatment: "pass_through" as const }
    : { categoryId: pending, treatment: pending === investment ? "investment" as const : "normal" as const };
  const rows = useLoad(to ? `older ${m.id} ${direction}` : null, (s) =>
    api.listTransactions({ merchantId: m.id, direction, status: "filed" }, { limit: 10000 }, s));
  // The same rows the server changes: splits, paybacks and own transfers are the user's own work.
  const older = to ? rows.data?.rows.filter((r) => !r.splits.length && r.treatment !== "own_transfer" && r.treatment !== "payback"
    && (r.categoryId !== to.categoryId || r.treatment !== to.treatment)
    && (to.treatment === "normal" || !r.paybacks.length)).length ?? 0 : 0;
  const label = direction === "out" ? "Money out" : "Money in";
  const id = `rule-${direction}`;

  const put = async (updatePast: boolean) => {
    if (await save.run(() => api.setRule(m.id, direction, { ...to!, updatePast }))) {
      setPending(null);
      toast("Rule saved.");
    }
  };

  return (
    <section aria-label={`Rule for ${label.toLowerCase()}`} className="space-y-2 border-t border-hairline pt-4">
      <Field label={label} htmlFor={id}>
        <Dropdown id={id} label={label} className="w-full" placeholder="No rule yet" value={pending ?? current} onChange={(v) => setPending(v === current ? null : v)}
          options={[...categoryOptions(categories, direction, current), { value: PASS, label: "Pass-through" }]} />
      </Field>
      {rule && (
        <p className="text-small text-muted">
          {rule.explanation}{/[.?!]$/.test(rule.explanation) ? "" : "."} Filed by the app {plural(rule.used, "time")}.
        </p>
      )}
      <Problem text={save.error} />
      <div className="flex flex-wrap items-center gap-3">
        {to && <>
          <Button busy={save.busy} onClick={() => void put(false)}>Save rule</Button>
          {older > 0 && <Button busy={save.busy} onClick={() => void put(true)}>Save and fix {older} older</Button>}
          <Button variant="quiet" onClick={() => setPending(null)}>Cancel</Button>
        </>}
        {!to && rule && (
          <Button variant="quiet" busy={save.busy} onClick={async () => {
            if (await save.run(() => api.removeRule(m.id, direction))) toast("Rule deleted. You will be asked next time.");
          }}>Delete rule</Button>
        )}
      </div>
    </section>
  );
}
