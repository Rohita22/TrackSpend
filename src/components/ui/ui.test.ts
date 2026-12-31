import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { heatLevel, niceTicks, wholeAmount } from "../charts/theme";
import { categoryColor, categoryInitials, categoryKeys, contrast, nextCategoryColor, readable, SURFACE, tintOf } from "./categories";
import { parseAmount } from "./Field";
import { addMonths, addMonthsToDate, formatDate, formatMoney, formatMonth, weekday } from "./format";

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
const themes = ["light", "dark"] as const;
const token = (name: string, theme: "light" | "dark") => {
  const m = new RegExp(`--${name}: light-dark\\((#\\w{6}), (#\\w{6})\\)`).exec(css);
  if (!m) throw new Error(`No token --${name}`);
  return m[theme === "light" ? 1 : 2]!;
};
const slots = Array.from({ length: 26 }, (_, i) => `cat-${i + 1}`);

describe("colours", () => {
  it.each(themes)("text on its backgrounds has 4.5:1 in %s", (t) => {
    const pairs = [["ink", "bg"], ["ink", "surface"], ["ink", "selected"], ["muted", "bg"], ["muted", "rail"], ["muted", "sunken"], ["muted", "raised"], ["muted", "hover-raised"],
      ["muted", "selected"], ["accent-ink", "selected"], ["accent-ink", "bg"], ["accent-ink", "raised"], ["on-accent", "accent"], ["on-accent", "accent-ink"], ["warn", "bg"], ["ok", "bg"], ["ink", "paper"], ["tip-ink", "tip"], ["ink", "heat-4"]] as const;
    expect(pairs.filter(([a, b]) => contrast(token(a, t), token(b, t)) < 4.5)).toEqual([]);
  });
  it.each(themes)("category drawings have 3:1 and letters 4.5:1 on their pale square in %s", (t) => {
    const low = (names: string[], least: number) => names.filter((n) => contrast(token(n, t), tintOf(token(n, t), t)) < least);
    expect(low(slots.slice(0, 18), 3)).toEqual([]);
    expect(low([...slots.slice(18), "bank-ocbc", "bank-dbs", "bank-tiger"], 4.5)).toEqual([]);
  });
  it.each(themes)("series and controls have 3:1 on the page in %s", (t) => {
    const names = [...Array.from({ length: 7 }, (_, i) => `series-${i + 1}`), "control", "money-in", "money-out", "money-invested"];
    expect(names.filter((n) => contrast(token(n, t), token("surface", t)) < 3)).toEqual([]);
  });
  it("matches the surface and tint used in categories.ts", () => {
    for (const t of themes) expect(token("surface", t)).toBe(SURFACE[t]);
    expect(css).toContain("--tint: 13%");
    expect(css).toContain("--tint: 17%");
  });
  it.each(["#ffff00", "#000000", "#ffffff", "#ff0000", "#0000ff", "#7f7f7f"])("keeps the user's own colour %s readable", (hex) => {
    for (const t of themes) { const c = readable(hex, t); expect(contrast(c, tintOf(c, t))).toBeGreaterThanOrEqual(4.5); }
  });
  it("resolves stored colours", () => {
    expect(categoryColor("cat-3")).toBe("var(--cat-3)");
    expect(categoryColor("#336699")).toMatch(/^light-dark\(#\w{6}, #\w{6}\)$/);
    expect(categoryColor("cat-99")).toBe("var(--unreviewed)");
    expect(categoryColor("red;}")).toBe("var(--unreviewed)");
    expect(nextCategoryColor([{ color: "cat-1" }, { color: "cat-19" }])).toBe("cat-20");
  });
});

describe("categories", () => {
  it("makes two letters", () => {
    expect(["Pets", "Date night", "  a  ", "R&D costs", "!"].map(categoryInitials)).toEqual(["PE", "DN", "A", "RC", "?"]);
  });
  it("keeps the fixed keys and gives new ones a free letter", () => {
    const keys = categoryKeys([{ id: 1, name: "Food & Drinks" }, { id: 11, name: "Cash" }, { id: 19, name: "Dogs" }, { id: 20, name: "Dance" }, { id: 21, name: "Pets" }]);
    expect([...keys]).toEqual([[1, "1"], [11, "C"], [19, "D"], [20, "E"], [21, "T"]].map(([k, v]) => [k, k === 21 ? "G" : v]));
  });
});

describe("amounts and dates", () => {
  it("reads typed amounts as whole cents", () => {
    expect(["4.50", "1,234.56", "S$12", ".5", "4.505", "abc", "", "-3"].map((t) => parseAmount(t))).toEqual([450, 123456, 1200, 50, null, null, null, null]);
    expect(parseAmount("-3", true)).toBe(-300);
  });
  it("writes amounts", () => {
    expect([formatMoney(-123456, "SGD"), formatMoney(5, "USD"), formatMoney(100, "MYR"), wholeAmount(131234)]).toEqual(["\u2212S$1,234.56", "US$0.05", "MYR 1.00", "1,312"]);
  });
  it("moves through the calendar", () => {
    expect([addMonths("2026-01", -1), addMonths("2026-11", 14), addMonthsToDate("2026-01-31", 1), formatDate("2026-11-03"), formatMonth("2026-11")])
      .toEqual(["2025-12", "2028-01", "2026-02-28", "3 Nov 2026", "November 2026"]);
    expect(weekday("2026-11-02")).toBe(0);
  });
  it("shades days and places axis steps", () => {
    const days = [0, 100, 200, 300, 400];
    expect(days.map((d) => heatLevel(d, days))).toEqual([0, 1, 2, 3, 4]);
    expect(niceTicks(131234)).toEqual([0, 50000, 100000, 150000]);
    expect(niceTicks(0)).toEqual([0, 100]);
  });
});
