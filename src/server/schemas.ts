/** Request shapes. */
import Decimal from "decimal.js";
import { z } from "zod";
import type { InvestmentTable } from "@/shared/types";
import { isDate } from "./dates";

const id = z.number().int().positive();
const cents = z.number().int().min(-1e15).max(1e15);
const positiveCents = z.number().int().positive("Give an amount above zero.").max(1e15);
const feeCents = z.number().int().min(0).max(1e15);
const date = z.string().refine(isDate, "Use a date like 2026-11-30.");
const name = z.string().trim().min(1, "The name is empty.").max(200);
export const treatment = z.enum(["normal", "investment", "pass_through", "own_transfer", "payback"]);
export const direction = z.enum(["in", "out"]);

const fileFields = {
  categoryId: id.nullable(),
  treatment,
  personName: z.string().max(200).nullable().optional(),
  note: z.string().max(2000).nullable().optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
  splits: z.array(z.object({ categoryId: id, amountCents: positiveCents, note: z.string().max(2000).nullable().optional() }))
    .max(50).optional(),
  paybackLinks: z.array(z.object({ expenseTxId: id, amountCents: positiveCents })).max(100).optional(),
};
export const fileInput = z.object({ ...fileFields, categoryId: fileFields.categoryId.default(null) });

export const newTransaction = fileInput.extend({ accountId: id, date, direction, amountCents: positiveCents, merchantName: name });

export const transactionEdit = z.object(fileFields).partial().extend({
  merchantName: name.optional(),
  scope: z.enum(["once", "always"]).optional(),
  updatePast: z.boolean().optional(),
  date: date.optional(),
  amountCents: positiveCents.optional(),
  direction: direction.optional(),
  accountId: id.optional(),
});

export const bulk = z.object({
  ids: z.array(id).min(1, "Select at least one transaction.").max(10000),
  categoryId: id.optional(),
  treatment: treatment.optional(),
  addTags: z.array(z.string().max(100)).max(50).optional(),
  personName: z.string().max(200).nullable().optional(),
});

const int = z.coerce.number().int();
export const pastQuery = z.object({ categoryId: int.positive().optional(), treatment: treatment.optional() });
const account = z.union([z.literal("all"), int.positive()]);

export const txFilter = z.object({
  accountId: account.optional(),
  from: date.optional(),
  to: date.optional(),
  q: z.string().max(200).optional(),
  categoryId: int.optional(),
  personId: int.optional(),
  tagId: int.optional(),
  merchantId: int.optional(),
  treatment: treatment.optional(),
  direction: direction.optional(),
  paymentType: z.string().optional(),
  status: z.enum(["unreviewed", "filed"]).optional(),
  filedBy: z.enum(["user", "auto"]).optional(),
  minCents: int.optional(),
  maxCents: int.optional(),
  counts: z.enum(["spent", "in", "invested"]).optional(),
  importId: int.optional(),
  sort: z.enum(["date", "amount", "merchant", "category"]).optional(),
  order: z.enum(["asc", "desc"]).optional(),
});

export const paging = z.object({
  limit: int.min(1).max(10000).default(200),
  offset: int.min(0).default(0),
});

export const dashboardQuery = z.object({ account: account.default("all"), from: date.optional(), to: date.optional() });

export const saveImport = z.object({ override: z.boolean().optional(), reason: z.string().max(1000).optional() });
export const confirmUndo = z.object({ confirm: z.literal(true, "Confirm that you want to undo this import.") });

export const toReviewQuery = z.object({
  ids: z.string("Say which uploads to count.").max(1000).regex(/^\d+(,\d+)*$/, "Say which uploads to count.")
    .transform((ids) => ids.split(",").map(Number)),
});
export const candidatesQuery = z.object({
  q: z.string().optional(), later: int.min(0).max(100_000).optional(), earlier: int.min(0).max(100_000).optional(),
});
export const reviewQuery = z.object({ importId: int.optional() });

export const categoryNew = z.object({ name, kind: z.enum(["spending", "income"]), color: z.string().trim().min(1).max(32) });
export const categoryEdit = z.object({
  name: name.optional(), color: z.string().trim().min(1).max(32).optional(), archived: z.boolean().optional(),
  sort: z.number().int().optional(),
});
export const mergeInto = z.object({ intoId: id });
export const merchantEdit = z.object({
  name: name.optional(), kind: z.enum(["person", "business", "system"]).optional(), alwaysAsk: z.boolean().optional(),
});
export const ruleInput = z.object({ categoryId: id.nullable().default(null), treatment, updatePast: z.boolean().optional() });
export const transferDecision = z.object({ outTxId: id, inTxId: id, action: z.enum(["confirm", "dismiss"]) });
export const suggestQuery = z.object({ type: z.enum(["people", "tags", "merchants"]), q: z.string().max(200).default("") });
export const accountEdit = z.object({ name });
export const depositMatch = z.object({ txId: id.nullable() });
export const restoreByName = z.object({ name: z.string().min(1).max(200) });

/* investments */

const decimal = z.string().trim().refine((s) => {
  try {
    return /^\d+(\.\d+)?$/.test(s) && new Decimal(s).gt(0);
  } catch {
    return false;
  }
}, "Give a number above zero, like 1.5.");
const ticker = z.string().trim().toUpperCase().regex(/^[A-Z0-9.\-]{1,15}$/, "That is not a ticker.");
const instant = z.string()
  .transform((s) => (isDate(s) ? `${s}T16:00:00Z` : s))
  .refine((s) => /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s)),
    "Use a time like 2026-11-30T14:30:00Z.")
  .transform((s) => new Date(s).toISOString().replace(".000Z", "Z"));
const currency = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);

interface Shape { required: z.ZodRawShape; optional: z.ZodRawShape }

const shapes: Record<InvestmentTable, Shape> = {
  trades: {
    required: { tradedAt: instant, ticker, side: z.enum(["buy", "sell"]), shares: decimal, price: decimal },
    optional: {
      name: z.string().max(200), amountCents: feeCents, currency, settleDate: date.nullable(),
      commissionCents: feeCents, platformFeeCents: feeCents, settlementFeeCents: feeCents, otherFeeCents: feeCents,
      gstCents: feeCents,
    },
  },
  deposits: {
    required: { date, amountCents: cents.refine((n) => n !== 0, "Give an amount.") },
    optional: { currency },
  },
  rebates: {
    required: { date, type: name, amountCents: cents },
    optional: { currency, ticker: ticker.nullable() },
  },
  fx: {
    required: { tradedAt: instant, sgdOutCents: cents, usdInCents: cents },
    optional: { rate: decimal },
  },
  dividends: {
    required: { date, ticker, grossCents: cents, taxCents: cents },
    optional: { netCents: cents, currency },
  },
};

const partialOf = (shape: z.ZodRawShape) => z.object(shape).partial();

export const investmentNew = (table: InvestmentTable) =>
  z.object(shapes[table].required).extend(partialOf(shapes[table].optional).shape);
export const investmentEdit = (table: InvestmentTable) =>
  partialOf({ ...shapes[table].required, ...shapes[table].optional });
