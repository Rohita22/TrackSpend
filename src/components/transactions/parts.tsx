"use client";
/** Small pieces shared by the pages: delayed skeletons, saving with its error, and category choices. */
import Decimal from "decimal.js";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CategoryIcon, cx, Skeleton, type DropdownOption } from "@/components/ui";
import { errorMessage } from "@/lib/client/api";
import { dateLabel } from "@/lib/client/format";
import type { Account, Category, Direction } from "@/shared/types";

/** Nothing for 150ms, then grey shapes. */
export function Loading({ rows = 8, className, children }: { rows?: number; className?: string; children?: ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 150);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div aria-busy="true" className={className}>
      <span className="sr-only">Loading</span>
      {show && (children ?? (
        <div className="space-y-3">
          {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
        </div>
      ))}
    </div>
  );
}

/** One save at a time; the message of a refused one stays until the next try. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export const Problem = ({ text, className }: { text: string | null | undefined; className?: string }) =>
  text ? <p role="alert" className={cx("text-small text-warn", className)}>{text}</p> : null;

/** Messages from the checks write dates as 2026-11-05: at the start of a label, or after "on". */
export const readableDates = (text: string) =>
  text.replace(/(^| on )(\d{4}-\d{2}-\d{2})\b/g, (_, lead: string, date: string) => lead + dateLabel(date));

/** "25.00" for MYR, "1,500" for JPY. Every digit the bank printed stays. */
export function foreignAmount(currency: string, value: string): string {
  const usual = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().minimumFractionDigits ?? 2;
  const number = new Decimal(value);
  const [whole, fraction] = number.toFixed(Math.max(usual, number.decimalPlaces())).split(".");
  return whole!.replace(/\B(?=(\d{3})+$)/g, ",") + (fraction ? `.${fraction}` : "");
}

/** Tells apart two accounts of one bank, also two currencies under one number. */
export const accountLabel = (a: Account) => `${a.bank} ${a.last4}${a.currency === "SGD" ? "" : ` ${a.currency}`}`;

export const categoryOption = (c: Category): DropdownOption<number> => ({
  value: c.id, label: c.name, icon: <CategoryIcon category={c} size={24} />,
});

/** The categories that fit money going this way. An archived one stays only while it is the current choice. */
export function categoryOptions(
  categories: Category[], direction: Direction, current: number | null = null, withInvestment = true,
): DropdownOption<number>[] {
  const kind = direction === "in" ? "income" : "spending";
  return categories
    .filter((c) => (c.kind === kind || (withInvestment && c.systemKey === "investment")) && (!c.archived || c.id === current))
    .filter((c) => withInvestment || c.systemKey !== "investment")
    .map(categoryOption);
}
