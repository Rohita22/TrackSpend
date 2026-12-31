"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useMediaQuery } from "@/components/ui";
import { bar, barLabel, baseline, grid, HEIGHT, margin, niceTicks, pairedBar, wholeAmount, xAxis, yAxis } from "./theme";
import { mark } from "./marks";
import { useTip, type Tip } from "./tip";

export interface Series {
  key: string;
  /** Bars with the same stack sit on each other. */
  stack?: string;
  color: (index: number) => string;
  open: (index: number) => void;
  name: string;
}

export interface MonthDatum {
  label: string;
  tip: Tip;
  values: Record<string, number>;
}

interface ShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  background?: { x?: number; y?: number; width?: number; height?: number };
}

/** Bars per month, one or two side by side. Every bar is a mark: hover, focus and click. */
export function MonthBars({ data, series, label, percent, valueLabels }: {
  data: MonthDatum[];
  series: Series[];
  label: string;
  /** Values are 0 to 100 and not amounts. */
  percent?: boolean;
  /** Writes the amount on top of the bars; below 600px only on the newest. */
  valueLabels?: boolean;
}) {
  const tip = useTip();
  const narrow = !useMediaQuery("(min-width: 600px)");
  const rows = data.map((d) => ({ label: d.label, ...d.values }));
  const stacks = new Map<string, number>();
  data.forEach((d) => series.forEach((s) => {
    const id = `${d.label} ${s.stack ?? s.key}`;
    stacks.set(id, (stacks.get(id) ?? 0) + (d.values[s.key] ?? 0));
  }));
  const ticks = percent ? [0, 25, 50, 75, 100] : niceTicks(Math.max(0, ...stacks.values()));
  const format = (v: number) => (percent ? `${v}%` : wholeAmount(v));
  const paired = new Set(series.map((s) => s.stack ?? s.key)).size > 1;

  // Kept between renders: a redraw, as for the tooltip, would replace the bars and take the focus off them.
  const drawing = useMemo(() => (
    <ResponsiveContainer width="100%" height={HEIGHT.normal}>
      <BarChart data={rows} margin={{ ...margin, top: 20 }} barGap={2} accessibilityLayer={false}>
        <CartesianGrid {...grid} />
        <XAxis {...xAxis} dataKey="label" axisLine={baseline} />
        <YAxis {...yAxis} ticks={ticks} domain={[0, ticks.at(-1)!]} tickFormatter={format} />
        {series.map((s) => (
          <Bar key={s.key} {...(paired ? pairedBar : bar)} dataKey={s.key} stackId={s.stack} background={{ fill: "transparent" }}
            shape={(props: unknown) => {
              const { x = 0, y = 0, width = 0, height = 0, index = 0, background } = props as ShapeProps;
              // For a moment after a change to fewer months, Recharts still asks for the old ones.
              const d = data[index];
              if (!d) return <g />;
              const value = d.values[s.key] ?? 0;
              const h = Math.max(0, height);
              const r = Math.min(paired ? 2 : 3, h);
              // A stacked part answers only for itself; a single bar answers for its whole column.
              const hitY = s.stack ? y : background?.y ?? y;
              const hitH = s.stack ? h : background?.height ?? h;
              if (s.stack && value === 0) return <g />;
              return (
                <g {...mark(index, `${d.tip.title}, ${s.name}: ${percent ? `${value}%` : wholeAmount(value)}`, () => s.open(index))}
                  {...tip.bind(d.tip)}>
                  <rect x={x - 3} y={hitY} width={width + 6} height={hitH} fill="transparent" />
                  <path className="grow-up" fill={s.color(index)}
                    d={`M${x},${y + h}v${r - h}q0,${-r} ${r},${-r}h${width - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />
                  {valueLabels && value > 0 && (!narrow || index === data.length - 1) && (
                    <text x={x + width / 2} y={y - 6} textAnchor="middle" fill={barLabel.fill} fontSize={barLabel.fontSize} fontWeight={barLabel.fontWeight}>
                      {format(value)}
                    </text>
                  )}
                </g>
              );
            }} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  // eslint-disable-next-line react-hooks/exhaustive-deps -- everything drawn follows from these
  ), [data, series, percent, valueLabels, narrow]);

  return (
    <div data-marks className="fade-bars" role="group" aria-label={label}>
      {drawing}
      {tip.node}
    </div>
  );
}
