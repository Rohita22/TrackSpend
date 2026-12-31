import { describe, expect, it } from "vitest";
import * as f from "./format";

describe("format", () => {
  it("writes amounts from cents", () => {
    expect(f.money(123456)).toBe("S$1,234.56");
    expect(f.money(-1200, "USD")).toBe("\u2212US$12.00");
    expect(f.flow(1050, "out")).toBe("\u221210.50");
    expect(f.flow(1050, "in")).toBe("+10.50");
    expect([f.shortAmount(86000), f.shortAmount(123400), f.shortAmount(1234000)]).toEqual(["860", "1.2k", "12k"]);
    expect([f.percent(1, 3), f.percent(0, 0)]).toEqual([33.3, 0]);
    expect([f.plural(1, "card"), f.plural(2, "card")]).toEqual(["1 card", "2 cards"]);
  });

  it("writes dates, and Singapore time for instants", () => {
    expect(f.dateLabel("2026-10-08")).toBe("8 Oct 2026");
    expect(f.weekdayLabel("2026-10-08")).toBe("Thu 8 Oct 2026");
    expect(f.monthLabel("2026-10")).toBe("October 2026");
    expect(f.instantLabel("2026-11-09T06:04:17Z")).toBe("9 Nov 2026, 14:04");
    expect(f.singaporeTime("2026-12-31T16:30:00Z")).toEqual({ date: "2027-01-01", time: "00:30" });
  });

  it("names periods", () => {
    expect(f.periodName("2026-10-01", "2026-10-31")).toBe("October 2026");
    expect(f.periodName("2026-01-01", "2026-12-31")).toBe("2026");
    expect(f.periodName("2026-07-01", "2026-09-30")).toBe("July to September 2026");
    expect(f.periodName("2026-07-03", "2026-09-30")).toBe("3 Jul to 30 Sep 2026");
    expect(f.periodName("2025-12-03", "2026-01-30")).toBe("3 Dec 2025 to 30 Jan 2026");
    expect(f.periodName("2026-10-08", "2026-10-08")).toBe("8 Oct 2026");
  });

  it("says how a headline changed", () => {
    const headline = {
      spentCents: 5000, inCents: 100, investedCents: 0,
      previous: { from: "2026-09-01", to: "2026-09-30", spentCents: 4000, inCents: 100, investedCents: 200 },
    };
    const of = (key: "spentCents" | "inCents" | "investedCents") => f.change(headline, key, "2026-10-01", "2026-10-31");
    expect(of("spentCents")).toEqual({ direction: "up", text: "S$10.00 more than September" });
    expect(of("inCents").text).toBe("Same as September");
    expect(of("investedCents")).toEqual({ direction: "down", text: "S$2.00 less than September" });
    expect(f.change({ ...headline, previous: null }, "inCents", "2026-10-01", "2026-10-31").direction).toBe("none");
    expect(f.previousName(headline.previous, "2026-10-02", "2026-10-09")).toBe("the period before");
  });

  it("labels how a row is filed", () => {
    const base = { status: "filed" as const, categoryId: null, treatment: "normal" as const, splits: [] };
    expect(f.classLabel({ ...base, status: "unreviewed" }, String)).toBe("Not reviewed yet");
    expect(f.classLabel({ ...base, treatment: "own_transfer" }, String)).toBe("Own transfer");
    expect(f.classLabel({ ...base, categoryId: 2 }, () => "Groceries")).toBe("Groceries");
  });
});
