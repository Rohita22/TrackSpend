import type { Cents } from "@/shared/money";
import { formatMoney } from "@/components/ui/format";

/** Chart colours and measures. Everything is a CSS variable from globals.css, so charts follow the theme by themselves. */
export const chart = {
  accent: "var(--accent)",
  /** The earlier month, as a dotted line. */
  compare: "var(--muted)",
  /** Earlier bars, while the newest bar has the colour. */
  ghost: "var(--ghost)",
  moneyIn: "var(--money-in)",
  moneyOut: "var(--money-out)",
  invested: "var(--money-invested)",
  /** Money-flow ends that are not categories: "Kept in the bank" and "Taken from balance". */
  kept: "var(--kept)",
  unreviewed: "var(--unreviewed)",
  ink: "var(--ink)",
  muted: "var(--muted)",
  surface: "var(--bg)",
} as const;

export const HEIGHT = { wide: 300, normal: 240, small: 210, phone: 230, flow: 500 } as const;

const tick = { fill: "var(--muted)", fontSize: 12, fontFamily: "inherit" } as const;
/** Spread onto Recharts' XAxis, YAxis and CartesianGrid. */
export const xAxis = { tick, tickLine: false, axisLine: false, tickMargin: 8, minTickGap: 16, interval: "preserveEnd" } as const;
export const yAxis = { tick, tickLine: false, axisLine: false, tickMargin: 8, width: 48, tickCount: 4 } as const;
/** Give the running total these ticks, so the steps are even. */
export const dayTicks = [1, 5, 10, 15, 20, 25, 30];
export const grid = { vertical: false, stroke: "var(--hairline)", strokeWidth: 1 } as const;
export const baseline = { stroke: "var(--axis)", strokeWidth: 1 } as const;
export const margin = { top: 16, right: 8, bottom: 4, left: 0 } as const;
/** Spread onto Tooltip and pass <TooltipCard> as `content`. */
export const tooltip = {
  cursor: { stroke: "var(--axis)", strokeWidth: 1, fill: "var(--hover)", fillOpacity: 0.6 },
  isAnimationActive: false, wrapperStyle: { outline: "none", zIndex: 20 }, offset: 14,
} as const;

const still = { isAnimationActive: false } as const;
/** Spread onto Line, Area and Bar. */
export const line = { ...still, stroke: "var(--accent)", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", dot: false, activeDot: { r: 4.5, stroke: "var(--bg)", strokeWidth: 2 } } as const;
export const compareLine = { ...line, stroke: "var(--muted)", strokeWidth: 1.5, strokeDasharray: "2 5" } as const;
export const area = { ...line, fill: "var(--accent)", fillOpacity: 0.07 } as const;
/** Values at single dates, such as exchange rates. */
export const dottedLine = { ...line, dot: { r: 3.5, fill: "var(--accent)", stroke: "var(--bg)", strokeWidth: 2 } } as const;
export const bar = { ...still, radius: [3, 3, 0, 0] as [number, number, number, number], maxBarSize: 22 } as const;
export const pairedBar = { ...bar, radius: [2, 2, 0, 0] as [number, number, number, number], maxBarSize: 9 } as const;
export const barLabel = { position: "top", fill: "var(--ink)", fontSize: 12.5, fontWeight: 500 } as const;
export const flow = { nodeWidth: 8, nodeRadius: 2, nodeGap: 18, linkOpacity: 0.26, linkHoverOpacity: 0.45, linkFadedOpacity: 0.1 } as const;
export const calendar = { gap: 6, gapPhone: 3, cellHeight: 64, cellHeightPhone: 52, radius: 6 } as const;

/** Colour of a month bar: the newest is coloured, the rest stay grey. */
export const monthBar = (index: number, count: number, color: string = chart.accent): string => (index === count - 1 ? color : chart.ghost);

/** Calendar shade 0 to 4. `days` are the amounts of all days shown; days without spending get 0. */
export function heatLevel(cents: Cents, days: readonly Cents[]): 0 | 1 | 2 | 3 | 4 {
  if (cents <= 0) return 0;
  const spent = days.filter((d) => d > 0).sort((a, b) => a - b);
  return (1 + [0.25, 0.5, 0.75].filter((q) => cents >= spent[Math.floor(q * spent.length)]!).length) as 1 | 2 | 3 | 4;
}
export const heatColor = (level: 0 | 1 | 2 | 3 | 4): string => `var(--heat-${level})`;

const SERIES = 7;
const series = (index: number) => `var(--series-${(index % SERIES) + 1})`;
/** Stable colours: pass the full list, in an order that does not change when the period does. */
export const seriesColor = (key: string, all: readonly string[]): string => series(Math.max(0, all.indexOf(key)));
/** The names from src/learning/clean.ts. Rarer ones are grey. */
export const PAYMENT_TYPES = ["Debit card", "NETS QR", "NETS", "PayNow", "GIRO", "ATM", "Bank transfer"] as const;
export const paymentColor = (type: string): string => {
  const i = (PAYMENT_TYPES as readonly string[]).indexOf(type);
  return i < 0 ? chart.unreviewed : series(i);
};

/** Axis and bar labels without cents: 131234 -> "1,312". The tooltip always has the exact amount. */
export const wholeAmount = (cents: Cents): string => formatMoney(Math.round(cents / 100) * 100).replace(/\.00$/, "");
/** Round steps from 0 for an axis in cents: 0, 500, 1,000, 1,500. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 100];
  const power = 10 ** Math.floor(Math.log10(max / count));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * power).find((s) => s >= max / count)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Math.round(i * step));
}
