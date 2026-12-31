/**
 * No file git would track may hold account numbers, names or address lines from the real statements.
 * The strings are derived from samples/ at run time and are never printed.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { hasSamples, readPdf, ROOT, samplePaths } from "../helpers/samples";

/** The user's own brief: not checked, only reported. */
const USERS_OWN = "expense-tracker-prompt.md";

interface Secret { kind: "account number" | "name" | "address"; pattern: RegExp }
interface Item { text: string; x: number; y: number; page: number }

async function items(path: string): Promise<Item[]> {
  const task = getDocument({ data: readPdf(path), verbosity: 0 });
  const doc = await task.promise;
  const out: Item[] = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const content = await (await doc.getPage(page)).getTextContent();
    for (const i of content.items) {
      if ("str" in i && i.str.trim()) out.push({ text: i.str.trim(), x: i.transform[4], y: i.transform[5], page });
    }
  }
  await task.destroy();
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-token match, any case, any run of spaces or commas between words. */
const phrase = (s: string) =>
  new RegExp(`(?<![A-Za-z0-9])${s.split(/[\s,]+/).filter(Boolean).map(esc).join("[\\s,]+")}(?![A-Za-z0-9])`, "i");

async function secrets(): Promise<Secret[]> {
  const found = new Map<string, Secret>();
  const add = (kind: Secret["kind"], value: string) => {
    const v = value.trim();
    if (v.length >= 4) found.set(`${kind}:${v.toUpperCase()}`, { kind, pattern: phrase(v) });
  };
  const holder = new Set<string>();
  const people: string[] = [];

  for (const path of samplePaths()) {
    const all = await items(path);
    for (const [index, it] of all.entries()) {
      // Account numbers: after "Account No.", in DBS 3-6-1 form, or the cell under Tiger's "Account" header.
      for (const m of it.text.matchAll(/(?:Account No\.?\s*)(\d[\d-]{6,})|\b(\d{3}-\d{5,6}-\d)\b/g)) {
        const number = (m[1] ?? m[2])!;
        add("account number", number);
        add("account number", number.replaceAll("-", ""));
      }
      if (it.text === "Account" && it.page === 1) {
        const under = all.find((o) => o.page === 1 && Math.abs(o.x - it.x) < 3 && o.y < it.y && it.y - o.y < 50);
        if (under && /^\d{6,}$/.test(under.text)) add("account number", under.text);
      }
      // Tiger's address cell.
      if (it.text === "Address" && it.page === 1) {
        const under = all.filter((o) => o.page === 1 && Math.abs(o.x - it.x) < 3 && o.y < it.y && it.y - o.y < 60);
        for (const u of under) {
          add("address", u.text);
          for (const part of u.text.split(",")) if (part.trim().length >= 10) add("address", part);
        }
      }
      // The holder's address block: the lines above "SINGAPORE nnnnnn", the topmost being the name.
      const postal = it.text.match(/^SINGAPORE\s+(\d{6})$/);
      if (postal) {
        add("address", it.text);
        add("address", postal[1]!);
        const block = all
          .filter((o) => o.page === it.page && Math.abs(o.x - it.x) < 3 && o.y > it.y && o.y - it.y < 55)
          .sort((a, b) => b.y - a.y);
        const [name, ...lines] = block;
        if (name) {
          add("name", name.text);
          for (const token of name.text.split(/\s+/)) if (token.length >= 4) holder.add(token.toUpperCase());
        }
        for (const l of lines) {
          add("address", l.text);
          const street = l.text.replace(/^(BLK\s+)?\d+[A-Z]?\s+/i, "");
          if (street !== l.text && street.length >= 8) add("address", street);
        }
      }
      // Other people: PayNow to a mobile, money coming in, and DBS "IB:" lines.
      const incoming = it.text.match(/^from\s+(?:Dad\s+|Mum\s+|Mom\s+)?(.+)$/i)?.[1];
      const toMobile = /PayNow-Mobile/i.test(all[index - 1]?.text ?? "") ? it.text.match(/^to\s+(.+)$/i)?.[1] : undefined;
      const ib = it.text.match(/^IB:\s*(.+)$/)?.[1];
      for (const person of [incoming, toMobile, ib]) {
        if (person && /[A-Z]{3}/.test(person) && !/\b(PTE|LTD|BROKERS|BANK)\b/i.test(person)) people.push(person);
      }
    }
  }
  for (const person of people) add("name", person);
  // Family: whoever shares a name with the holder, and the shared name itself.
  for (const person of people) {
    const tokens = person.toUpperCase().split(/\s+/);
    if (tokens.some((t) => holder.has(t))) for (const t of tokens) if (t.length >= 4 && !/X{2}/.test(t)) add("name", t);
  }
  for (const token of holder) add("name", token);
  return [...found.values()];
}

/** Files git would track. Works before `git init` too, through a throwaway repository. */
function trackedFiles(): string[] {
  const scratch = mkdtempSync(join(tmpdir(), "trackspend-git-"));
  try {
    const run = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    let prefix: string[] = [];
    try {
      run(["rev-parse", "--is-inside-work-tree"]);
    } catch {
      execFileSync("git", ["init", "--quiet", "--bare", scratch]);
      prefix = [`--git-dir=${scratch}`, `--work-tree=${ROOT}`];
    }
    return run([...prefix, "ls-files", "-co", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function scan(file: string, list: Secret[]): string[] {
  const path = join(ROOT, file);
  let bytes: Buffer;
  try {
    if (!statSync(path).isFile()) return [];
    bytes = readFileSync(path);
  } catch {
    return []; // removed while the test ran
  }
  const hits: string[] = [];
  bytes.toString("utf8").split("\n").forEach((line, i) => {
    for (const s of list) if (s.pattern.test(line)) hits.push(`${file}:${i + 1} (${s.kind})`);
  });
  return [...new Set(hits)];
}

describe("privacy", () => {
  it("never tracks samples, data, backups or PDFs", () => {
    expect(trackedFiles().filter((f) => /^(samples|data|backups)\/|\.(pdf|db)$/i.test(f))).toEqual([]);
  });

  it.skipIf(!hasSamples)("no tracked file holds account numbers, names or address lines from the samples", async () => {
    const list = await secrets();
    for (const kind of ["account number", "name", "address"] as const) {
      expect(list.some((s) => s.kind === kind), `could not derive any ${kind} from samples/`).toBe(true);
    }
    const brief = scan(USERS_OWN, list);
    console.log(brief.length ? `Note, ${USERS_OWN} (the user's own file, not failed): ${brief.join(", ")}` : `${USERS_OWN}: no personal strings found`);
    expect(trackedFiles().filter((f) => f !== USERS_OWN).flatMap((f) => scan(f, list))).toEqual([]);
  });
});
