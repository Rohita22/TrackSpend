"use client";

import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import { Area, ComposedChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { EmptyState, TooltipCard, useMediaQuery } from "@/components/ui";
import { money, monthName } from "@/lib/client/format";
import type { DashboardData } from "@/shared/types";
import { area, chart, compareLine, dayTicks, grid, HEIGHT, margin, niceTicks, tooltip, wholeAmount, xAxis, yAxis } from "./theme";
import { mark } from "./marks";
import { useTip } from "./tip";

type Day = DashboardData["runningTotal"][number];

/** This month's running total against the month before, day by day. */
export function RunningTotal({ days, month, previousMonth, onOpen }: {
  days: Day[];
  /** "YYYY-MM" */
  month: string;
  previousMonth: string;
  onOpen: (day: number) => void;
}) {
  const phone = !useMediaQuery("(min-width: 768px)");
  const tip = useTip();
  const hasLast = days.some((d) => d.lastCents !== null);
  const now = monthName(month);
  const before = monthName(previousMonth);
  const rows = (d: Day) => [
    ...(d.thisCents !== null ? [{ label: now, value: money(d.thisCents) }] : []),
    ...(d.lastCents !== null ? [{ label: before, value: money(d.lastCents) }] : []),
  ];
  const max = Math.max(0, ...days.flatMap((d) => [d.thisCents ?? 0, d.lastCents ?? 0]));
  const ticks = niceTicks(max);
  // The axis ends with the longest month that is drawn.
  const length = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const last = Math.max(length(month), hasLast ? length(previousMonth) : 0);
  // Each line ends in a dot.
  const newest = days.findLast((d) => d.thisCents !== null)?.day;
  const oldest = days.findLastIndex((d) => d.lastCents !== null);

  const open = useRef(onOpen);
  useEffect(() => { open.current = onOpen; });
  // From the place of the press: Recharts only knows the day after the pointer has moved over the chart.
  const openAt = (e: MouseEvent<HTMLDivElement>) => {
    // A press on a dot has opened its day already.
    const plot = e.currentTarget.querySelector(".recharts-cartesian-grid")?.getBoundingClientRect();
    if (!plot || (e.target as Element).closest("[data-mark]")) return;
    const share = Math.min(1, Math.max(0, (e.clientX - plot.left) / plot.width));
    onOpen(1 + Math.round(share * (last - 1)));
  };
  // Kept between renders: a redraw, as for the tooltip, would replace the dots and take the focus off them.
  const drawing = useMemo(() => (
    <ResponsiveContainer width="100%" height={phone ? HEIGHT.phone : HEIGHT.wide}>
      <ComposedChart data={days.filter((d) => d.day <= last)} margin={margin} accessibilityLayer={false} style={{ cursor: "pointer" }}>
        <CartesianGrid {...grid} />
        <XAxis {...xAxis} dataKey="day" type="number" domain={[1, last]} ticks={dayTicks.filter((t) => t < last - 1).concat(last)} />
        <YAxis {...yAxis} ticks={ticks} domain={[0, ticks.at(-1)!]} tickFormatter={wholeAmount} />
        <Tooltip {...tooltip} content={({ active, payload }) => {
          const day = payload?.[0]?.payload as Day | undefined;
          return active && day ? <TooltipCard title={`Day ${day.day}`} rows={rows(day)} /> : null;
        }} />
        <Line {...compareLine} dataKey="lastCents" dot={(props: { cx?: number; cy?: number; index?: number }) =>
          props.index === oldest && props.cx != null && props.cy != null
            ? <circle key="end" cx={props.cx} cy={props.cy} r={3.5} fill={compareLine.stroke} />
            : <g key={props.index} />} />
        <Area {...area} dataKey="thisCents" dot={(props: { cx?: number; cy?: number; index?: number; payload?: Day }) => {
          const d = props.payload;
          if (!d || d.thisCents === null || props.cx == null || props.cy == null) return <g key={props.index} />;
          return (
            <circle key={d.day} cx={props.cx} cy={props.cy} r={4} fill={d.day === newest ? chart.accent : "transparent"}
              {...mark((props.index ?? 0), `Day ${d.day}: ${money(d.thisCents)}`, () => open.current(d.day))}
              {...tip.bind({ title: `Day ${d.day}`, rows: rows(d) })} onPointerMove={undefined} />
          );
        }} />
      </ComposedChart>
    </ResponsiveContainer>
  // eslint-disable-next-line react-hooks/exhaustive-deps -- everything drawn follows from these
  ), [days, phone, month]);

  if (newest === undefined) return <EmptyState compact title={`No spending to draw for ${now}.`} />;

  return (
    <div data-marks aria-label={`Running total for ${now}`} role="group">
      <p className="mb-2 flex gap-4 text-small text-muted">
        <span className="flex items-center gap-1.5"><i aria-hidden className="h-0.75 w-5 rounded-full bg-accent" />{now}</span>
        {hasLast && <span className="flex items-center gap-1.5"><i aria-hidden className="w-5 border-t-2 border-dotted border-muted" />{before}</span>}
      </p>
      <div onClick={openAt}>{drawing}</div>
      {tip.node}
    </div>
  );
}
