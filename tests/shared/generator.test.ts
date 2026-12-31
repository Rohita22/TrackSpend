/** The made-up statement writer must produce real, readable PDFs, or the behaviour tests mean nothing. */
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { card, dbsPdf, fromPerson, ocbcPdf, type Row } from "../helpers/statements";

async function read(pdf: Uint8Array) {
  const task = getDocument({ data: pdf.slice(), verbosity: 0 });
  const doc = await task.promise;
  const pages: { text: string; x: number; y: number; right: number }[][] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    pages.push(content.items.flatMap((i) => ("str" in i && i.str.trim()
      ? [{ text: i.str, x: i.transform[4] as number, y: i.transform[5] as number, right: (i.transform[4] as number) + i.width }]
      : [])));
  }
  await task.destroy();
  return pages;
}

const rows: Row[] = [card("2025-01-02", "MADE UP (SHOP)", 1234), fromPerson("2025-01-03", "PERSON PLACEHOLDER", 500)];

describe("synthetic statements", () => {
  it.each([["OCBC", ocbcPdf, 379, 464, 561], ["DBS", dbsPdf, 395, 474, 548]] as const)(
    "%s: amounts sit in their columns and balances add up",
    async (_, make, outRight, inRight, balanceRight) => {
      const items = (await read(make({ month: "2025-01", opening: 10_000, rows }))).flat();
      const at = (text: string) => items.filter((i) => i.text === text);
      expect(at("12.34")[0]!.right).toBeCloseTo(outRight, 0);
      expect(at("5.00")[0]!.right).toBeCloseTo(inRight, 0);
      expect(at("87.66")[0]!.right).toBeCloseTo(balanceRight, 0);
      expect(at("92.66").length).toBeGreaterThan(0);
      expect(items.some((i) => i.text.includes("MADE UP (SHOP)"))).toBe(true);
    },
  );

  it("paginates long statements and repeats the column headers", async () => {
    const many = Array.from({ length: 30 }, (_, i) => card(`2025-01-${String((i % 28) + 1).padStart(2, "0")}`, "BULK SHOP", 100));
    const pages = await read(ocbcPdf({ month: "2025-01", opening: 100_000, rows: many }));
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page.some((i) => i.text === "Withdrawal")).toBe(true);
    expect(pages.flat().filter((i) => i.text === "DEBIT PURCHASE")).toHaveLength(30);
  });

  it("is deterministic, and the altered version changes only one printed amount", async () => {
    const spec = { month: "2025-01", opening: 10_000, rows };
    expect(ocbcPdf(spec)).toEqual(ocbcPdf(spec));
    const a = (await read(ocbcPdf(spec))).flat().map((i) => i.text);
    const b = (await read(ocbcPdf({ ...spec, alter: { row: 1, by: 1 } }))).flat().map((i) => i.text);
    expect(a.map((t, i) => [t, b[i]]).filter(([x, y]) => x !== y)).toEqual([["12.34", "12.35"]]);
  });
});
