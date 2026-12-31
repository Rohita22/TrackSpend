import Decimal from "decimal.js";
import { formatCents, type Cents } from "../shared/money";
import type { IsoDate, IsoInstant, ParsedTigerStatement } from "../shared/types";
import { lineText, makeDate, parseAmount, parseDecimal, right, toLines, type Line } from "./layout";
import { blockText, readColumns, Row, toBlocks, type Block, type Column } from "./table";
import { zonedToUtc } from "./time";
import { StatementError, type PageText, type StatementParser } from "./types";

const PERIOD = /Statement Period\s*:?\s*(\d{4}-\d{2}-\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})/i;
const PAGE_HEADER = /^Tiger Brokers \(Singapore\) PTE/i;
const PAGE_FOOTER = /^This statement also serves as/i;

type Kind =
  | "account" | "overview" | "cash" | "trades" | "moves" | "allowance" | "holdings" | "dividends" | "tax" | "ignored" | "unknown";

const SECTIONS: [RegExp, Kind][] = [
  [/^Account Information$/i, "account"],
  [/^Account Overview$/i, "overview"],
  [/^Cash Report$/i, "cash"],
  [/^Trades$/i, "trades"],
  [/^Deposits? (&|and) Withdrawals?$/i, "moves"],
  [/^Allowances?$/i, "allowance"],
  [/^Holdings$/i, "holdings"],
  [/^(Cash )?Dividends?( (&|and) Withholding Tax)?$/i, "dividends"],
  [/^(Dividend )?Withholding Tax$/i, "tax"],
  // Reference pages with nothing to record.
  [/^(Financial Instrument Information|GST Summary|Base Currency Exchange Rate|Notes?:?)$/i, "ignored"],
  [/^Tiger Brokers \(Singapore\)/i, "ignored"],
];

/** Which titles a table header must have in this section. */
const HEADERS: Partial<Record<Kind, RegExp[]>> = {
  account: [/^Account$/i],
  overview: [/^Stock$/i, /^Total$/i],
  cash: [/^Total$/i, /^Securities$/i],
};
const DEFAULT_HEADER = [/^Currency$/i];

const isHeader = (columns: Column[], kind: Kind) =>
  columns.length > 1 || kind === "account" ? (HEADERS[kind] ?? DEFAULT_HEADER).every((re) => columns.some((c) => re.test(c.title))) : false;

function detect(pages: PageText[]): boolean {
  const text = pages.slice(0, 2).map((p) => toLines(p).map(lineText).join("\n")).join("\n");
  return /Tiger Brokers \(Singapore\)/i.test(text) && PERIOD.test(text);
}

function parse(pages: PageText[]): ParsedTigerStatement {
  const period = PERIOD.exec(pages.map((p) => toLines(p).map(lineText).join("\n")).join("\n"));
  if (!period) throw new StatementError("parse_error", "The period of this Tiger Brokers statement could not be read.");
  const reader = new Reader(period[1]!, period[2]!);
  const upright = pages.flatMap((p) => p.items.filter((i) => !i.rotated));
  const margin = Math.min(...upright.map((i) => i.x));
  const heights = upright.map((i) => i.height).sort((a, b) => a - b);
  const body = heights[Math.floor(heights.length / 2)]!;

  for (const page of pages) {
    let lines = toLines(page);
    const footer = lines.findIndex((l) => PAGE_FOOTER.test(lineText(l)));
    if (footer >= 0) lines = lines.slice(0, footer);
    lines = lines.filter((l) => !(l.y < page.height * 0.15 && PAGE_HEADER.test(lineText(l))));
    // Lines inside a row are closer than two text heights; rows are further apart than that.
    for (const block of toBlocks(lines, body * 1.9)) reader.block(block, margin, body);
  }
  return reader.finish();
}

class Reader {
  private out: ParsedTigerStatement;
  private kind: Kind | null = null;
  private title = "";
  private sub = "";
  private columns: Column[] | null = null;
  private inNote = false;
  private unknown: ParsedTigerStatement["unknownSections"][number] | null = null;
  private startingStock: Cents | null = null;
  private taxes: { date: IsoDate; ticker: string; currency: string; cents: Cents; row: Row }[] = [];
  private seenCash = new Set<string>();
  /** The row before, kept back until it is certain that it does not go on over the page. */
  private waiting: Row | null = null;

  constructor(periodStart: IsoDate, periodEnd: IsoDate) {
    this.out = {
      type: "tiger", accountNumber: "", periodStart, periodEnd, cash: [], trades: [], fx: [], cashMoves: [],
      rebates: [], dividends: [], holdings: [], unknownSections: [], warnings: [],
    };
  }

  block(block: Block, margin: number, body: number): void {
    let lines = block.lines;
    while (lines.length && this.heading(lines[0]!, lines.length, margin, body)) lines = lines.slice(1);
    if (!lines.length || !this.kind || this.kind === "ignored") return;
    const rest: Block = { page: block.page, lines };

    const columns = readColumns(rest);
    if (this.kind !== "unknown" && isHeader(columns, this.kind)) {
      // The same header again is the table going on over the page, perhaps in the middle of a row.
      if (columns.map((c) => c.title).join("|") !== this.columns?.map((c) => c.title).join("|")) this.flush();
      this.columns = columns;
      this.inNote = false;
      this.checkColumns(rest);
      return;
    }
    if (this.inNote) return;
    if (this.unknown) {
      this.unknown.text += (this.unknown.text ? "\n" : "") + blockText(rest);
      return;
    }
    if (!this.columns) {
      if (this.kind !== "account" && this.kind !== "overview") this.warn(rest, "This text has no table header above it, so it was not used.");
      return;
    }
    this.queue(new Row(rest, this.columns));
  }

  /**
   * A row can be cut by the end of a page, with its date on one page and the rest under the next page's header.
   * Every whole row and total prints its currency, so a piece is recognised by the missing one.
   */
  private queue(row: Row) {
    const last = this.waiting;
    const splits = this.has(CURRENCY) && this.kind !== "cash";
    if (last && splits && row.page === last.page + 1 && Boolean(last.text(CURRENCY)) !== Boolean(row.text(CURRENCY))) {
      this.waiting = last.with(row);
      return;
    }
    this.flush();
    this.waiting = row;
  }

  private flush() {
    const row = this.waiting;
    this.waiting = null;
    if (row) this.row(row);
  }

  /** Section titles are in large type at the page margin, sub-headings in normal type. Table cells are indented. */
  private heading(line: Line, blockLines: number, margin: number, body: number): boolean {
    if (line.items.length !== 1 || line.items[0]!.x > margin + 4) return false;
    const text = lineText(line);
    const known = SECTIONS.find(([re]) => re.test(text));
    const large = line.items[0]!.height >= body * 1.4;
    // "Notes:" in small type belongs to the section it is in.
    if (known && (large || !/^Note/i.test(text))) {
      this.open(known[1], text, line.page);
      return true;
    }
    // Before the first known section there is only the address block.
    if (!this.kind) return false;
    if (large) {
      this.open("unknown", text, line.page);
      return true;
    }
    if (this.kind === "ignored") return false;
    if (/^Notes?\s*:/i.test(text)) {
      this.inNote = true;
      return true;
    }
    if (this.inNote && (blockLines > 1 || text.length > 40 || /^\d+\.?$/.test(text))) return false;
    if (this.kind === "unknown" || this.kind === "account" || this.kind === "overview") return false;
    this.flush();
    this.inNote = false;
    this.sub = text;
    this.columns = null;
    this.unknown = null;
    if ((this.kind === "trades" && !/^(Forex|Stocks?)$/i.test(text)) || (this.kind === "holdings" && !/^Stocks?$/i.test(text))) {
      this.startUnknown(`${this.title}: ${text}`, line.page);
    }
    return true;
  }

  private open(kind: Kind, title: string, page: number) {
    // A title repeated on the next page continues the section.
    if (kind === this.kind && title === this.title) return;
    this.flush();
    this.kind = kind;
    this.title = title;
    this.sub = "";
    this.columns = null;
    this.inNote = false;
    this.unknown = null;
    if (kind === "unknown") this.startUnknown(title, page);
  }

  private startUnknown(title: string, page: number) {
    this.unknown = { title, page, text: "" };
    this.out.unknownSections.push(this.unknown);
  }

  private has = (re: RegExp) => Boolean(this.columns?.some((c) => re.test(c.title)));

  /** A table without the columns it needs is shown to the user instead of being guessed at. */
  private checkColumns(block: Block) {
    if (this.unknown) {
      this.unknown.text += (this.unknown.text ? "\n" : "") + blockText(block);
      return;
    }
    const forex = this.kind === "trades" && this.isForex();
    const needs: Partial<Record<Kind, RegExp[]>> = {
      trades: forex ? [SYMBOL, QUANTITY, PRICE, AMOUNT, TIME] : [SYMBOL, QUANTITY, PRICE, AMOUNT, COMM, TIME],
      moves: [DATE, DESCRIPTION, AMOUNT],
      allowance: [DATE, DESCRIPTION, AMOUNT],
      holdings: [SYMBOL, QUANTITY],
      dividends: [DATE, this.has(SYMBOL) ? SYMBOL : DESCRIPTION, this.grossTitle()],
      tax: [DATE, this.has(SYMBOL) ? SYMBOL : DESCRIPTION, this.has(TAX) ? TAX : AMOUNT],
    };
    if ((needs[this.kind!] ?? []).every(this.has)) return;
    this.startUnknown(this.sub ? `${this.title}: ${this.sub}` : this.title, block.page);
    this.unknown!.text = blockText(block);
  }

  /** "Quantity/Gross Rate" is a rate per share, not the gross amount. */
  private grossTitle = () => (this.has(CASH_DIVIDENDS) ? CASH_DIVIDENDS : this.has(GROSS) ? GROSS : AMOUNT);

  private isForex = () => /^Forex$/i.test(this.sub) || this.has(/Base\.Quote/i);

  private warn(source: Row | Block, message: string) {
    const block = source instanceof Row ? source.block : source;
    this.out.warnings.push({ page: block.page, message, text: blockText(block) });
  }

  private row(row: Row) {
    switch (this.kind) {
      case "account": {
        const digits = row.text(/^Account$/i).replace(/\D/g, "");
        if (digits && !this.out.accountNumber) this.out.accountNumber = digits;
        return;
      }
      case "overview":
        if (/^Beginning Of The Period/i.test(lineText(row.block.lines[0]!))) this.startingStock = parseAmount(row.text(/^Stock$/i));
        return;
      case "cash": return this.cashRow(row);
      case "trades": return this.isForex() ? this.fxRow(row) : this.tradeRow(row);
      case "moves": return this.moveRow(row);
      case "allowance": return this.rebateRow(row);
      case "holdings": return this.holdingRow(row);
      case "dividends":
      case "tax": return this.dividendRow(row);
    }
  }

  private cashRow(row: Row) {
    const currency = /^Currency\s*:\s*(.+)$/i.exec(this.sub)?.[1]?.trim() ?? "";
    // The base currency summary repeats every currency converted to USD, with a rounding line.
    if (/Base Currency/i.test(currency)) return;
    if (!/^[A-Z]{3}$/.test(currency)) return this.warn(row, "This Cash Report line has no currency, so it was not used.");
    const total = this.columns!.find((c) => /^Total$/i.test(c.title))!;
    const items = row.block.lines.flatMap((l) => l.items);
    const value = items.find((i) => Math.abs(right(i) - total.right) <= 6 && parseAmount(i.str) !== null);
    const cents = value ? parseAmount(value.str) : null;
    const label = items.filter((i) => right(i) < total.left && parseAmount(i.str) === null).map((i) => i.str.trim()).join(" ");
    if (!label || cents === null) return this.warn(row, "This Cash Report line could not be read.");
    let report = this.out.cash.find((c) => c.currency === currency);
    if (!report) this.out.cash.push((report = { currency, startingCents: 0, endingCents: 0, lines: [] }));
    if (/^Starting Cash$/i.test(label)) {
      report.startingCents = cents;
      this.seenCash.add(`${currency}:start`);
    } else if (/^Ending Cash$/i.test(label)) {
      report.endingCents = cents;
      this.seenCash.add(`${currency}:end`);
    } else report.lines.push({ label, cents });
  }

  private when(row: Row): { usDate: IsoDate; tradedAt: IsoInstant } | null {
    const text = row.text(TIME).replace(/\s+/g, " ");
    const m = /(\d{4})-\s*(\d{2})-\s*(\d{2}).*?(\d{2}:\d{2}:\d{2})\s*,?\s*(.*)$/.exec(text);
    const usDate = m && makeDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!m || !usDate) return null;
    const zone = m[5]!.replace(/\s*\/\s*/g, "/").trim();
    if (!/^US\/Eastern$/i.test(zone)) {
      try {
        return { usDate, tradedAt: zonedToUtc(usDate, m[4]!, zone || "?") };
      } catch {
        this.warn(row, "This row's time zone is not known, so US/Eastern was used.");
      }
    }
    return { usDate, tradedAt: zonedToUtc(usDate, m[4]!, "America/New_York") };
  }

  private fxRow(row: Row) {
    const symbol = row.text(SYMBOL);
    const quantity = parseDecimal(row.text(QUANTITY));
    const amount = parseAmount(row.text(AMOUNT));
    if (/^Total/i.test(symbol)) {
      if (!quantity || amount === null || !/USD\.SGD$/i.test(symbol)) return;
      const fx = this.out.fx;
      this.compare(row, "SGD total of the conversions", amount, -sum(fx.map((f) => f.sgdOutCents)));
      this.compare(row, "USD total of the conversions", toCentsRounded(quantity), sum(fx.map((f) => f.usdInCents)));
      return;
    }
    const pair = /^([A-Z]{3})\.([A-Z]{3})$/.exec(symbol.replace(/\s/g, ""));
    const price = parseDecimal(row.text(PRICE));
    const time = this.when(row);
    const activity = row.text(ACTIVITY);
    if (!pair || !quantity || amount === null || !price || Number(price) === 0 || !time) return this.warn(row, "This conversion could not be read.");
    const usdBase = pair[1] === "USD" && pair[2] === "SGD";
    if (!usdBase && !(pair[1] === "SGD" && pair[2] === "USD")) {
      this.out.unknownSections.push({ title: `Currency conversion ${pair[0]}`, page: row.page, text: blockText(row.block) });
      return;
    }
    if (!/^(buy|sell)$/i.test(activity)) this.warn(row, `The conversion type "${activity}" is not known. Its direction was taken from the amount.`);
    // The amount is signed in the quote currency: negative when the base currency was bought.
    const bought = /^buy$/i.test(activity) || (!/^sell$/i.test(activity) && amount < 0);
    const base = new Decimal(quantity).abs().times(bought ? 1 : -1);
    const quote = Math.abs(amount) * (bought ? 1 : -1);
    const usd = usdBase ? base : new Decimal(-quote).div(100);
    this.out.fx.push({
      seq: this.out.fx.length + 1, ...time,
      sgdOutCents: usdBase ? quote : -toCentsRounded(base.toFixed()),
      usdInCents: usdBase ? toCentsRounded(base.toFixed()) : -quote,
      usdQuantity: usd.toFixed(),
      rate: usdBase ? price : new Decimal(1).div(price).toDecimalPlaces(8).toFixed(),
    });
  }

  private tradeRow(row: Row) {
    const symbol = row.text(SYMBOL);
    const quantity = parseDecimal(row.text(QUANTITY));
    const amount = parseAmount(row.text(AMOUNT));
    const currency = row.text(CURRENCY) || "USD";
    const gst = this.has(GST) ? (row.text(GST) ? parseAmount(row.text(GST)) : 0) : 0;
    if (/^Total\b/i.test(symbol) && !tickerOf(symbol)) return this.tradeTotal(row, symbol, quantity, amount, gst, currency);

    const ticker = tickerOf(symbol);
    const price = parseDecimal(row.text(PRICE));
    const time = this.when(row);
    if (!ticker || !quantity || Number(quantity) === 0 || amount === null || !price || gst === null || !time) {
      return this.warn(row, "This trade could not be read.");
    }
    const activity = row.text(ACTIVITY);
    const negative = quantity.startsWith("-");
    if (!/^(open|close|buy|sell)$/i.test(activity)) this.warn(row, `The trade type "${activity}" is not known. Buy or sell was taken from the quantity.`);
    const side = negative || /^(close|sell)$/i.test(activity) ? "sell" : "buy";
    const settle = /(\d{4})-(\d{2})-(\d{2})/.exec(row.text(SETTLE).replace(/\s/g, ""));
    this.out.trades.push({
      seq: this.out.trades.length + 1, ...time,
      settleDate: settle && makeDate(Number(settle[1]), Number(settle[2]), Number(settle[3])),
      ticker, name: symbol.replace(/\([^()]*\)\s*$/, "").trim(), side,
      shares: new Decimal(quantity).abs().toFixed(), price, currency, amountCents: Math.abs(amount),
      ...this.fees(row), gstCents: neg(gst),
    });
  }

  /** Labels and values are stacked in one cell: "Commission:", "-0.99", "Platform Fee:", "-1.00". */
  private fees(row: Row) {
    const fees = { commissionCents: 0, platformFeeCents: 0, settlementFeeCents: 0, otherFeeCents: 0 };
    let label = "";
    for (const line of row.lines(COMM)) {
      const m = /^(.*?)\s*([-−(]?[\d,]*\.?\d+\)?)$/.exec(line);
      const value = m && parseAmount(m[2]!);
      if (!m || value === null) {
        label = `${label} ${line}`.trim();
        continue;
      }
      const name = `${label} ${m[1]!}`.replace(/:/g, "").trim();
      label = "";
      if (/^Commissions?$/i.test(name)) fees.commissionCents += neg(value);
      else if (/^Platform Fees?$/i.test(name)) fees.platformFeeCents += neg(value);
      else if (/^Settlement Fees?$/i.test(name)) fees.settlementFeeCents += neg(value);
      else {
        fees.otherFeeCents += neg(value);
        // Small charges by US regulators on sales, with no column of their own.
        const known = /^(SEC|TAF|FINRA|Trading Activity|Regulatory|Clearing|Exchange)( Fees?)?$/i.test(name);
        if (value !== 0 && !known) this.warn(row, `The fee "${name || "without a name"}" (${formatCents(neg(value))}) was added to other fees.`);
      }
    }
    if (label) this.warn(row, `The fee "${label.replace(/:/g, "")}" has no amount.`);
    return fees;
  }

  private tradeTotal(row: Row, symbol: string, quantity: string | null, amount: Cents | null, gst: Cents | null, currency: string) {
    if (/In Base/i.test(symbol)) return;
    const ticker = symbol.replace(/^Total\s*/i, "").trim();
    const trades = this.out.trades.filter((t) => t.currency === currency && (!ticker || t.ticker === ticker));
    const what = ticker || currency;
    // Sales are printed as negative shares and amounts, and the totals are net of them.
    if (amount !== null) this.compare(row, `total of the ${what} trades`, amount, sum(trades.map((t) => (t.side === "sell" ? -t.amountCents : t.amountCents))));
    if (ticker && quantity) {
      const shares = Decimal.sum(0, ...trades.map((t) => (t.side === "sell" ? `-${t.shares}` : t.shares)));
      if (!shares.eq(quantity)) this.warn(row, `The ${what} trades add up to ${shares.toFixed()} shares, but the statement prints ${quantity}.`);
    }
    const fees = parseAmount(row.text(COMM));
    if (fees !== null) {
      this.compare(row, `fees of the ${what} trades`, neg(fees), sum(trades.map((t) => t.commissionCents + t.platformFeeCents + t.settlementFeeCents + t.otherFeeCents)));
    }
    if (gst !== null) this.compare(row, `GST of the ${what} trades`, neg(gst), sum(trades.map((t) => t.gstCents)));
  }

  private compare(row: Row, what: string, printed: Cents, read: Cents) {
    if (printed !== read) this.warn(row, `The ${what} read from the rows is ${formatCents(read)}, but the statement prints ${formatCents(printed)}.`);
  }

  /** Date, description, amount and currency, or null for total rows and rows that cannot be read. */
  private dated(row: Row, amountTitle: RegExp, existing: { currency: string; cents: Cents }[]) {
    const description = row.text(DESCRIPTION);
    const amount = parseAmount(row.text(amountTitle));
    const currency = row.text(CURRENCY);
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(row.text(DATE).replace(/\s/g, ""));
    if (!d && /^Total/i.test(description || row.text(DATE))) {
      const base = /In Base/i.test(description || row.text(DATE));
      const mixed = existing.some((e) => e.currency !== currency);
      if (amount !== null && !(base && mixed)) {
        this.compare(row, `${this.title} total`, amount, sum(existing.filter((e) => e.currency === currency).map((e) => e.cents)));
      }
      return null;
    }
    const date = d && makeDate(Number(d[1]), Number(d[2]), Number(d[3]));
    if (!date || amount === null || !/^[A-Z]{3}$/.test(currency)) {
      this.warn(row, `This ${this.title} row could not be read.`);
      return null;
    }
    return { date, description, amount, currency };
  }

  private moveRow(row: Row) {
    const r = this.dated(row, AMOUNT, this.out.cashMoves.map((m) => ({ currency: m.currency, cents: m.kind === "deposit" ? m.amountCents : -m.amountCents })));
    if (!r) return;
    const named = /withdraw/i.test(r.description) ? "withdrawal" : /deposit/i.test(r.description) ? "deposit" : null;
    if (!named) this.warn(row, `"${r.description}" is not a known kind of transfer. In or out was taken from the sign.`);
    // A negative deposit is one that was taken back.
    const kind = named === "withdrawal" || r.amount < 0 ? "withdrawal" : "deposit";
    this.out.cashMoves.push({ seq: this.out.cashMoves.length + 1, date: r.date, kind, currency: r.currency, amountCents: Math.abs(r.amount) });
  }

  private rebateRow(row: Row) {
    const r = this.dated(row, AMOUNT, this.out.rebates.map((x) => ({ currency: x.currency, cents: x.amountCents })));
    if (r) this.out.rebates.push({ seq: this.out.rebates.length + 1, date: r.date, type: r.description, currency: r.currency, amountCents: r.amount });
  }

  private holdingRow(row: Row) {
    const symbol = row.text(SYMBOL);
    if (/^Total\b/i.test(symbol) && !tickerOf(symbol)) return;
    const ticker = tickerOf(symbol);
    const shares = parseDecimal(row.text(QUANTITY));
    if (!ticker || !shares) return this.warn(row, "This holding could not be read.");
    this.out.holdings.push({ ticker, name: symbol.replace(/\([^()]*\)\s*$/, "").trim(), shares, currency: row.text(CURRENCY) || "USD" });
  }

  private dividendRow(row: Row) {
    const amountTitle = this.kind === "tax" ? (this.has(TAX) ? TAX : AMOUNT) : this.grossTitle();
    // Totals can mix gross and tax, so the Cash Report is what these rows are checked against.
    if ([SYMBOL, DESCRIPTION, DATE].some((c) => /^Total/i.test(row.text(c)))) {
      // "Accruals/Paid 0.00/7.70"
      const paid = parseAmount(/\/\s*(\S+)$/.exec(row.text(NET))?.[1] ?? "");
      const currency = row.text(CURRENCY);
      if (paid !== null && this.out.dividends.every((d) => d.currency === currency)) {
        this.compare(row, "net total of the dividends", paid, sum(this.out.dividends.map((d) => d.netCents)));
      }
      return;
    }
    // Announced but not paid yet: no money has moved, and a later statement shows it again as paid.
    if (/accru/i.test(row.text(PHASE))) return;
    const r = this.dated(row, amountTitle, []);
    if (!r) return;
    const symbol = row.text(SYMBOL);
    const ticker = tickerOf(symbol) ?? (/^[A-Z0-9.]{1,8}$/.test(symbol) ? symbol : tickerOf(r.description));
    if (!ticker) return this.warn(row, "This dividend has no ticker, so it was not used.");
    if (this.kind === "tax" || (!this.has(TAX) && /\btax\b/i.test(r.description))) {
      if (r.amount > 0) this.warn(row, "This withholding tax is a positive amount, so it was read as a refund.");
      this.taxes.push({ date: r.date, ticker, currency: r.currency, cents: neg(r.amount), row });
      return;
    }
    // A plain amount, or labelled ones: "Dividend tax: 0.66".
    const taxCents = sum((row.text(TAX).match(/-?[\d,]*\.?\d+/g) ?? []).map((n) => Math.abs(parseAmount(n) ?? 0)));
    const net = this.has(NET) ? parseAmount(row.text(NET)) : null;
    if (net !== null && net !== r.amount - taxCents) this.warn(row, "Gross minus tax does not equal the printed net dividend.");
    this.out.dividends.push({
      seq: this.out.dividends.length + 1, date: r.date, ticker, currency: r.currency,
      grossCents: r.amount, taxCents, netCents: r.amount - taxCents,
    });
  }

  finish(): ParsedTigerStatement {
    this.flush();
    const out = this.out;
    for (const tax of this.taxes) {
      const same = out.dividends.filter((d) => d.ticker === tax.ticker && d.currency === tax.currency);
      const match = same.find((d) => d.date === tax.date && d.taxCents === 0) ?? same.find((d) => d.date === tax.date);
      if (match) {
        match.taxCents += tax.cents;
        match.netCents -= tax.cents;
      } else {
        this.warn(tax.row, "This withholding tax has no dividend on the same day, so it is kept as its own row.");
        out.dividends.push({
          seq: out.dividends.length + 1, date: tax.date, ticker: tax.ticker, currency: tax.currency,
          grossCents: 0, taxCents: tax.cents, netCents: -tax.cents,
        });
      }
    }
    if (!out.accountNumber) throw new StatementError("parse_error", "The account number of this Tiger Brokers statement could not be read.");
    if (!out.cash.length) throw new StatementError("parse_error", "No Cash Report was found in this Tiger Brokers statement.");
    for (const { currency } of out.cash) {
      if (!this.seenCash.has(`${currency}:start`) || !this.seenCash.has(`${currency}:end`)) {
        throw new StatementError("parse_error", `The ${currency} Cash Report has no starting or ending cash.`);
      }
    }
    if (this.startingStock === 0) {
      for (const h of out.holdings) {
        const traded = netShares(out, h.ticker);
        if (!traded.eq(h.shares)) {
          out.warnings.push({ page: null, message: `No stock was held at the start, but the ${h.ticker} trades add up to ${traded.toFixed()} shares and Holdings shows ${h.shares}.`, text: null });
        }
      }
    }
    return out;
  }
}

const SYMBOL = /^Symbol/i;
const QUANTITY = /^Quantity/i;
const PRICE = /^Trade Price/i;
const AMOUNT = /^Amount/i;
const COMM = /^Comm/i;
const GST = /^GST$/i;
const TIME = /^Trade Time/i;
const SETTLE = /^Settle/i;
const ACTIVITY = /^Activity/i;
const CURRENCY = /^Currency$/i;
const DATE = /Date$/i;
const DESCRIPTION = /^Description/i;
const CASH_DIVIDENDS = /^Cash Dividends?$/i;
const GROSS = /^Gross/i;
const PHASE = /^Phase$/i;
const TAX = /Tax/i;
const NET = /^Net\b/i;

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
/** Costs are printed as negative numbers and stored as positive ones. Avoids -0. */
const neg = (cents: Cents): Cents => (cents === 0 ? 0 : -cents);
const toCentsRounded = (d: string): Cents => new Decimal(d).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

/** "Alphabet (GOOG)" -> "GOOG". The name can contain brackets too, so the last pair counts. */
function tickerOf(symbol: string): string | null {
  return /\(([A-Z0-9.\-\s]+)\)\s*$/.exec(symbol)?.[1]?.replace(/\s/g, "") || null;
}

/** Shares bought minus shares sold in the period. */
export function netShares(s: ParsedTigerStatement, ticker: string): Decimal {
  return s.trades.filter((t) => t.ticker === ticker).reduce((n, t) => (t.side === "buy" ? n.plus(t.shares) : n.minus(t.shares)), new Decimal(0));
}

export const tiger: StatementParser = { type: "tiger", detect, parse };
