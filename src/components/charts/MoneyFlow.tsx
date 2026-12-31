"use client";

import { sankey } from "d3-sankey";
import { useEffect, useRef, useState, type FocusEvent } from "react";
import { amount, money } from "@/lib/client/format";
import { chart, flow, HEIGHT } from "./theme";
import { mark } from "./marks";
import { useTip } from "./tip";

export interface FlowEnd {
  id: string;
  label: string;
  cents: number;
  color: string;
  /** Left out for "Kept in the bank" and "Taken from balance", which have no transactions of their own. */
  open?: () => void;
}

interface Node extends FlowEnd { side: "from" | "middle" | "to" }

/** The width of an element, followed as it changes. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(Math.floor(el.clientWidth)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Income on the left, the total in the middle, where it went on the right. */
export function MoneyFlow({ sources, targets, onTotal }: { sources: FlowEnd[]; targets: FlowEnd[]; onTotal: () => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const tip = useTip();
  /** The end under the pointer or with the focus: its ribbon comes forward and the rest step back. */
  const [hot, setHot] = useState<string | null>(null);
  const narrow = width < 560;
  // On a phone the value goes under the name, so every end needs room for two lines.
  const gap = narrow ? 28 : flow.nodeGap;
  const side = narrow ? 104 : 240;
  const height = Math.max(HEIGHT.flow, 140 + gap * Math.max(sources.length, targets.length));
  const moneyIn = sources.filter((s) => s.open).reduce((n, s) => n + s.cents, 0);
  const total = sources.reduce((n, s) => n + s.cents, 0);

  let drawing = null;
  if (width && total > 0) {
    const nodes: Node[] = [
      ...sources.map((s) => ({ ...s, side: "from" as const })),
      { id: "total", label: "Money in", cents: moneyIn, color: chart.moneyIn, open: onTotal, side: "middle" },
      ...targets.map((t) => ({ ...t, side: "to" as const })),
    ];
    const links = [
      ...sources.map((s) => ({ source: s.id, target: "total", value: s.cents, color: s.color })),
      ...targets.map((t) => ({ source: "total", target: t.id, value: t.cents, color: t.color })),
    ];
    const graph = sankey<Node, { color: string }>()
      .nodeId((n) => n.id).nodeWidth(flow.nodeWidth).nodePadding(gap).nodeSort(null)
      .extent([[side, 22], [width - side, height - 6]])({
        nodes: nodes.map((n) => ({ ...n })),
        links: links.filter((l) => l.value > 0),
      });
    const lit = (id: string) => hot === null || hot === "total" || hot === id;
    const about = (n: FlowEnd) => {
      const shown = tip.bind({ title: n.label, rows: [{ label: "Amount", value: money(n.cents) }] });
      return {
        ...shown,
        onPointerEnter: () => setHot(n.id),
        onPointerLeave: () => { setHot(null); shown.onPointerLeave(); },
        onFocus: (e: FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) setHot(n.id); shown.onFocus(e); },
        onBlur: () => { setHot(null); shown.onBlur(); },
      };
    };
    drawing = (
      <svg width={width} height={height} className="draw" data-marks role="group" aria-label="Where the money came from and where it went">
        {graph.links.map((l) => {
          // A filled ribbon: a stroke this wide would fold over itself on a narrow screen.
          const from = (l.source as unknown as { x1: number }).x1, to = (l.target as unknown as { x0: number }).x0;
          const mid = (from + to) / 2, half = Math.max(1, l.width ?? 1) / 2, a = l.y0!, b = l.y1!;
          const source = l.source as unknown as Node, end = source.id === "total" ? l.target as unknown as Node : source;
          return (
            <path key={end.id} className={end.open ? "flow-part cursor-pointer" : "flow-part"} {...about(end)} onClick={end.open} fill={l.color}
              opacity={hot === null ? flow.linkOpacity : lit(end.id) ? flow.linkHoverOpacity : flow.linkFadedOpacity}
              d={`M${from},${a - half}C${mid},${a - half} ${mid},${b - half} ${to},${b - half}V${b + half}C${mid},${b + half} ${mid},${a + half} ${from},${a + half}Z`} />
          );
        })}
        {graph.nodes.map((n, i) => {
          const x = n.x0!, y = n.y0!, h = Math.max(1, n.y1! - y);
          const left = n.side === "from";
          const at = n.side === "middle" ? { x: x + flow.nodeWidth / 2, y: 13, anchor: "middle" as const }
            : { x: left ? x - 8 : n.x1! + 8, y: y + h / 2 + (narrow ? -2 : 4), anchor: left ? "end" as const : "start" as const };
          const props = n.open ? mark(i, `${n.label}: ${money(n.cents)}`, n.open) : {};
          return (
            <g key={n.id} {...props} {...about(n)} className={n.open ? "flow-part cursor-pointer" : "flow-part"} opacity={lit(n.id) || n.id === "total" ? 1 : 0.4}>
              <rect x={x} y={y} width={flow.nodeWidth} height={h} rx={flow.nodeRadius} fill={n.color} />
              <text x={at.x} y={at.y} textAnchor={at.anchor} fill={chart.ink} fontSize={narrow ? 11 : 13}>
                {narrow && n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
                <tspan {...(narrow && n.side !== "middle" ? { x: at.x, dy: 13 } : { dx: 7 })} fill={chart.muted} className="tabular-nums">{amount(n.cents)}</tspan>
              </text>
            </g>
          );
        })}
      </svg>
    );
  }
  return (
    <div ref={box} style={{ minHeight: height }}>
      {drawing ?? (width ? <p className="text-muted">No money moved in this period.</p> : null)}
      {tip.node}
    </div>
  );
}
