import { cx } from "./cx";

/** The bank's own words, exactly as printed: same lines, order and capitals. Long lines scroll inside the slip. */
export function BankSlip({ text, className }: { text: string; className?: string }) {
  return (
    <figure aria-label="Bank description" className={cx("rounded-[6px] border border-paper-line bg-paper px-3.75 py-3", className)}>
      <pre tabIndex={0} className="overflow-x-auto font-mono text-[0.875rem] leading-[1.42] font-medium whitespace-pre">{text}</pre>
    </figure>
  );
}

const BANKS = { ocbc: ["OC", "var(--bank-ocbc)"], dbs: ["DB", "var(--bank-dbs)"], tiger: ["TG", "var(--bank-tiger)"] } as const;
export interface BankBadgeProps { bank: keyof typeof BANKS | null; /** No statement for this month. */ missing?: boolean; size?: 32 | 46 }
/** Two letters for a bank, or a question mark while a file is being read. Always next to the bank's name. */
export function BankBadge({ bank, missing, size = 32 }: BankBadgeProps) {
  const [letters, color] = bank ? BANKS[bank] : ["?", "var(--muted)"];
  return (
    <span aria-hidden className={cx("inline-grid flex-none place-items-center font-semibold", size === 46 ? "size-11.5 rounded-lg" : "size-8 rounded-md text-caption")}
      style={missing ? { color: "var(--muted)", border: "1px dashed var(--field)" } : { color, background: `color-mix(in srgb, ${color} var(--tint), var(--surface))` }}>
      {letters}
    </span>
  );
}
