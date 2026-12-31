/** Made-up positioned text for the unit tests. Nothing here comes from a real statement. */
import type { PageText, TextItem } from "./types";

const CHAR = 4.6;

/** Text starting at x. */
export const at = (x: number, y: number, str: string, height = 8): TextItem => ({ str, x, y, width: str.length * CHAR, height, rotated: false });
/** Text ending at x, like amounts. */
export const end = (x: number, y: number, str: string, height = 8): TextItem => ({ ...at(0, y, str, height), x: x - str.length * CHAR });
/** Items come back shuffled, because pdfjs order is not the visual order. */
export const page = (n: number, items: TextItem[], width = 600, height = 840): PageText => ({
  page: n, width, height, items: items.map((i, k) => ({ i, k: (k * 7919) % 101 })).sort((a, b) => a.k - b.k).map((x) => x.i),
});

/* ---------------------------------------------------------------------- OCBC */

export type OcbcRow = { d: string; v?: string; type: string; out?: string; in?: string; bal: string; text?: string[] };
type Entry = OcbcRow | { bf: string } | { cf: string; totals?: [string, string] } | { more: string[] };

export function ocbcPage(n: number, entries: Entry[], period = "1 MAR 2025 TO 31 MAR 2025", account = "111222333001"): PageText {
  const items = [
    at(405, 28, "OCBC Bank"), at(407, 137, "STATEMENT OF ACCOUNT"), at(463, 246, period), at(46, 246, "OCBC TEST ACCOUNT"),
    at(46, 262, `Account No. ${account}`), at(46, 277, "Transaction"), at(92, 277, "Value"),
    at(46, 290, "Date"), at(92, 290, "Date"), at(137, 290, "Description"), at(233, 290, "Cheque"),
    at(331, 290, "Withdrawal"), at(426, 290, "Deposit"), at(512, 290, "Balance"),
    { ...at(580, 798, "Side text of the bank"), rotated: true }, at(488, 798, `RNB01TEST\\${n}`),
    at(19, 801, "Deposit Insurance Scheme"), at(19, 809, "Singapore dollar deposits are insured up to 100,000.00"),
  ];
  let y = 307;
  for (const e of entries) {
    if ("bf" in e) items.push(at(137, y, "BALANCE B/F"), end(560, y, e.bf));
    else if ("cf" in e) {
      items.push(at(137, y, "BALANCE C/F"), end(560, y, e.cf));
      if (e.totals) items.push(at(137, y + 26, "Total Withdrawals/Deposits"), end(379, y + 26, e.totals[0]), end(464, y + 26, e.totals[1]));
    } else {
      const text = "more" in e ? e.more : (e.text ?? []);
      if ("d" in e) {
        items.push(at(46, y, e.d), at(92, y, e.v ?? e.d), end(560, y, e.bal));
        // The type cell can be more than one run of text.
        let x = 137;
        for (const part of e.type.split("|")) {
          items.push(at(x, y, part));
          x += part.length * CHAR + 6;
        }
        if (e.out) items.push(end(379, y, e.out));
        if (e.in) items.push(end(464, y, e.in));
        y += 11;
      }
      for (const t of text) {
        items.push(at(137, y, t));
        y += 11;
      }
    }
    y += 4;
  }
  return page(n, items);
}

/* ----------------------------------------------------------------------- DBS */

export type DbsLine =
  | { account: string; number: string } | { currency: string } | { bf: string } | { total: [string, string, string]; code: string }
  | { d: string; out?: string; in?: string; bal?: string; text?: string[] } | { more: string[] };

export function dbsPage(n: number, lines: DbsLine[]): PageText {
  const items = [
    at(34, 100, "Transaction Details"), at(253, 100, "as at 31 Mar 2025"), at(55, 138, "Deposits"),
    { ...at(16, 764, "DBS Co. side text"), rotated: true },
    at(41, 771, "Transaction Details as of 31 Mar 2025"), at(511, 771, `Page ${n} of 4`), at(248, 787, "PDS_TEST_0001"),
  ];
  let y = 166;
  const header = () => {
    items.push(at(45, y, "Date"), at(113, y, "Description"), at(338, y, "Withdrawal (-)"), at(430, y, "Deposit (+)"), at(515, y, "Balance"));
    y += 25;
  };
  for (const l of lines) {
    if ("account" in l) {
      items.push(at(45, y, l.account), at(441, y, `Account No. ${l.number}`));
      y += 22;
      header();
      continue;
    }
    if ("currency" in l) items.push(at(53, y, `CURRENCY: ${l.currency}`));
    else if ("bf" in l) items.push(at(113, y, "Balance Brought Forward"), end(548, y, l.bf));
    else if ("total" in l) {
      items.push(at(113, y, `Total Balance Carried Forward in ${l.code}:`), end(395, y, l.total[0]), end(474, y, l.total[1]), end(548, y, l.total[2]));
    } else {
      const text = "more" in l ? l.more : (l.text ?? []);
      if ("d" in l) {
        items.push(at(45, y, l.d));
        if (l.out) items.push(end(395, y, l.out));
        if (l.in) items.push(end(474, y, l.in));
        if (l.bal) items.push(end(548, y, l.bal));
      }
      text.forEach((t, i) => items.push(at(113, y + 10 * i, t)));
      y += 10 * Math.max(0, text.length - 1);
    }
    y += 18;
  }
  return page(n, items, 594, 792);
}

/* --------------------------------------------------------------------- Tiger */

const big = 18;
const cell = 9;
type Cell = [edge: "l" | "r", x: number];

/** Builds Tiger pages from top to bottom. A cell is a list of lines centred on its row. */
export class TigerPage {
  private items: TextItem[] = [];
  private y = 129;
  private columns: Cell[] = [];

  constructor(private n: number) {
    this.items.push(at(870, 78, "Tiger Brokers (Singapore) PTE.LTD.", cell), at(38, 828, "This statement also serves as a Tax Invoice for GST purpose.", cell), end(1153, 828, `${n} / 9`, cell));
  }

  title(text: string) {
    this.items.push(at(37, this.y, text, big));
    this.y += 48;
    return this;
  }

  sub(text: string) {
    this.items.push(at(38, this.y, text, 10));
    this.y += 40;
    return this;
  }

  note(...lines: string[]) {
    this.items.push(at(38, this.y, "Note:", cell));
    lines.forEach((l, i) => this.items.push(at(41, this.y + 16 + i * 14, `${i + 1}.`, cell), at(51, this.y + 16 + i * 14, l, cell)));
    this.y += 60 + lines.length * 14;
    return this;
  }

  header(columns: [...Cell, string][]) {
    this.columns = columns.map(([edge, x]) => [edge, x]);
    return this.row(...columns.map((c) => c[2]));
  }

  row(...cells: (string | string[])[]) {
    const tallest = Math.max(...cells.map((c) => (Array.isArray(c) ? c.length : 1)));
    const centre = this.y + ((tallest - 1) * 14) / 2;
    cells.forEach((c, i) => {
      const lines = Array.isArray(c) ? c : [c];
      const [edge, x] = this.columns[i]!;
      lines.forEach((t, k) => {
        const y = centre + (k - (lines.length - 1) / 2) * 14;
        if (t) this.items.push(edge === "l" ? at(x, y, t, cell) : end(x, y, t, cell));
      });
    });
    this.y = centre + ((tallest - 1) * 14) / 2 + 32;
    return this;
  }

  cash(currency: string, lines: [string, string][]) {
    this.sub(`Currency: ${currency}`).header([["l", 45, ""], ["r", 762, "Total"], ["r", 1000, "Securities"], ["r", 1146, "Fund"]]);
    for (const [label, value] of lines) this.row(label, value, value, "0");
    this.y += 10;
    return this;
  }

  stocks() {
    return this.header([
      ["l", 45, "Symbol"], ["r", 210, "Market"], ["r", 323, "Activity Type"], ["r", 371, "Quantity"], ["r", 436, "Trade Price"], ["r", 491, "Amount"],
      ["r", 775, "Comm/Fee"], ["r", 813, "GST"], ["r", 1043, "Trade Time"], ["r", 1095, "Settle"], ["r", 1146, "Currency"],
    ]);
  }

  trade(name: string[], activity: string, quantity: string, price: string, amount: string, time: [string, string], fees: string[] = ["Commission:", "-0.99", "Platform Fee:", "-1.00"]) {
    return this.row(name, "US", activity, quantity, price, amount, fees, "-0.18", [time[0], `${time[1]}, US`, "/Eastern"], ["2025-", "04-01"], "USD");
  }

  forex() {
    return this.header([
      ["l", 45, "Symbol(Base.Quote)"], ["r", 312, "Activity Type"], ["r", 441, "Quantity(Base)"], ["r", 546, "Trade Price"], ["r", 679, "Amount(Quote)"],
      ["r", 941, "Trade Time"], ["r", 1058, "Settle Date"], ["r", 1146, "Currency"],
    ]);
  }

  simple() {
    return this.header([["l", 45, "Date"], ["r", 667, "Description"], ["r", 929, "Amount"], ["r", 1146, "Currency"]]);
  }

  holdings() {
    return this.header([["l", 45, "Symbol"], ["r", 282, "Quantity"], ["r", 345, "Multiplier"], ["r", 1146, "Currency"]]);
  }

  done(): PageText {
    return page(this.n, this.items, 1190, 842);
  }
}

export function tigerFront(startingStock = "0.00"): PageText {
  const p = new TigerPage(1);
  p.title("Account Information").header([["l", 45, "Account"], ["r", 785, "Address"], ["r", 1146, "Base Currency"]]).row("10000001", "1 MADE UP STREET", "USD");
  p.title("Account Overview").header([["l", 45, ""], ["r", 383, "Cash"], ["r", 490, "Stock"], ["r", 1146, "Total"]])
    .row("Beginning Of The Period", "0.00", startingStock, startingStock).row("End Of The Period", "0.00", "9.00", "9.00");
  const done = p.done();
  done.items.push(at(956, 100, "Statement Period:2025-03-01 - 2025-03-31", cell));
  return done;
}
