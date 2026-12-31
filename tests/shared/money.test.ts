/** Contract invariants for the money helpers. */
import { describe, expect, it } from "vitest";
import { allocate, formatCents, toCents } from "@/shared/money";

const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

describe("money helpers", () => {
  it("round-trips every cent amount, including the statement figures", () => {
    for (const c of [0, 1, -1, 99, 100, 1_234_506, 1_222_222, -4321, 123_456_789_012]) {
      expect(toCents(formatCents(c))).toBe(c);
    }
    expect(toCents("12,345.06")).toBe(1_234_506);
    expect(toCents("10,000")).toBe(1_000_000);
    expect(toCents("-12")).toBe(-1200);
  });

  it("refuses anything that is not an exact amount of cents", () => {
    for (const bad of ["", "abc", "1.005", "1.2.3", "SGD 1.00"]) expect(() => toCents(bad), bad).toThrow();
  });

  it("splits a payback over split parts so the parts add up exactly", () => {
    expect(allocate(2000, [7500, 2500])).toEqual([1500, 500]);
    for (let total = 0; total <= 300; total++) {
      for (const weights of [[1, 1, 1], [3333, 3333, 3334], [1, 999], [500]]) {
        const parts = allocate(total, weights);
        expect(sum(parts)).toBe(total);
        for (const [i, p] of parts.entries()) {
          expect(Math.abs(p - (total * weights[i]!) / sum(weights))).toBeLessThan(1);
        }
      }
    }
  });

  it("adds and subtracts displayed amounts exactly", () => {
    const c = toCents;
    expect(c("20,111.11") - c("12,222.22") + c("3,333.44")).toBe(c("11,222.33"));
    expect(c("12,222.22") - c("10,000.00")).toBe(c("2,222.22"));
    expect(c("2,222.22") - 2 * c("1,000.00")).toBe(c("222.22"));
    expect(c("10.10") + c("20.20") + c("0.01") + c("3.03")).toBe(c("33.34"));
    expect(c("33.34") - c("77.77")).toBe(c("-44.43"));
  });
});
