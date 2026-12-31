import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { dayLabel } from "@/lib/client/format";
import { usePaybackCandidates } from "@/lib/client/queries";
import type { Transaction } from "@/shared/types";

type Row = { tx: Transaction };

/** Whether row `i` of a list that runs newest first is the first one not later than the payback. */
export const startsBefore = (rows: Row[], i: number, date: string) =>
  rows[i]!.tx.date <= date && (i > 0 && rows[i - 1]!.tx.date > date);

/** Stands between what was spent after the payback and what was spent up to that day. */
export const PaidLine = ({ date }: { date: string }) => (
  <li data-paid className="flex items-center gap-3 px-2 py-1 text-small text-muted">
    <span aria-hidden className="h-px flex-1 bg-line" />Paid to you on {dayLabel(date)}<span aria-hidden className="h-px flex-1 bg-line" />
  </li>
);

/** At an end of the list that goes on. */
export const MoreRow = ({ children, onClick }: { children: string; onClick: () => void }) => (
  <li className="py-1 text-center"><Button variant="link" className="min-h-9 px-3" onClick={onClick}>{children}</Button></li>
);

const STEP = 30;

/**
 * The expenses around a payback, more of them on either side when asked. The list opens at the day of the
 * payback, with its line in the middle: later expenses above, earlier ones below. After that it stays where the
 * user is, also when linking one or when later ones are added on top.
 */
/* The lists switch the browser's own correction off (overflow-anchor), or it would be made twice. */
export function usePaybackList(tx: Transaction, q: string) {
  const [size, setSize] = useState({ later: STEP, earlier: STEP });
  const found = usePaybackCandidates(tx.id, q, size.later, size.earlier);
  const list = useRef<HTMLUListElement>(null);
  const shown = useRef<{ el: HTMLElement; data: unknown; q: string; first: number; height: number } | null>(null);
  const rows = found.data?.rows;
  // After every render, because the list itself comes and goes as the payback is linked and unlinked.
  useLayoutEffect(() => {
    const el = list.current, before = shown.current;
    if (!el || !rows?.length) return;
    const first = rows[0]!.tx.id;
    // Nothing new has arrived; after typing, these are still the results of the last search.
    if (before?.el === el && before.data === found.data) return void (before.height = el.scrollHeight);
    if (before?.el === el && before.q === q) {
      if (before.first !== first) el.scrollTop += el.scrollHeight - before.height;
    } else {
      const line = el.querySelector<HTMLElement>("[data-paid]");
      if (line) el.scrollTop = line.offsetTop - (el.clientHeight - line.offsetHeight) / 2;
      // Everything is later: the nearest days are at the end.
      else el.scrollTop = rows[0]!.tx.date > tx.date ? el.scrollHeight : 0;
    }
    shown.current = { el, data: found.data, q, first, height: el.scrollHeight };
  });
  return {
    list, rows, loading: found.loading, error: found.error,
    showLater: found.data?.moreLater ? () => setSize((s) => ({ ...s, later: s.later + STEP })) : null,
    showEarlier: found.data?.moreEarlier ? () => setSize((s) => ({ ...s, earlier: s.earlier + STEP })) : null,
  };
}
