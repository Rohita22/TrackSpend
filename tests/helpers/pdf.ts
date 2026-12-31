/** A minimal PDF writer: positioned Helvetica text only, no dependency. */

export interface TextItem {
  x: number;
  y: number;
  text: string;
  /** When true, `x` is the right edge of the text. */
  right?: boolean;
  /** Overrides the page's font size. */
  size?: number;
}

/** Helvetica advance widths (1/1000 em) for the characters that get right-aligned. */
const WIDTHS: Record<string, number> = {
  ",": 278, ".": 278, "-": 333, " ": 278, "(": 333, ")": 333, S: 667, G: 778, D: 722,
};
const textWidth = (text: string, size: number) =>
  ([...text].reduce((sum, c) => sum + (WIDTHS[c] ?? 556), 0) * size) / 1000;

const escape = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

export function writePdf(
  pages: TextItem[][],
  { width, height, size }: { width: number; height: number; size: number },
): Uint8Array {
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>`;
  objects[2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  pages.forEach((items, i) => {
    const id = pageIds[i]!;
    const stream = items
      .map((t) => {
        if (/[^\x20-\x7e]/.test(t.text)) throw new Error("Synthetic PDFs are ASCII only");
        const own = t.size ?? size;
        const x = t.right ? t.x - textWidth(t.text, own) : t.x;
        return `BT /F1 ${own} Tf ${x.toFixed(2)} ${t.y.toFixed(2)} Td (${escape(t.text)}) Tj ET`;
      })
      .join("\n");
    objects[id - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objects[id] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}
