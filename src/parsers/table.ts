import { joinItems, right, type Line } from "./layout";
import type { TextItem } from "./types";

/** A column read from a printed header, whose title may wrap over several lines. */
export interface Column {
  title: string;
  left: number;
  right: number;
}

/** Lines that belong together, e.g. one table row with wrapped cells. */
export interface Block {
  page: number;
  lines: Line[];
}

/** Splits a page into blocks at vertical gaps larger than `gap`. */
export function toBlocks(lines: Line[], gap: number): Block[] {
  const blocks: Block[] = [];
  let previous: number | null = null;
  for (const l of lines) {
    if (previous === null || l.y - previous > gap) blocks.push({ page: l.page, lines: [] });
    blocks.at(-1)!.lines.push(l);
    previous = l.y;
  }
  return blocks;
}

export function readColumns(block: Block): Column[] {
  const groups: { items: { item: TextItem; line: number }[]; left: number; right: number }[] = [];
  block.lines.forEach((l, line) => {
    for (const item of l.items) {
      const hits = groups.filter((g) => item.x < g.right && right(item) > g.left);
      const target = hits[0] ?? { items: [], left: Infinity, right: -Infinity };
      if (!hits.length) groups.push(target);
      for (const g of hits.slice(1)) {
        target.items.push(...g.items);
        target.left = Math.min(target.left, g.left);
        target.right = Math.max(target.right, g.right);
        groups.splice(groups.indexOf(g), 1);
      }
      target.items.push({ item, line });
      target.left = Math.min(target.left, item.x);
      target.right = Math.max(target.right, right(item));
    }
  });
  return groups
    .sort((a, b) => a.left - b.left)
    .map((g) => ({
      title: g.items.sort((a, b) => a.line - b.line || a.item.x - b.item.x).map((i) => i.item.str.trim()).join(" "),
      left: g.left,
      right: g.right,
    }));
}

/** Cells line up with their header's left or right edge. Anything else goes to the nearest column. */
function columnOf(item: TextItem, columns: Column[]): Column {
  const l = item.x;
  const r = right(item);
  const edge = (c: Column) => Math.min(Math.abs(c.right - r), Math.abs(c.left - l));
  const aligned = columns.filter((c) => edge(c) <= 4).sort((a, b) => edge(a) - edge(b))[0];
  if (aligned) return aligned;
  const distance = (c: Column) => Math.max(c.left - r, l - c.right, -Math.min(r, c.right) + Math.max(l, c.left));
  return [...columns].sort((a, b) => distance(a) - distance(b))[0]!;
}

export class Row {
  private cells = new Map<Column, string[]>();

  constructor(
    readonly block: Block,
    private columns: Column[],
  ) {
    for (const line of block.lines) {
      const perColumn = new Map<Column, TextItem[]>();
      for (const item of line.items) {
        const c = columnOf(item, columns);
        perColumn.set(c, [...(perColumn.get(c) ?? []), item]);
      }
      for (const [c, items] of perColumn) this.cells.set(c, [...(this.cells.get(c) ?? []), joinItems(items)]);
    }
  }

  /** This row with the rest of it, printed on the next page under the same header. */
  with(rest: Row): Row {
    const row = new Row({ page: this.block.page, lines: [...this.block.lines, ...rest.block.lines] }, this.columns);
    row.cells = new Map(this.columns.map((c) => [c, [...(this.cells.get(c) ?? []), ...rest.lines(c.title)]]));
    return row;
  }

  /** The printed lines of a cell, top to bottom. Empty when the column or cell is missing. */
  lines(title: RegExp | string): string[] {
    const c = this.columns.find((x) => (typeof title === "string" ? x.title === title : title.test(x.title)));
    return (c && this.cells.get(c)) ?? [];
  }

  text(title: RegExp): string {
    return this.lines(title).join(" ");
  }

  get page(): number {
    return this.block.page;
  }
}

export const blockText = (b: Block) => b.lines.map((l) => joinItems(l.items)).join("\n");
