/** Made-up OCBC and DBS statements, laid out like the real ones. Every name and number here is invented. */
import { formatCents, type Cents } from "@/shared/money";
import { writePdf, type TextItem } from "./pdf";

export interface Row {
  /** "YYYY-MM-DD" */
  date: string;
  type: string;
  details: string[];
  out?: Cents;
  in?: Cents;
}

export interface StatementSpec {
  /** "YYYY-MM" */
  month: string;
  opening: Cents;
  rows: Row[];
  /** Print a different amount on one row (1-based) while balances and totals stay as they were. */
  alter?: { row: number; by: Cents };
}

export const OCBC_NUMBER = "500000000001";
export const DBS_NUMBER = "000-000000-1";
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

function parts(spec: StatementSpec) {
  const [y, m] = spec.month.split("-").map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const rows = [...spec.rows].sort((a, b) => a.date.localeCompare(b.date));
  let balance = spec.opening;
  let totalOut = 0;
  let totalIn = 0;
  const printed = rows.map((row, i) => {
    balance += (row.in ?? 0) - (row.out ?? 0);
    totalOut += row.out ?? 0;
    totalIn += row.in ?? 0;
    const bump = spec.alter?.row === i + 1 ? spec.alter.by : 0;
    return {
      row,
      balance,
      out: row.out === undefined ? undefined : row.out + bump,
      in: row.in === undefined ? undefined : row.in + bump,
    };
  });
  return { y, m, lastDay, printed, closing: balance, totalOut, totalIn };
}

const ddmm = (iso: string) => `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const slashed = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function ocbcPdf(spec: StatementSpec): Uint8Array {
  const { y, m, lastDay, printed, closing, totalOut, totalIn } = parts(spec);
  const period = `1 ${MONTHS[m - 1]} ${y} TO ${lastDay} ${MONTHS[m - 1]} ${y}`;
  const pages: TextItem[][] = [];
  let page: TextItem[] = [];
  let line = 0;
  const put = (x: number, text: string, right = false) => page.push({ x, y: line, text, right });
  const newPage = () => {
    page = [];
    pages.push(page);
    line = 814; put(405, "OCBC Bank");
    line = 804; put(405, "65 Chulia Street, OCBC Centre");
    line = 705; put(405, "STATEMENT OF ACCOUNT");
    line = 596; put(463, period); put(46, "OCBC FRANK ACCOUNT");
    line = 580; put(46, `Account No. ${OCBC_NUMBER}`);
    line = 565; put(46, "Transaction"); put(92, "Value");
    line = 552; put(46, "Date"); put(92, "Date"); put(137, "Description"); put(233, "Cheque");
    put(331, "Withdrawal"); put(426, "Deposit"); put(512, "Balance");
    line = 535;
  };
  newPage();
  put(137, "BALANCE B/F"); put(561, formatCents(spec.opening), true);
  line -= 14;
  for (const p of printed) {
    if (line - p.row.details.length * 11 < 70) newPage();
    put(46, ddmm(p.row.date)); put(92, ddmm(p.row.date)); put(137, p.row.type);
    if (p.out !== undefined) put(379, formatCents(p.out), true);
    if (p.in !== undefined) put(464, formatCents(p.in), true);
    put(561, formatCents(p.balance), true);
    for (const d of p.row.details) { line -= 11; put(137, d); }
    line -= 14;
  }
  if (line < 120) newPage();
  put(137, "BALANCE C/F"); put(561, formatCents(closing), true);
  line -= 26; put(137, "Total Withdrawals/Deposits"); put(379, formatCents(totalOut), true); put(464, formatCents(totalIn), true);
  line -= 11; put(137, "Total Interest Paid This Year"); put(464, "0.00", true);
  line -= 44; put(46, "CHECK YOUR STATEMENT");
  return writePdf(pages, { width: 595, height: 842, size: 7 });
}

export function dbsPdf(spec: StatementSpec): Uint8Array {
  const { y, m, lastDay, printed, closing, totalOut, totalIn } = parts(spec);
  const name = MONTHS[m - 1]!;
  const asAt = `${lastDay} ${name[0]}${name.slice(1).toLowerCase()} ${y}`;
  const pages: TextItem[][] = [];
  let page: TextItem[] = [];
  let line = 0;
  const put = (x: number, text: string, right = false) => page.push({ x, y: line, text, right });

  page = []; pages.push(page);
  line = 711; put(401, "Consolidated Statement");
  line = 508; put(34, "Account Summary"); put(231, `as at ${asAt}`);
  line = 361; put(45, "Account"); put(271, "Account No."); put(442, "Balance"); put(515, "Balance");
  line = 333; put(45, "DBS Multiplier Account"); put(271, DBS_NUMBER); put(398, "SGD");
  put(480, formatCents(closing), true); put(551, formatCents(closing), true);

  const newPage = () => {
    page = []; pages.push(page);
    line = 692; put(34, "Transaction Details"); put(253, `as at ${asAt}`);
    line = 626; put(45, "DBS Multiplier Account"); put(441, `Account No. ${DBS_NUMBER}`);
    line = 604; put(45, "Date"); put(113, "Description"); put(338, "Withdrawal (-)"); put(430, "Deposit (+)"); put(515, "Balance");
    line = 574; put(53, "CURRENCY: SINGAPORE DOLLAR");
    line = 549;
  };
  newPage();
  put(113, "Balance Brought Forward"); put(548, `SGD ${formatCents(spec.opening)}`, true);
  line -= 18;
  for (const p of printed) {
    if (line - p.row.details.length * 11 < 60) newPage();
    put(45, slashed(p.row.date)); put(113, p.row.type);
    if (p.out !== undefined) put(395, formatCents(p.out), true);
    if (p.in !== undefined) put(474, formatCents(p.in), true);
    put(548, formatCents(p.balance), true);
    for (const d of p.row.details) { line -= 11; put(113, d); }
    line -= 17;
  }
  if (line < 80) newPage();
  put(45, slashed(`${spec.month}-${lastDay}`)); put(548, formatCents(closing), true);
  line -= 23; put(113, "Total Balance Carried Forward in SGD:");
  put(395, formatCents(totalOut), true); put(474, formatCents(totalIn), true); put(548, formatCents(closing), true);
  return writePdf(pages, { width: 594, height: 792, size: 9 });
}

/* ------------------------------------------------------------- row builders */

const short = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

export const card = (date: string, merchant: string, out: Cents): Row => ({
  date, type: "DEBIT PURCHASE", details: [short(date), `xx-0000 ${merchant}`, "S"], out,
});
export const payNowPerson = (date: string, name: string, out: Cents): Row => ({
  date, type: "FAST PAYMENT", details: ["via PayNow-Mobile", `to ${name}`, "OTHR-OTHR"], out,
});
export const fromPerson = (date: string, name: string, amount: Cents): Row => ({
  date, type: "PAYMENT/TRANSFER", details: ["via PayNow-DBSS", `from ${name}`, "OTHR PayNow Transfer"], in: amount,
});
export const toTiger = (date: string, out: Cents): Row => ({
  date, type: "FAST PAYMENT", details: ["via PayNow-UEN", "to TIGER BROKERS"], out,
});
export const atm = (date: string, out: Cents): Row => ({ date, type: "CASH WITHDRAWAL", details: ["ATM"], out });
export const interest = (date: string, amount: Cents): Row => ({ date, type: "INTEREST CREDIT", details: [], in: amount });
export const rebate = (date: string, amount: Cents): Row => ({ date, type: "CASH REBATE", details: [], in: amount });
/** The DBS sample holds no card purchase, so this layout is an assumption. */
export const dbsCard = (date: string, merchant: string, out: Cents): Row => ({
  date, type: "Debit Card Transaction", details: [merchant], out,
});
export const netsQr = (date: string, merchant: string, out: Cents): Row => ({
  date, type: "NETS QR", details: ["00000000", "NETS QR PURCHASE", merchant], out,
});
