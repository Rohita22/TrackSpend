"use client";

import { amount, percentText } from "@/lib/client/format";
import { mark } from "./marks";
import { useTip } from "./tip";

export interface Share {
  key: string;
  label: string;
  cents: number;
  color: string;
  open: () => void;
}

/** One bar divided by share, with a list below it. */
export function DividedBar({ items, label }: { items: Share[]; label: string }) {
  const tip = useTip();
  const total = items.reduce((n, i) => n + i.cents, 0);
  if (!total) return <p className="text-muted">Nothing spent in this period.</p>;
  const about = (i: Share) => ({
    title: i.label,
    rows: [{ label: "Spent", value: amount(i.cents) }, { label: "Share", value: percentText(i.cents, total) }],
  });
  return (
    <div role="group" aria-label={label}>
      <div data-marks className="fade-parts flex h-3.5 gap-0.5 overflow-hidden rounded-xs">
        {items.filter((i) => i.cents > 0).map((i, n) => (
          <span key={i.key} {...mark(n, `${i.label}: ${amount(i.cents)}`, i.open)} {...tip.bind(about(i))}
            style={{ flexGrow: i.cents, background: i.color }} />
        ))}
      </div>
      <ul className="mt-3">
        {items.map((i) => (
          <li key={i.key}>
            <button type="button" onClick={i.open} className="flex w-full items-center gap-2.5 rounded-md px-1 py-1.75 text-left hover:bg-hover">
              <i aria-hidden className="size-2.5 flex-none rounded-[2px]" style={{ background: i.color }} />
              <span className="min-w-0 flex-1 truncate">{i.label}</span>
              <span className="font-medium">{amount(i.cents)}</span>
              <span className="w-13 text-right text-small text-muted">{percentText(i.cents, total)}</span>
            </button>
          </li>
        ))}
      </ul>
      {tip.node}
    </div>
  );
}
