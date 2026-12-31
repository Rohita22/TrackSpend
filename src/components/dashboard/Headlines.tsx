import { cx, Icon } from "@/components/ui";
import { change, money } from "@/lib/client/format";
import type { DashboardData } from "@/shared/types";

const ITEMS = [
  ["spentCents", "Spent", "out", "text-money-out", "var(--money-out)"],
  ["inCents", "Money in", "in", "text-money-in", "var(--money-in)"],
  ["investedCents", "Invested", "up", "text-money-invested", "var(--money-invested)"],
] as const;

export function Headlines({ data, onOpen }: {
  data: DashboardData;
  onOpen: (key: (typeof ITEMS)[number][0]) => void;
}) {
  return (
    <div className="grid gap-x-9 gap-y-3 md:grid-cols-3 xl:gap-x-16">
      {ITEMS.map(([key, label, icon, color, tint]) => {
        const moved = change(data.headline, key, data.from, data.to);
        return (
          <button key={key} type="button" onClick={() => onOpen(key)}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 rounded-md text-left hover:bg-hover md:block">
            <span className="flex items-center gap-2 text-muted">
              <span aria-hidden className={cx("inline-grid size-5 place-items-center rounded-full", color)}
                style={{ background: `color-mix(in srgb, ${tint} var(--tint), var(--surface))` }}>
                <Icon name={icon} size={10} />
              </span>
              {label}
            </span>
            <strong className="col-start-2 row-span-2 row-start-1 text-stat font-semibold tracking-figure whitespace-nowrap md:block md:text-[1.6875rem] xl:text-figure">
              {money(data.headline[key])}
            </strong>
            <span className="flex items-center gap-1 text-small text-muted">
              {(moved.direction === "up" || moved.direction === "down") && <Icon name={moved.direction} size={10} />}
              {moved.text}
            </span>
          </button>
        );
      })}
    </div>
  );
}
