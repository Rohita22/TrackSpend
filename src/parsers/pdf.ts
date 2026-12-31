import { StatementError, type PageText, type TextItem } from "./types";

type Pdfjs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let loading: Promise<Pdfjs> | null = null;

/**
 * Loads pdfjs with its worker in the same thread. Handing over the worker module here means pdfjs
 * never has to find a worker file by path, which is what breaks inside a bundled server.
 */
function loadPdfjs(): Promise<Pdfjs> {
  loading ??= (async () => {
    const g = globalThis as { pdfjsWorker?: unknown };
    // @ts-ignore -- pdfjs ships no types for its worker module
    g.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    return import("pdfjs-dist/legacy/build/pdf.mjs");
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

function looksLikePdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

export async function extractPages(pdf: Uint8Array): Promise<PageText[]> {
  if (!looksLikePdf(pdf)) throw new StatementError("not_pdf", "This file is not a PDF.");
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(pdf), // a copy: pdfjs takes the buffer over, and the caller still needs it for the hash
    verbosity: 0,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
  });
  try {
    const doc = await task.promise;
    const pages: PageText[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: TextItem[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const m = pdfjs.Util.transform(view.transform, item.transform) as number[];
        items.push({
          str: item.str,
          x: m[4]!,
          y: m[5]!,
          width: item.width,
          height: Math.hypot(m[2]!, m[3]!),
          rotated: Math.abs(m[1]!) > 0.01 * Math.abs(m[0]!),
        });
      }
      pages.push({ page: n, width: view.width, height: view.height, items });
    }
    return pages;
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "PasswordException") {
      throw new StatementError("parse_error", "This PDF is protected with a password. Save a copy without the password, then upload that copy.");
    }
    if (name === "InvalidPDFException") {
      throw new StatementError("parse_error", "This PDF is damaged and cannot be opened. Download it again and retry.");
    }
    throw new StatementError("parse_error", "This PDF could not be read. Download it again and retry.");
  } finally {
    await task.destroy();
  }
}
