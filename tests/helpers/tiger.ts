/** A made-up Tiger Brokers monthly statement, laid out like the real one (one section per page). */
import Decimal from "decimal.js";
import { formatCents, type Cents } from "@/shared/money";
import { writePdf, type TextItem } from "./pdf";

export interface TigerBuy {
  /** US date "YYYY-MM-DD" */
  date: string;
  /** US/Eastern "HH:MM:SS" */
  time: string;
  ticker: string;
  name: string;
  shares: number;
  /** Price per share in cents. */
  price: Cents;
  commission: Cents;
  platform: Cents;
  gst: Cents;
}
export interface TigerFx { date: string; time: string; sgd: Cents; usd: Cents }
export interface TigerSpec {
  month: string;
  deposits: { date: string; sgd: Cents }[];
  fx: TigerFx[];
  buys: TigerBuy[];
  rebates: { date: string; type: "Order Rebate" | "Coupon Rebate"; usd: Cents }[];
  /** Cash and shares carried in from the month before. */
  start?: { sgd: Cents; usd: Cents; shares: Record<string, { shares: number; name: string }> };
}

export const fxRate = (f: TigerFx) => new Decimal(f.sgd).div(f.usd).toFixed(5);
export const buyAmount = (b: TigerBuy) => b.shares * b.price;
export const buyFees = (b: TigerBuy) => b.commission + b.platform + b.gst;
const total = <T>(list: T[], of: (t: T) => number) => list.reduce((a, t) => a + of(t), 0);

export function tigerEnd(spec: TigerSpec) {
  const start = spec.start ?? { sgd: 0, usd: 0, shares: {} };
  const shares = structuredClone(start.shares);
  for (const b of spec.buys) {
    shares[b.ticker] = { name: b.name, shares: (shares[b.ticker]?.shares ?? 0) + b.shares };
  }
  return {
    sgd: start.sgd + total(spec.deposits, (d) => d.sgd) - total(spec.fx, (f) => f.sgd),
    usd: start.usd + total(spec.fx, (f) => f.usd) + total(spec.rebates, (r) => r.usd)
      - total(spec.buys, buyAmount) - total(spec.buys, buyFees),
    shares,
  };
}

export function tigerPdf(spec: TigerSpec): Uint8Array {
  const [y, m] = spec.month.split("-").map(Number) as [number, number];
  const last = `${spec.month}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`;
  const start = spec.start ?? { sgd: 0, usd: 0, shares: {} };
  const end = tigerEnd(spec);
  const money = (c: Cents) => formatCents(c);
  const pages: TextItem[][] = [];
  let page: TextItem[] = [];
  let line = 0;
  const put = (x: number, text: string, size?: number) => page.push({ x, y: line, text, size });
  const newPage = () => {
    page = [];
    pages.push(page);
    line = 764; put(870, "Tiger Brokers (Singapore) PTE.LTD.", 18);
    line = 14; put(38, "This statement also serves as a Tax Invoice for GST purpose.", 9);
    line = 700;
  };
  const title = (text: string) => { put(37, text, 18); line -= 40; };
  const row = (cells: [number, string][], gap = 33, size?: number) => {
    for (const [x, t] of cells) put(x, t, size);
    line -= gap;
  };

  newPage();
  line = 633; put(981, `Statement Issuance Date:${last}`);
  line = 614; put(956, `Statement Period:${spec.month}-01 - ${last}`);
  line = 531; title("Account Information");
  line = 469; row([[45, "Account"], [752, "Address"], [910, "Account Category"], [1088, "Base Currency"]], 32, 9);
  row([[45, "99999999"], [957, "Cash"], [1126, "USD"]]);

  newPage();
  title("Cash Report");
  const cash = (currency: string, lines: [string, Cents][], startCents: Cents, endCents: Cents) => {
    row([[38, `Currency: ${currency}`]], 40);
    row([[741, "Total"], [960, "Securities"], [1126, "Fund"]], 33, 9);
    for (const [label, cents] of [["Starting Cash", startCents], ...lines, ["Ending Cash", endCents]] as [string, Cents][]) {
      put(45, label);
      page.push({ x: 761, y: line, text: money(cents), right: true });
      page.push({ x: 999, y: line, text: money(cents), right: true });
      line -= 30;
    }
    line -= 15;
  };
  const trades = total(spec.buys, buyAmount);
  cash("USD", [
    ["Commissions", -total(spec.buys, (b) => b.commission)],
    ["Platform Fees", -total(spec.buys, (b) => b.platform)],
    ["GST", -total(spec.buys, (b) => b.gst)],
    ["Net Trades (Purchase)", -trades],
    ["FX Trade", total(spec.fx, (f) => f.usd)],
    ["Allowance", total(spec.rebates, (r) => r.usd)],
  ], start.usd, end.usd);
  cash("SGD", [
    ["Deposits", total(spec.deposits, (d) => d.sgd)],
    ["FX Trade", -total(spec.fx, (f) => f.sgd)],
  ], start.sgd, end.sgd);

  newPage();
  title("Trades");
  if (spec.fx.length) {
    row([[38, "Forex"]], 40);
    row([[45, "Symbol(Base.Quote)"], [261, "Activity Type"], [381, "Quantity(Base)"], [500, "Trade Price"],
      [617, "Amount(Quote)"], [722, "Notes"], [895, "Trade Time"], [1015, "Settle Date"], [1110, "Currency"]], 32, 9);
    for (const f of spec.fx) {
      put(888, f.date); line -= 7;
      row([[45, "USD.SGD"], [295, "Buy"], [397, new Decimal(f.usd).div(100).toFixed(4)], [507, fxRate(f)],
        [635, money(-f.sgd)], [1005, f.date], [1125, "SGD"]], 7);
      put(843, `${f.time}, US/Eastern`); line -= 33;
    }
    const sgd = money(-total(spec.fx, (f) => f.sgd));
    row([[45, "Total USD.SGD"], [389, new Decimal(total(spec.fx, (f) => f.usd)).div(100).toFixed(4)], [635, sgd], [1125, "SGD"]]);
    row([[45, "Total"], [635, sgd], [1125, "SGD"]], 50);
  }
  if (spec.buys.length) {
    newPage();
    row([[38, "Stock"]], 30);
    row([[291, "Activity"], [507, "Accrued Interest in"], [639, "Realized P&L"], [864, "Realized P&L"], [1070, "Settle"]], 6, 9);
    row([[45, "Symbol"], [182, "Market"], [228, "Exchange"], [338, "Quantity"], [390, "Trade Price"], [459, "Amount"],
      [730, "Comm/Fee"], [796, "GST"], [933, "Notes"], [997, "Trade Time"], [1110, "Currency"]], 6, 9);
    row([[303, "Type"], [561, "Trade"], [627, "(Excluding Fees)"], [854, "(Including Fees)"], [1076, "Date"]], 30, 9);
    const tickers = [...new Set(spec.buys.map((b) => b.ticker))];
    for (const ticker of tickers) {
      const mine = spec.buys.filter((b) => b.ticker === ticker);
      for (const b of mine) {
        if (line < 120) newPage();
        put(990, b.date); put(720, "Commission:"); line -= 7;
        put(45, b.name); put(1068, `${spec.month.slice(0, 4)}-`); line -= 3;
        put(755, money(-b.commission)); line -= 4;
        row([[197, "US"], [225, "NASDAQ"], [298, "Open"], [365, String(b.shares)], [386, new Decimal(b.price).div(100).toFixed(5)],
          [459, money(buyAmount(b))], [564, "0.00"], [673, "0.00"], [790, money(-b.gst)], [898, "0.00"],
          [985, `${b.time}, US`], [1126, "USD"]], 5);
        row([[719, "Platform Fee:"], [45, `(${ticker})`], [1068, b.date.slice(5)]], 9);
        row([[755, money(-b.platform)], [1003, "/Eastern"]], 33);
      }
      row([[45, `Total ${ticker}`], [365, String(total(mine, (b) => b.shares))], [451, money(total(mine, buyAmount))],
        [564, "0.00"], [673, "0.00"], [746, money(-total(mine, (b) => b.commission + b.platform))],
        [790, money(-total(mine, (b) => b.gst))], [898, "0.00"], [1126, "USD"]]);
    }
    row([[45, "Total"], [451, money(trades)], [564, "0.00"], [673, "0.00"],
      [746, money(-total(spec.buys, (b) => b.commission + b.platform))],
      [790, money(-total(spec.buys, (b) => b.gst))], [898, "0.00"], [1126, "USD"]]);
  }

  if (spec.deposits.length) {
    newPage();
    title("Deposits & Withdrawals");
    row([[45, "Date"], [621, "Description"], [897, "Amount"], [1110, "Currency"]], 32, 9);
    for (const d of spec.deposits) row([[45, d.date], [631, "Deposit"], [889, money(d.sgd)], [1125, "SGD"]]);
    row([[643, "Total"], [883, money(total(spec.deposits, (d) => d.sgd))], [1125, "SGD"]]);
  }

  const held = Object.entries(end.shares);
  if (held.length) {
    newPage();
    title("Holdings");
    row([[38, "Stock"]], 40);
    row([[45, "Symbol"], [249, "Quantity"], [308, "Multiplier"], [396, "Cost Price"], [470, "Close Price"], [558, "Value"],
      [624, "Unrealized P&L (Excluding Fees)"], [796, "Unrealized P&L (Including Fees)"], [951, "Initial Margin"],
      [1032, "Maint Margin"], [1110, "Currency"]], 33, 9);
    for (const [ticker, h] of held) {
      put(45, h.name); line -= 7;
      row([[276, String(h.shares)], [330, "1.0"], [375, "100.0000000"], [465, "100.00000"], [541, "100.00"],
        [721, "0.00"], [897, "0.00"], [983, "0.00"], [1064, "0.00"], [1126, "USD"]], 7);
      put(45, `(${ticker})`); line -= 32;
    }
  }

  if (spec.rebates.length) {
    newPage();
    title("Allowance");
    row([[45, "Date"], [669, "Description"], [890, "Amount"], [1110, "Currency"]], 33, 9);
    for (const r of spec.rebates) row([[45, r.date], [653, r.type], [895, money(r.usd)], [1126, "USD"]]);
    row([[649, "Total(In Base)"], [895, money(total(spec.rebates, (r) => r.usd))], [1126, "USD"]]);
  }
  return writePdf(pages, { width: 1191, height: 842, size: 10.5 });
}
