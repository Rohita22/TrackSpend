import { describe, expect, it } from "vitest";
import { extractPages, parseStatement } from "./index";

/** A tiny one-page PDF, written by hand. `encrypt` adds a password dictionary that no empty password opens. */
function pdf(text: string, encrypt = false): Uint8Array {
  const stream = text ? `BT /F1 12 Tf 50 700 Td (${text}) Tj ET` : "";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Filter /Standard /V 1 /R 2 /P -4 /O <${"11".repeat(32)}> /U <${"22".repeat(32)}> >>`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return offset;
  });
  const start = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encrypt ? `/Encrypt 6 0 R /ID [<${"33".repeat(16)}> <${"33".repeat(16)}>]` : ""} >>\nstartxref\n${start}\n%%EOF`;
  return new TextEncoder().encode(out);
}

describe("PDF files", () => {
  it("gives positions from the top left and leaves the caller's bytes alone", async () => {
    const bytes = pdf("Hello there");
    const [p] = await extractPages(bytes);
    expect(p).toMatchObject({ page: 1, width: 600, height: 800 });
    expect(p!.items[0]).toMatchObject({ str: "Hello there", x: 50, y: 100, rotated: false });
    expect(bytes.length).toBeGreaterThan(100);
  });
  it.each([
    ["a picture", pdf(""), "picture_pdf", /DBS eStatement/],
    ["another document", pdf("A letter about something else, long enough to be real text."), "unknown_type", /not a statement/],
    ["a password", pdf("Secret", true), "parse_error", /password/],
    ["not a PDF", new TextEncoder().encode("date,amount\n1,2"), "not_pdf", /not a PDF/],
    ["an empty file", new Uint8Array(), "not_pdf", /not a PDF/],
    ["a broken PDF", new TextEncoder().encode("%PDF-1.4\nnothing here"), "parse_error", /damaged/],
  ])("explains %s", async (_, bytes, code, message) => {
    await expect(parseStatement(bytes)).rejects.toMatchObject({ name: "StatementError", code, message: expect.stringMatching(message) });
  });
});
