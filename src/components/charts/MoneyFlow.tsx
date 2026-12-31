"use client";

import { sankey } from "d3-sankey";
import { useEffect, useRef, useState } from "react";
import { money } from "@/lib/client/format";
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
  const height = HEIGHT.flow;
  const narrow = width < 560;
  const side = narrow ? 104 : 190;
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
      .nodeId((n) => n.id).nodeWidth(flow.nodeWidth).nodePadding(narrow ? 12 : flow.nodeGap).nodeSort(null)
      .extent([[side, 22], [width - side, height - 6]])({
        nodes: nodes.map((n) => ({ ...n })),
        links: links.filter((l) => l.value > 0),
      });
    drawing = (
      <svg width={width} height={height} data-marks role="group" aria-label="Where the money came from and where it went">
        {graph.links.map((l, i) => {
          // A filled ribbon: a stroke this wide would fold over itself on a narrow screen.
          const from = (l.source as unknown as { x1: number }).x1, to = (l.target as unknown as { x0: number }).x0;
          const mid = (from + to) / 2, half = Math.max(1, l.width ?? 1) / 2, a = l.y0!, b = l.y1!;
          return (
            <path key={i} fill={l.color} opacity={flow.linkOpacity}
              d={`M${from},${a - half}C${mid},${a - half} ${mid},${b - half} ${to},${b - half}V${b + half}C${mid},${b + half} ${mid},${a + half} ${from},${a + half}Z`} />
          );
        })}
        {graph.nodes.map((n, i) => {
          const x = n.x0!, y = n.y0!, h = Math.max(1, n.y1! - y);
          const left = n.side === "from";
          const at = n.side === "middle" ? { x: x + flow.nodeWidth / 2, y: 13, anchor: "middle" as const }
            : { x: left ? x - 8 : n.x1! + 8, y: y + h / 2 + 4, anchor: left ? "end" as const : "start" as const };
          const about = { title: n.label, rows: [{ label: "Amount", value: money(n.cents) }] };
          const props = n.open ? mark(i, `${n.label}: ${money(n.cents)}`, n.open) : {};
          return (
            <g key={n.id} {...props} {...tip.bind(about)}>
              <rect x={x} y={y} width={flow.nodeWidth} height={h} rx={flow.nodeRadius} fill={n.color} />
              <text x={at.x} y={at.y} textAnchor={at.anchor} fill={chart.ink} fontSize={narrow ? 11 : 13}>
                {narrow && n.label.length > 16 ? `${n.label.slice(0, 15)}…` : n.label}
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
