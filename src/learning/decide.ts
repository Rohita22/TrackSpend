import type { CleanedMerchant, Decision, Direction, MerchantKnowledge, Treatment } from "../shared/types";
import { similarMerchant } from "./similar";

export interface DecideInput {
  direction: Direction;
  cleaned: CleanedMerchant;
  /** What is known about this merchant for this direction. */
  known: MerchantKnowledge | null;
  others: MerchantKnowledge[];
  systemCategories: { investment: number; cash: number; fees: number; interest: number };
  categoryName: (id: number) => string;
}

interface Pick {
  categoryId: number | null;
  treatment: Treatment;
}

interface Choice extends Pick {
  date: string;
}

/** Spending, income and investment need a category; without one there is nothing to file. */
function incomplete(c: Pick): boolean {
  return c.categoryId === null && (c.treatment === "normal" || c.treatment === "investment");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function day(iso: string): string {
  const [, month, date] = iso.split("-").map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]}`;
}

function latestChoice(known: MerchantKnowledge | null): Choice | null {
  if (!known) return null;
  // Filings are all newer than the rule.
  const filing = known.filings.at(-1);
  if (filing) return filing;
  return known.rule ? { ...known.rule, date: known.rule.setOn } : null;
}

export function decide(input: DecideInput): Decision {
  const { cleaned, known, systemCategories, categoryName } = input;
  const name = known?.name ?? cleaned.name;
  const kind = known?.kind ?? cleaned.kind;

  const label = (c: Pick) =>
    c.treatment === "pass_through" ? "pass-through"
    : c.treatment === "own_transfer" ? "an own transfer"
    : c.treatment === "payback" ? "a payback"
    : c.categoryId === null ? "having no category"
    : categoryName(c.categoryId);
  const ask = (c: Pick | null, reason: string): Decision => ({
    action: "ask",
    suggestedCategoryId: c?.categoryId ?? null,
    suggestedTreatment: c?.treatment ?? null,
    reason,
  });
  /** Files the choice, unless it is one that only you can complete. */
  const file = (c: Pick, reason: string): Decision => {
    if (incomplete(c)) return ask(c, `I have no category saved for ${name}. Please choose one.`);
    // These two need the matching row, which only you can pick.
    if (c.treatment === "payback" || c.treatment === "own_transfer") {
      return ask(c, `${reason}. Please choose the matching transaction for this one.`);
    }
    return {
      action: "file",
      categoryId: c.treatment === "pass_through" ? null : c.categoryId,
      treatment: c.treatment,
      reason,
    };
  };

  const system =
    cleaned.system === null ? null
    : cleaned.system === "tiger" ? { categoryId: systemCategories.investment, treatment: "investment" as const, why: "is your broker" }
    : cleaned.system === "atm" ? { categoryId: systemCategories.cash, treatment: "normal" as const, why: "is cash you took out" }
    : cleaned.system === "conversion_fee" ? { categoryId: systemCategories.fees, treatment: "normal" as const, why: "is a bank fee" }
    : { categoryId: systemCategories.interest, treatment: "normal" as const, why: "is money the bank paid you" };

  const latest = latestChoice(known);
  const before = latest ? ` Last time you chose ${label(latest)}, on ${day(latest.date)}.` : "";

  if (kind === "person") return ask(latest, `${name} is a person, so I always ask.${before}`);
  if (known?.alwaysAsk) return ask(latest ?? system, `You asked me to always ask about ${name}.${before}`);

  if (known?.rule) {
    const rule = known.rule;
    return file(rule, `You set ${name} to always be ${label(rule)} on ${day(rule.setOn)}`);
  }

  const filings = known?.filings ?? [];
  const last = filings.at(-1);
  if (last) {
    const same = filings.every((f) => f.categoryId === last.categoryId && f.treatment === last.treatment);
    // For the bank's own rows and the broker, your latest correction wins.
    if (same || system) return file(last, `You filed ${name} as ${label(last)} on ${day(last.date)}`);
    if (incomplete(last)) return file(last, "");
    return ask(last, `You have filed ${name} in different ways, last as ${label(last)} on ${day(last.date)}`);
  }

  if (system) return file(system, `${name} ${system.why}, so it goes to ${label(system)}`);

  const similar = similarMerchant(cleaned.key, input.others.filter((o) => o.kind !== "person"));
  if (similar) {
    const choice = latestChoice(similar.match);
    if (choice && !incomplete(choice)) {
      return ask(choice, `${name} is new but looks like ${similar.match.name}, which you filed as ${label(choice)} on ${day(choice.date)}`);
    }
  }
  return ask(null, `I have not seen ${name} before`);
}
