"use client";
/** Adding, editing and deleting one investment record by hand. */
import Decimal from "decimal.js";
import { useState, type FormEvent } from "react";
import { AmountField, Button, DateField, Dialog, Field, Segmented, TextField, today, toast } from "@/components/ui";
import { api, type InvestmentFields, type InvestmentRows } from "@/lib/client/api";
import { singaporeTime } from "@/lib/client/format";
import { Problem, useSave } from "@/components/transactions/parts";
import type { InvestmentTable } from "@/shared/types";
import { NOUN } from "./format";

type Row = InvestmentRows[InvestmentTable];
/** Every field any of the five tables has; each table uses its own. */
type Draft = {
  date: string; time: string; ticker: string; side: "buy" | "sell"; shares: string; price: string; rate: string; type: string;
  kind: "deposit" | "withdrawal";
  amountCents: number | null; commissionCents: number | null; platformFeeCents: number | null; settlementFeeCents: number | null;
  otherFeeCents: number | null; gstCents: number | null; sgdOutCents: number | null; usdInCents: number | null;
  grossCents: number | null; taxCents: number | null;
};

const FEES = [
  ["commissionCents", "Commission"], ["platformFeeCents", "Platform fee"], ["settlementFeeCents", "Settlement fee"],
  ["gstCents", "GST"], ["otherFeeCents", "Other fees"],
] as const;

function draftOf(table: InvestmentTable, row: Row | null): Draft {
  const r = (row ?? {}) as Partial<Record<string, never>> & Record<string, unknown>;
  const at = typeof r.tradedAt === "string" ? singaporeTime(r.tradedAt) : null;
  const num = (key: string, blank: number | null = null) => (typeof r[key] === "number" ? (r[key] as number) : blank);
  const amount = num("amountCents");
  return {
    date: at?.date ?? (r.date as string | undefined) ?? today(), time: at?.time ?? "22:00",
    ticker: (r.ticker as string | undefined) ?? "", side: (r.side as "buy" | "sell" | undefined) ?? "buy",
    shares: (r.shares as string | undefined) ?? "", price: (r.price as string | undefined) ?? "",
    rate: (r.rate as string | undefined) ?? "", type: (r.type as string | undefined) ?? "Order Rebate",
    kind: amount !== null && amount < 0 && table === "deposits" ? "withdrawal" : "deposit",
    amountCents: amount !== null && table === "deposits" ? Math.abs(amount) : amount,
    commissionCents: num("commissionCents", 0), platformFeeCents: num("platformFeeCents", 0),
    settlementFeeCents: num("settlementFeeCents", 0), otherFeeCents: num("otherFeeCents", 0), gstCents: num("gstCents", 0),
    sgdOutCents: num("sgdOutCents"), usdInCents: num("usdInCents"), grossCents: num("grossCents"), taxCents: num("taxCents", 0),
  };
}

const decimal = (text: string) => {
  try {
    const value = new Decimal(text.trim());
    return value.gt(0) && /^\d+(\.\d+)?$/.test(text.trim()) ? value : null;
  } catch {
    return null;
  }
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The fields to send, or what is still missing. */
function fieldsOf(table: InvestmentTable, d: Draft, old: Draft | null): Record<string, unknown> | string {
  const changed = (...keys: (keyof Draft)[]) => !old || keys.some((k) => d[k] !== old[k]);
  const out: Record<string, unknown> = {};
  if (table === "trades" || table === "fx") {
    if (!TIME.test(d.time)) return "Type the time like 22:30.";
    if (changed("date", "time")) out.tradedAt = `${d.date}T${d.time}:00+08:00`;
  } else if (changed("date")) out.date = d.date;

  if (table === "trades") {
    const shares = decimal(d.shares), price = decimal(d.price);
    if (!d.ticker.trim()) return "Give a ticker.";
    if (!shares || !price) return "Give shares and price as numbers above zero, like 1.5.";
    if (changed("ticker")) out.ticker = d.ticker.trim().toUpperCase();
    if (changed("side")) out.side = d.side;
    if (changed("shares")) out.shares = d.shares.trim();
    if (changed("price")) out.price = d.price.trim();
    if (old && d.amountCents !== old.amountCents && d.amountCents !== null) out.amountCents = d.amountCents;
    else if (!old && d.amountCents !== null) out.amountCents = d.amountCents;
    else if (old && (changed("shares", "price") || d.amountCents === null)) {
      out.amountCents = shares.times(price).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    }
    for (const [key] of FEES) if (changed(key)) out[key] = d[key] ?? 0;
  }
  if (table === "deposits") {
    if (!d.amountCents) return "Give an amount above zero.";
    if (changed("amountCents", "kind")) out.amountCents = d.kind === "withdrawal" ? -d.amountCents : d.amountCents;
  }
  if (table === "rebates") {
    if (!d.type.trim()) return "Give a type, such as Order Rebate.";
    if (d.amountCents === null) return "Give an amount.";
    if (changed("type")) out.type = d.type.trim();
    if (changed("amountCents")) out.amountCents = d.amountCents;
    if (changed("ticker")) out.ticker = d.ticker.trim() ? d.ticker.trim().toUpperCase() : null;
  }
  if (table === "fx") {
    if (!d.sgdOutCents || !d.usdInCents) return "Give both amounts.";
    if (d.rate.trim() && changed("rate") && !decimal(d.rate)) return "Give the rate as a number, like 1.2915.";
    if (changed("sgdOutCents", "usdInCents")) { out.sgdOutCents = d.sgdOutCents; out.usdInCents = d.usdInCents; }
    if (d.rate.trim() && changed("rate")) out.rate = d.rate.trim();
  }
  if (table === "dividends") {
    if (!d.ticker.trim()) return "Give a ticker.";
    if (d.grossCents === null) return "Give the gross amount.";
    if (changed("ticker")) out.ticker = d.ticker.trim().toUpperCase();
    if (changed("grossCents", "taxCents")) {
      Object.assign(out, { grossCents: d.grossCents, taxCents: d.taxCents ?? 0, netCents: d.grossCents - (d.taxCents ?? 0) });
    }
  }
  return out;
}

export function RecordDialog({ table, row, onClose }: { table: InvestmentTable; row: Row | null; onClose: () => void }) {
  const [old] = useState(() => (row ? draftOf(table, row) : null));
  const [d, setDraft] = useState(() => draftOf(table, row));
  const [deleting, setDeleting] = useState(false);
  const save = useSave();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => { setDraft((x) => ({ ...x, [key]: value })); save.setError(null); };
  const noun = NOUN[table];

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const fields = fieldsOf(table, d, old);
    if (typeof fields === "string") return save.setError(fields);
    const body = fields as InvestmentFields<InvestmentTable>;
    if (await save.run(() => (row ? api.editInvestment(table, row.id, body) : api.addInvestment(table, body)))) {
      toast(row ? `Saved the ${noun}.` : `Added the ${noun}.`);
      onClose();
    }
  };
  const remove = async () => {
    if (await save.run(() => api.removeInvestment(table, row!.id))) {
      toast(`Deleted the ${noun}.`);
      onClose();
    }
  };

  const money = (key: (typeof FEES)[number][0] | "amountCents" | "sgdOutCents" | "usdInCents" | "grossCents" | "taxCents", label: string, negative = false) =>
    <AmountField label={label} value={d[key]} onChange={(v) => set(key, v)} allowNegative={negative} placeholder="0.00" />;
  const text = (key: "ticker" | "shares" | "price" | "rate" | "type" | "time", label: string, placeholder?: string) =>
    <TextField label={label} value={d[key]} onChange={(v) => set(key, v)} placeholder={placeholder}
      inputMode={key === "shares" || key === "price" || key === "rate" ? "decimal" : undefined} />;

  return (
    <Dialog open onClose={onClose} title={row ? `Edit ${noun}` : `Add a ${noun}`}
      footer={deleting ? <>
        <span className="mr-auto">Delete this {noun}?</span>
        <Button variant="quiet" onClick={() => setDeleting(false)}>Keep it</Button>
        <Button variant="danger" busy={save.busy} onClick={() => void remove()}>Delete</Button>
      </> : <>
        {row && <Button variant="quiet" className="mr-auto" onClick={() => setDeleting(true)}>Delete</Button>}
        <Button variant="quiet" onClick={onClose}>Cancel</Button>
        <Button variant="primary" busy={save.busy} onClick={() => void submit()}>{row ? "Save changes" : `Add ${noun}`}</Button>
      </>}>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {table === "trades" && (
          <Segmented label="Side" value={d.side} onChange={(v) => set("side", v)} className="md:col-span-2"
            options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]} />
        )}
        {table === "deposits" && (
          <Segmented label="Kind" value={d.kind} onChange={(v) => set("kind", v)} className="md:col-span-2"
            options={[{ value: "deposit", label: "Deposit" }, { value: "withdrawal", label: "Withdrawal" }]} />
        )}
        <Field label="Date" htmlFor="record-date">
          <DateField id="record-date" label="Date" value={d.date} onChange={(v) => set("date", v)} className="w-full" />
        </Field>
        {(table === "trades" || table === "fx") && text("time", "Time in Singapore", "22:00")}
        {table === "trades" && <>
          {text("ticker", "Ticker")}{text("shares", "Shares")}{text("price", "Price (USD)")}
          {money("amountCents", "Amount (worked out if empty)")}
          {FEES.map(([key, label]) => <div key={key}>{money(key, label)}</div>)}
        </>}
        {table === "deposits" && money("amountCents", "Amount (SGD)")}
        {table === "rebates" && <>
          {text("type", "Type")}{money("amountCents", "Amount (USD)", true)}{text("ticker", "Ticker it is for", "None")}
        </>}
        {table === "fx" && <>
          {money("sgdOutCents", "SGD out", true)}{money("usdInCents", "USD in", true)}
          {text("rate", "SGD per USD (worked out if empty)")}
        </>}
        {table === "dividends" && <>
          {text("ticker", "Ticker")}{money("grossCents", "Gross (USD)", true)}{money("taxCents", "Tax withheld (USD)", true)}
        </>}
        <Problem text={save.error} className="md:col-span-2" />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
