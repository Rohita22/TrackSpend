import type { CleanedMerchant, Direction, MerchantKind } from "../shared/types";
import { cleanName, displayName, joinWrapped, toKey } from "./names";

export interface CleanInput {
  rawText: string;
  bankType: string;
  direction: Direction;
}

type System = NonNullable<CleanedMerchant["system"]>;

const COMPANY = /\b(PTE|LTD|LIMITED|LLP|INC|CORP|BANK|BROKERS|SCHOOL|UNIVERSITY|COMPANY|SERVICES|ENTERPRISE)\b|PTELTD/i;
const END_OF_PAYEE = /^(OTHR|REF\b|VALUE DATE)/i;
/** Lines that never hold a name: dates, terminal IDs, references, value dates. */
const NOISE_LINE =
  /^(\d{1,2}\/\d{1,2}\/\d{2,4}|[\d\s_\-/.]+|NETS QR PURCHASE|VALUE DATE.*|OTHR\b.*|REF\b.*|FT\d{4,}\w*|[SDO])$/i;
const PURPOSE_CODE = /^(SALA|BONU|COMM|SUPP|OTHR|PENS|DIVI|INTC|GOVT|TAXS|REFU)$/i;

function make(name: string, kind: MerchantKind, paymentType: string): CleanedMerchant {
  return { name, key: toKey(name), kind, paymentType, system: null };
}

function systemRow(system: System, name: string, paymentType: string): CleanedMerchant {
  return { name, key: `system:${system}`, kind: "system", paymentType, system };
}

/** Tiger Brokers only when the payee is that company, not any text with "tiger" in it. */
function named(raw: string, kind: MerchantKind, paymentType: string, fallback: string): CleanedMerchant {
  const name = displayName(cleanName(raw)) || displayName(fallback.trim()) || "Unknown";
  const result = make(name, kind, paymentType);
  if (!result.key) result.key = `unknown:${raw.trim().toLowerCase() || fallback.toLowerCase()}`;
  const transfer = ["PayNow", "GIRO", "Bank transfer", "Manual"].includes(paymentType);
  if (transfer && result.key === "tigerbrokers") {
    return { ...result, name: "Tiger Brokers", kind: "business", system: "tiger" };
  }
  return result;
}

export function cleanMerchant({ rawText, bankType, direction }: CleanInput): CleanedMerchant {
  const all = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
  const type = bankType.trim();

  // Added by hand: the text is just the merchant name.
  if (all.length === 0 || (all.length === 1 && !type)) {
    return named(all[0] ?? type, "business", "Manual", all[0] ?? type);
  }

  const lines = all[0]!.toUpperCase() === type.toUpperCase() ? all.slice(1) : all;
  const head = (type || all[0]!).toUpperCase();
  const text = [head, ...lines].join("\n");
  const out = direction === "out";

  if (/CONVERSION FEE|CCY CONVERSION/i.test(head) && out) return systemRow("conversion_fee", "Currency conversion fee", "Fee");
  if (/CASH WITHDRAWAL|\bATM\b/i.test(head) && out) return systemRow("atm", "ATM withdrawal", "ATM");
  if (/CASH REBATE/i.test(head) && !out) return systemRow("rebate", "Cash rebate", "Rebate");
  if (!out && (/^INTEREST/.test(head) || /SAVE BOOSTER|SAVE BONUS|BONUS INTEREST|INTEREST (CREDIT|EARNED)/i.test(text))) {
    return systemRow("interest", "Bank interest", "Interest");
  }

  const card = lines.findIndex((l) => /\b(?:x{2,}|\*{4})[- ]?\d{4}\b/i.test(l));
  const nets = /NETS|^POS\b/.test(head);
  if (card >= 0 || /DEBIT PURCHASE|CARD/.test(head) || nets) {
    const paymentType = /NETS QR/.test(head) ? "NETS QR" : nets ? "NETS" : "Debit card";
    const rest = (card >= 0 ? lines.slice(card) : lines).filter((l) => !NOISE_LINE.test(l));
    return named(joinWrapped(rest), "business", paymentType, head);
  }

  const paynow = /PayNow/i.test(text);
  const giro = /GIRO/.test(head);
  const paymentType = paynow ? "PayNow" : giro ? "GIRO" : /TRANSFER|PAYMENT/.test(head) ? "Bank transfer" : "Other";

  // "to NAME" / "from NAME", possibly wrapped onto the next line.
  const payeeAt = lines.findIndex((l) => /^(to|from)\s+\S/i.test(l));
  if (payeeAt >= 0) {
    const first = lines[payeeAt]!;
    const parts = [first.replace(/^(to|from)\s+/i, "")];
    const byMobile = /PayNow-(Mobile|NRIC)/i.test(text);
    // A short first line was not wrapped, so what follows is a message, not more of the name.
    let previous = first;
    for (const next of lines.slice(payeeAt + 1)) {
      if (byMobile || previous.length < 24 || END_OF_PAYEE.test(next)) break;
      parts.push(next);
      previous = next;
    }
    const payee = joinWrapped(parts);
    const toBusiness = /PayNow-(UEN|QR)/i.test(text) || giro || COMPANY.test(payee) || /^tiger\s?brokers/i.test(payee);
    const kind: MerchantKind = !byMobile && toBusiness ? "business" : "person";
    if (kind === "person") {
      const name = displayName(payee.replace(/\s+/g, " ").trim(), true);
      return make(name, "person", paymentType);
    }
    return named(payee, kind, paymentType, head);
  }

  const ib = lines.map((l) => /^IB\s*:\s*(.+)$/i.exec(l)).find(Boolean);
  if (ib) {
    const payee = ib[1]!.trim();
    if (COMPANY.test(payee)) return named(payee, "business", paymentType, head);
    return make(displayName(payee, true), "person", paymentType);
  }

  const rest = lines.filter((l) => !NOISE_LINE.test(l));
  if (giro) {
    const payer = rest.filter((l) => !PURPOSE_CODE.test(l) && !/^\S*\d+_\S*$/.test(l));
    return named(payer[0] ?? "", "business", paymentType, head);
  }

  const words = rest.filter((l) => l.toUpperCase() !== head);
  const result = named(joinWrapped(words), "business", paymentType, head);
  // A bank's own row that is not one we know: it will be asked about.
  if (/FEE|CHARGE|INTEREST|REBATE|CREDIT ADVICE|DEBIT ADVICE|ADJUSTMENT|REVERSAL/.test(head)) {
    result.kind = "system";
  }
  return result;
}
