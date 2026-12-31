"use client";

import { addDays, CategoryIcon, daysInMonth, formatDate, useMediaQuery, weekday, WEEKDAYS, type CategoryLook } from "@/components/ui";
import { money, shortAmount, weekdayLabel } from "@/lib/client/format";
import { calendar, heatColor, heatLevel } from "./theme";
import { mark } from "./marks";
import { useTip } from "./tip";
import { useWidth } from "./MoneyFlow";

export interface DayData {
  cents: number;
  /** The category most was spent on. */
  top: CategoryLook | null;
}

const about = (date: string, day: DayData | undefined) => ({
  title: weekdayLabel(date),
  rows: [
    { label: "Spent", value: money(day?.cents ?? 0) },
    ...(day?.top ? [{ label: "Most on", value: day.top.name }] : []),
  ],
});

/** One month, a square per day: the date, what was spent and on what. */
export function Calendar({ month, days, onOpen }: {
  month: string;
  days: Record<string, DayData>;
  onOpen: (date: string) => void;
}) {
  const phone = !useMediaQuery("(min-width: 768px)");
  const tip = useTip();
  const dates = Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const amounts = dates.map((d) => days[d]?.cents ?? 0);
  return (
    <div data-marks className="lift-days" role="group" aria-label={`Daily spending, ${month}`}>
      <div className="grid grid-cols-7 text-center text-caption text-muted" style={{ columnGap: phone ? calendar.gapPhone : calendar.gap }}>
        {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7" style={{ gap: phone ? calendar.gapPhone : calendar.gap }}>
        {Array.from({ length: weekday(dates[0]!) }, (_, i) => <span key={i} />)}
        {dates.map((date, i) => {
          const day = days[date];
          const level = heatLevel(day?.cents ?? 0, amounts);
          return (
            <span key={date} {...mark(i, `${weekdayLabel(date)}: ${money(day?.cents ?? 0)}`, () => onOpen(date))} {...tip.bind(about(date, day))}
              className="flex min-w-0 cursor-pointer flex-col justify-between overflow-hidden p-1 md:px-2.5 md:py-1.5"
              style={{ height: phone ? calendar.cellHeightPhone : calendar.cellHeight, background: heatColor(level), borderRadius: calendar.radius }}>
              <span className="flex items-start justify-between gap-1 text-small">
                {i + 1}
                {day?.top && !phone && <CategoryIcon category={day.top} size={24} />}
              </span>
              {!!day?.cents && <span className="truncate text-right text-caption font-medium">{shortAmount(day.cents)}</span>}
            </span>
          );
        })}
      </div>
      {tip.node}
    </div>
  );
}

/** A small square for every day of many months, one column per week. Darker means more. */
export function DayStrip({ from, to, cents, onOpen }: {
  from: string;
  to: string;
  cents: Record<string, number>;
  onOpen: (date: string) => void;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  const offset = weekday(from);
  const weeks = Math.ceil((dates.length + offset) / 7);
  const step = width ? Math.max(5, Math.min(18, Math.floor(width / weeks))) : 0;
  const all = Object.values(cents);
  return (
    <div ref={box} className="overflow-x-auto">
      {step > 0 && (
        <svg width={weeks * step} height={7 * step} data-marks className="lift-days overflow-visible" role="group" aria-label={`Daily spending from ${formatDate(from)} to ${formatDate(to)}`}>
          {dates.map((date, i) => {
            const value = cents[date] ?? 0;
            const size = step - 2;
            return (
              <rect key={date} x={Math.floor((i + offset) / 7) * step} y={((i + offset) % 7) * step} width={size} height={size} rx={size / 3.5}
                fill={heatColor(heatLevel(value, all))} {...mark(i, `${weekdayLabel(date)}: ${money(value)}`, () => onOpen(date))}
                {...tip.bind(about(date, { cents: value, top: null }))} />
            );
          })}
        </svg>
      )}
      {tip.node}
    </div>
  );
}
