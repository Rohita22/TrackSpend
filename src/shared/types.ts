import type { Cents, DecimalString } from "./money";

/** Calendar date "YYYY-MM-DD", no time zone. */
export type IsoDate = string;
/** UTC instant, e.g. "2026-11-09T06:04:17Z". */
export type IsoInstant = string;

export type StatementType = "ocbc" | "dbs" | "tiger";
export type Direction = "in" | "out";
export type Treatment = "normal" | "investment" | "pass_through" | "own_transfer" | "payback";
export type MerchantKind = "person" | "business" | "system";
export type CategoryKind = "spending" | "income";

/* ------------------------------------------------------------------ parsers */

export interface ParsedBankRow {
  /** 1-based position in the statement; checks refer to rows by this. */
  seq: number;
  page: number;
  /** The bank's transaction date. Months are grouped by this. */
  date: IsoDate;
  valueDate: IsoDate | null;
  /** Real card purchase date when printed. */
  purchaseDate: IsoDate | null;
  /** Type as printed, e.g. "DEBIT PURCHASE". */
  bankType: string;
  /** False when the type is not one the parser knows. The row is still kept. */
  knownType: boolean;
  /** Original bank text, untouched, one printed line per "\n". */
  rawText: string;
  direction: Direction;
  amountCents: Cents;
  balanceCents: Cents;
  originalCurrency: string | null;
  originalAmount: DecimalString | null;
  /** For a conversion fee: seq of the purchase it belongs to, only when the statement makes it clear. */
  feeForSeq: number | null;
}

export interface ParsedBankAccount {
  bank: "OCBC" | "DBS";
  /** Digits only. Hashed before storing; never logged. */
  accountNumber: string;
  accountName: string;
  currency: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  openingCents: Cents;
  closingCents: Cents;
  printedWithdrawalsCents: Cents | null;
  printedDepositsCents: Cents | null;
  rows: ParsedBankRow[];
}

export interface ParsedBankStatement {
  type: "ocbc" | "dbs";
  accounts: ParsedBankAccount[];
  warnings: ParseWarning[];
}

export interface ParseWarning {
  page: number | null;
  message: string;
  /** The unparsed text, so nothing is dropped silently. */
  text: string | null;
}

export interface ParsedTrade {
  seq: number;
  tradedAt: IsoInstant;
  /** US/Eastern calendar date as printed. */
  usDate: IsoDate;
  settleDate: IsoDate | null;
  ticker: string;
  name: string;
  side: "buy" | "sell";
  shares: DecimalString;
  price: DecimalString;
  currency: string;
  /** All positive; `side` gives the direction. Fees exclude GST. */
  amountCents: Cents;
  commissionCents: Cents;
  platformFeeCents: Cents;
  settlementFeeCents: Cents;
  /** Any other fee line, added up; its label also goes into a warning. */
  otherFeeCents: Cents;
  gstCents: Cents;
}

export interface ParsedFx {
  seq: number;
  tradedAt: IsoInstant;
  usDate: IsoDate;
  /** Positive = SGD sold for USD. Both negative for USD sold back to SGD. */
  sgdOutCents: Cents;
  usdInCents: Cents;
  usdQuantity: DecimalString;
  rate: DecimalString;
}

export interface ParsedCashMove {
  seq: number;
  /** US date as printed; no time is known. */
  date: IsoDate;
  kind: "deposit" | "withdrawal";
  currency: string;
  amountCents: Cents;
}

export interface ParsedRebate {
  seq: number;
  date: IsoDate;
  /** As printed, e.g. "Order Rebate". */
  type: string;
  currency: string;
  amountCents: Cents;
}

export interface ParsedDividend {
  seq: number;
  date: IsoDate;
  ticker: string;
  currency: string;
  grossCents: Cents;
  taxCents: Cents;
  netCents: Cents;
}

export interface ParsedHolding {
  ticker: string;
  name: string;
  shares: DecimalString;
  currency: string;
}

export interface ParsedCashReport {
  currency: string;
  startingCents: Cents;
  endingCents: Cents;
  /** Every printed line, by its label, signed as printed. */
  lines: { label: string; cents: Cents }[];
}

export interface ParsedTigerStatement {
  type: "tiger";
  accountNumber: string;
  periodStart: IsoDate;
  periodEnd: IsoDate;
  cash: ParsedCashReport[];
  trades: ParsedTrade[];
  fx: ParsedFx[];
  cashMoves: ParsedCashMove[];
  rebates: ParsedRebate[];
  dividends: ParsedDividend[];
  holdings: ParsedHolding[];
  /** Sections with data the parser does not understand. Shown to the user. */
  unknownSections: { title: string; page: number; text: string }[];
  warnings: ParseWarning[];
}

export type ParsedStatement = ParsedBankStatement | ParsedTigerStatement;

export interface CheckResult {
  id: string;
  label: string;
  ok: boolean;
  /** Formatted for display, e.g. "1,234.56". */
  expected: string;
  actual: string;
  /** Which account (index into accounts) and row failed, when one row is to blame. */
  accountIndex: number | null;
  rowSeq: number | null;
  /** One plain sentence. Names the row when there is one. */
  message: string;
}

/* ----------------------------------------------------------------- learning */

/** What the learning code extracts from one bank row. Pure, no database. */
export interface CleanedMerchant {
  /** Display name, e.g. "My Kampung". */
  name: string;
  /** Normalised key that identical merchants share, e.g. "my kampung". */
  key: string;
  kind: MerchantKind;
  /** e.g. "Debit card", "NETS QR", "PayNow", "ATM", "GIRO". */
  paymentType: string;
  /** Set for ATM, interest, rebate, conversion fee and Tiger Brokers. */
  system: "atm" | "interest" | "rebate" | "conversion_fee" | "tiger" | null;
}

/** One past filing that is allowed to teach (not "just this one", not auto-filed). Newest last. */
export interface Filing {
  /** Null for pass-through, own transfer and payback, which need no category. */
  categoryId: number | null;
  treatment: Treatment;
  date: IsoDate;
}

export interface MerchantKnowledge {
  merchantId: number;
  name: string;
  key: string;
  kind: MerchantKind;
  alwaysAsk: boolean;
  /** Explicit rule set by "Always from now on" or on the Merchants page. Wins over filings. */
  rule: { categoryId: number | null; treatment: Treatment; setOn: IsoDate } | null;
  /** Filings for the same direction since the rule was last set or deleted. */
  filings: Filing[];
}

export type Decision =
  | { action: "file"; categoryId: number | null; treatment: Treatment; reason: string }
  | { action: "ask"; suggestedCategoryId: number | null; suggestedTreatment: Treatment | null; reason: string };

/* ---------------------------------------------------------------- app records */

export interface Category {
  id: number;
  name: string;
  kind: CategoryKind;
  /** Palette slot name defined by the design system, or "#rrggbb" chosen by the user. */
  color: string;
  sort: number;
  archived: boolean;
  /** Fixed ones the app files into itself; can be renamed, not archived or merged away. */
  systemKey: "investment" | "cash" | "fees" | "interest" | "misc_out" | "misc_in" | null;
}

export interface Account {
  id: number;
  bank: string;
  name: string;
  last4: string;
  currency: string;
  latestBalanceCents: Cents | null;
  latestBalanceDate: IsoDate | null;
}

export interface Person { id: number; name: string }
export interface Tag { id: number; name: string }

export interface Split {
  id: number;
  categoryId: number;
  amountCents: Cents;
  note: string | null;
}

export interface PaybackLink {
  id: number;
  paybackTxId: number;
  expenseTxId: number;
  amountCents: Cents;
}

export interface Transaction {
  id: number;
  accountId: number;
  importId: number | null;
  date: IsoDate;
  valueDate: IsoDate | null;
  purchaseDate: IsoDate | null;
  direction: Direction;
  amountCents: Cents;
  balanceCents: Cents | null;
  merchantId: number | null;
  merchantName: string;
  merchantKind: MerchantKind;
  bankType: string;
  paymentType: string;
  rawText: string;
  originalCurrency: string | null;
  originalAmount: DecimalString | null;
  feeForTxId: number | null;
  status: "unreviewed" | "filed";
  filedBy: "user" | "auto" | null;
  reason: string | null;
  categoryId: number | null;
  treatment: Treatment;
  personId: number | null;
  personName: string | null;
  note: string | null;
  tags: Tag[];
  splits: Split[];
  /** Links where this is the expense, or the payback. */
  paybacks: PaybackLink[];
  /** What this row adds to Spent, Money in or Invested under the current filter. 0 when it is left out. */
  countedCents: Cents;
}

/* -------------------------------------------------------------------- filters */

/** Used by the transactions page and every clickable number. Goes in the URL as query parameters. */
export interface TxFilter {
  accountId?: number | "all";
  from?: IsoDate;
  to?: IsoDate;
  q?: string;
  categoryId?: number;
  personId?: number;
  tagId?: number;
  merchantId?: number;
  treatment?: Treatment;
  direction?: Direction;
  paymentType?: string;
  status?: "unreviewed" | "filed";
  filedBy?: "user" | "auto";
  minCents?: Cents;
  maxCents?: Cents;
  /** Only rows that count towards this headline; the counted column then adds up to it. */
  counts?: "spent" | "in" | "invested";
  importId?: number;
  sort?: "date" | "amount" | "merchant" | "category";
  order?: "asc" | "desc";
}

/* ------------------------------------------------------------------ dashboard */

export interface DashboardData {
  accountId: number | "all";
  from: IsoDate;
  to: IsoDate;
  accounts: Account[];
  headline: {
    spentCents: Cents;
    inCents: Cents;
    investedCents: Cents;
    /** The calendar month(s) before, or the same number of days for other ranges. Null when there is no data for it. */
    previous: { from: IsoDate; to: IsoDate; spentCents: Cents; inCents: Cents; investedCents: Cents } | null;
  };
  /** Balance as of the end of the period: latest statement closing on or before `to`. */
  balance: {
    combinedCents: Cents;
    perAccount: { accountId: number; balanceCents: Cents | null; asOf: IsoDate | null }[];
  };
  /** Accounts with no statement for a month in the period. */
  missingStatements: { accountId: number; month: string }[];
  /** The same for every month the trend charts show, so an incomplete month can be marked. */
  trendMissingStatements: { accountId: number; month: string }[];
  unreviewed: { count: number; outCents: Cents; inCents: Cents };
  /** Payback money received in the period that is not linked to an expense yet. */
  unlinkedPaybackCents: Cents;
  /** Net own transfers for the chosen account; always null for "all". */
  movedBetweenAccounts: { inCents: Cents; outCents: Cents } | null;
  /** Spent by category (Investment is not in here). null = not reviewed yet. Sorted, largest first. */
  byCategory: { categoryId: number | null; cents: Cents; count: number }[];
  incomeByCategory: { categoryId: number | null; cents: Cents; count: number }[];
  /** Up to 24 months ending at the period's last month. month = "YYYY-MM". */
  months: {
    month: string;
    spentCents: Cents;
    inCents: Cents;
    investedCents: Cents;
    byCategory: { categoryId: number | null; cents: Cents }[];
    /** Null when the month has no imported transactions. 0..100, one decimal. */
    autoFiledPercent: number | null;
  }[];
  /** Cumulative Spent by day for the period's last month and the month before. Null after the last known day. */
  runningTotal: { day: number; thisCents: Cents | null; lastCents: Cents | null }[];
  dailySpend: { date: IsoDate; cents: Cents; count: number }[];
  topMerchants: { merchantId: number; name: string; cents: Cents; count: number }[];
  byAccount: { accountId: number; cents: Cents }[];
  byPaymentType: { paymentType: string; cents: Cents; count: number }[];
}

/* --------------------------------------------------------------------- imports */

export interface ImportRecord {
  id: number;
  type: StatementType;
  fileName: string;
  status: "draft" | "saved";
  accountIds: number[];
  periodStart: IsoDate;
  periodEnd: IsoDate;
  createdAt: IsoInstant;
  savedAt: IsoInstant | null;
  overridden: boolean;
  counts: { rows: number; autoFiled: number; unreviewed: number };
}

export interface ImportPreview {
  import: ImportRecord;
  statement: ParsedStatement;
  checks: CheckResult[];
  checksOk: boolean;
  /** Bank rows already in the database from an overlapping statement; they will not be added again. */
  duplicates: { accountIndex: number; rowSeq: number; existingTxId: number }[];
  /** The same for Tiger rows. `seq` is the row's seq in that list of the statement. */
  brokerDuplicates: { table: InvestmentTable; seq: number; existingId: number }[];
  /** Drafts only: how many review cards saving this now would leave, on its own. Null once saved. */
  toReview: number | null;
}

export type UploadResult =
  | { fileName: string; ok: true; importId: number; type: StatementType }
  | { fileName: string; ok: false; code: "duplicate_file" | "picture_pdf" | "unknown_type" | "not_pdf" | "parse_error"; message: string };

export interface ImportSummary {
  import: ImportRecord;
  autoFiled: Transaction[];
  /** Rows skipped in review and not refiled since; they are under Miscellaneous. */
  skipped: Transaction[];
  /** Without the skipped ones. */
  filedByUser: number;
  unreviewed: number;
  /** Pairs with a row in this import that were marked as own transfers automatically. Not in `autoFiled`. */
  ownTransfers: TransferSuggestion[];
  /** Possible pairs that were not certain enough to mark. */
  transferSuggestions: TransferSuggestion[];
  /** Tiger imports: rows this import added, without those an earlier statement already had. Null for banks. */
  brokerAdded: Record<InvestmentTable, number> | null;
}

/** What undoing an import would lose. Shown before confirming. */
export interface UndoImpact {
  transactions: number;
  investmentRows: number;
  manualWork: { txId: number | null; label: string; what: string }[];
}

/** Expenses a payback can be linked to, newest first. */
export interface PaybackCandidates {
  rows: { tx: Transaction; availableCents: Cents }[];
  /** More of them after the newest row, or before the oldest one. */
  moreLater: boolean;
  moreEarlier: boolean;
}

export interface TransferSuggestion {
  outTx: Transaction;
  inTx: Transaction;
  daysApart: number;
}

/* ---------------------------------------------------------------------- review */

export interface ReviewCard {
  tx: Transaction;
  suggestedCategoryId: number | null;
  suggestedTreatment: Treatment | null;
  /** Why the app is asking. */
  reason: string;
}

export interface ReviewQueue {
  cards: ReviewCard[];
  /** Cards still to answer. Smaller than `cards.length` when one answer files a merchant's other rows too. */
  left: number;
  /** For "12 of 31": answers given since this queue began (undo takes one off), and `done + left`. */
  done: number;
  total: number;
  canUndo: boolean;
}

export interface FileInput {
  /** Not needed for own_transfer, pass_through or payback. */
  categoryId: number | null;
  treatment: Treatment;
  personName?: string | null;
  note?: string | null;
  tags?: string[];
  splits?: { categoryId: number; amountCents: Cents; note?: string | null }[];
  paybackLinks?: { expenseTxId: number; amountCents: Cents }[];
}

/* ------------------------------------------------------------------- merchants */

export interface MerchantRow {
  id: number;
  name: string;
  kind: MerchantKind;
  alwaysAsk: boolean;
  aliases: string[];
  /** One entry per direction that has been filed. */
  rules: {
    direction: Direction;
    state: "auto" | "ask";
    categoryId: number | null;
    treatment: Treatment;
    /** Times it auto-filed something. */
    used: number;
    explanation: string;
  }[];
  txCount: number;
  lastSeen: IsoDate | null;
}

/* ----------------------------------------------------------------- investments */

export type InvestmentTable = "trades" | "deposits" | "rebates" | "fx" | "dividends";

interface InvRow { id: number; importId: number | null; edited: boolean }
export interface TradeRow extends InvRow {
  tradedAt: IsoInstant; currency: string; ticker: string; side: "buy" | "sell"; shares: DecimalString; price: DecimalString;
  amountCents: Cents; commissionCents: Cents; platformFeeCents: Cents; settlementFeeCents: Cents;
  otherFeeCents: Cents; gstCents: Cents; totalFeesCents: Cents;
  /** Buy: amount + fees. Sell: amount - fees. */
  totalCostCents: Cents;
}
export interface DepositRow extends InvRow {
  date: IsoDate; currency: string; amountCents: Cents;
  /** Negative amount = withdrawal from the broker. */
  match: { status: "matched" | "unmatched"; txId: number | null; manual: boolean };
}
export interface RebateRow extends InvRow {
  date: IsoDate; type: string; currency: string; amountCents: Cents; ticker: string | null; suggestedTicker: string | null;
}
export interface FxRow extends InvRow {
  tradedAt: IsoInstant; sgdOutCents: Cents; usdInCents: Cents; rate: DecimalString;
}
export interface DividendRow extends InvRow {
  date: IsoDate; ticker: string; currency: string; grossCents: Cents; taxCents: Cents; netCents: Cents;
}

export interface TickerSummary {
  ticker: string;
  shares: DecimalString;
  avgPrice: DecimalString;
  investedCents: Cents;
  feesCents: Cents;
  dividendsCents: Cents;
  buys: number;
  /** 0..100, one decimal, by invested amount. */
  percent: number;
}

export interface InvestmentsData {
  /** Tickers with more sold than the records hold, usually because an earlier statement is missing. */
  oversoldTickers: string[];
  summary: {
    depositedSgdCents: Cents;
    convertedSgdCents: Cents;
    convertedUsdCents: Cents;
    sgdCashLeftCents: Cents;
    rebatesUsdCents: Cents;
    feesUsdCents: Cents;
    /** fees - rebates; negative = rebates were higher. */
    netFeesUsdCents: Cents;
    dividendsUsdCents: Cents;
  };
  tickers: TickerSummary[];
  trades: TradeRow[];
  deposits: DepositRow[];
  rebates: RebateRow[];
  fx: FxRow[];
  dividends: DividendRow[];
  charts: {
    investedOverTime: { date: IsoDate; cents: Cents }[];
    depositsPerMonth: { month: string; sgdCents: Cents }[];
    feesVsRebates: { month: string; feesCents: Cents; rebatesCents: Cents }[];
    fxRates: { date: IsoDate; rate: number; sgdOutCents: Cents }[];
  };
}

/* ---------------------------------------------------------------------- backup */

export interface BackupInfo {
  name: string;
  createdAt: IsoInstant;
  bytes: number;
  reason: "before_import" | "manual" | "before_restore" | "before_migration" | "before_undo";
}

export interface ApiError { error: string; code?: string; details?: unknown }
