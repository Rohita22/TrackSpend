import { describe, expect, it } from "vitest";
import { allocate, formatCents, toCents } from "./money";

describe("money", () => {
  it("reads printed amounts exactly", () => {
    expect(toCents("12,345.06")).toBe(1234506);
    expect(toCents("-0.01")).toBe(-1);
    expect(toCents("-12")).toBe(-1200);
    expect(toCents("(3.50)")).toBe(-350);
    expect(() => toCents("1.234")).toThrow();
    expect(() => toCents("abc")).toThrow();
  });
  it("formats cents", () => {
    expect(formatCents(1234506)).toBe("12,345.06");
    expect(formatCents(-5)).toBe("-0.05");
  });
  it("allocates without losing a cent", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1300, [2000, 1000])).toEqual([867, 433]);
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(5, [0, 0])).toEqual([0, 0]);
  });
});
