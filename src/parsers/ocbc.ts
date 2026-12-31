import type { Cents } from "../shared/money";
import type { ParsedBankAccount, ParsedBankRow, ParsedBankStatement, ParseWarning } from "../shared/types";
import { finishRows, readMovement } from "./bank-row";
import {
  joinItems, lineText, monthNumber, parseLongDate, parseSlashDate, readAmounts, readBankHeader, resolveYear, toLines,
  type BankColumns, type Line,
} from "./layout";
import { StatementError, type PageText, type StatementParser } from "./types";

const KNOWN_TYPES = new Set([
  "DEBIT PURCHASE", "NETS QR", "POS PURCHASE NETS", "FAST PAYMENT", "PAYMENT/TRANSFER", "FUND TRANSFER",
  "CASH WITHDRAWAL ATM", "IBG GIRO", "CASH REBATE", "CREDIT ADVICE", "CCY CONVERSION FEE", "INTEREST CREDIT",
]);

const PERIOD = /(\d{1,2} [A-Z]{3} \d{4}) TO (\d{1,2} [A-Z]{3} \d{4})/i;
const ROW_DATES = /^(\d{1,2}) ?([A-Z]{3})(?: (\d{1,2}) ?([A-Z]{3}))?$/i;
/** Printed under the table on every page. */
const FOOTER = /^Deposit Insurance Scheme/i;
/** The bank's own form code, such as "RNB01ABCD\3". */
const FORM_CODE = /^[A-Z0-9]+\\\d+$/;

interface Open {
  account: ParsedBankAccount;
  opened: boolean;
  closed: boolean;
  lastBalance: Cents | null;
}

function detect(pages: PageText[]): boolean {
  return pages.some((p) => {
    const lines = toLines(p);
    const text = lines.map(lineText).join("\n");
    return /OCBC/.test(text) && /STATEMENT OF ACCOUNT/i.test(text) && lines.some((l) => readBankHeader(l));
  });
}

function parse(pages: PageText[]): ParsedBankStatement {
  const warnings: ParseWarning[] = [];
  const accounts = new Map<string, Open>();
  let current: Open | null = null;
  // Stays set over a page break, so a description can continue on the next page.
  let row: { data: ParsedBankRow; lines: string[] } | null = null;

  const finishRow = () => {
    if (row) row.data.rawText = row.lines.join("\n");
    row = null;
  };

  for (const page of pages) {
    const lines = toLines(page);
    const headerAt = lines.findIndex((l) => readBankHeader(l));
    if (headerAt < 0) {
      warnAboutRows(lines, warnings);
      continue;
    }
    const columns = readBankHeader(lines[headerAt]!)!;
    const top = lines.slice(0, headerAt);
    const account = readAccount(top, page.page);
    let next = accounts.get(account.accountNumber);
    if (!next) {
      next = { account, opened: false, closed: false, lastBalance: null };
      accounts.set(account.accountNumber, next);
    }
    if (next !== current) finishRow();
    current = next;
    const acc = current.account;

    for (const line of lines.slice(headerAt + 1)) {
      const text = lineText(line);
      if (FOOTER.test(text)) break;
      if (FORM_CODE.test(text)) continue;
      const warn = (message: string) => warnings.push({ page: page.page, message, text });

      const { dates, body } = splitDates(line, columns);
      const amounts = readAmounts(body, columns);
      const label = joinItems(amounts.rest);

      if (current.closed) {
        if (/^Total Withdrawals\s*\/\s*Deposits/i.test(label)) {
          acc.printedWithdrawalsCents = amounts.withdrawal;
          acc.printedDepositsCents = amounts.deposit;
        }
        warnAboutRows([line], warnings);
        continue; // interest totals, average balance, notices and promotions
      }
      if (/^BALANCE B\/F/i.test(label)) {
        if (amounts.balance === null) warn("The opening balance could not be read.");
        else if (!current.opened) {
          acc.openingCents = current.lastBalance = amounts.balance;
          current.opened = true;
        }
        continue;
      }
      if (/^BALANCE C\/F/i.test(label)) {
        finishRow();
        if (amounts.balance === null) warn("The closing balance could not be read.");
        else {
          acc.closingCents = amounts.balance;
          current.closed = true;
        }
        continue;
      }

      const d = ROW_DATES.exec(dates);
      if (d) {
        finishRow();
        const printed = resolveYear(Number(d[1]), monthNumber(d[2]!), acc.periodStart, acc.periodEnd);
        const valueDate = d[3] ? resolveYear(Number(d[3]), monthNumber(d[4]!), acc.periodStart, acc.periodEnd) : null;
        const inPeriod = (day: string) => day >= acc.periodStart && day <= acc.periodEnd;
        // OCBC books some rows just outside the month (interest for 31 JAN on 01 FEB, a purchase of 31 MAY valued
        // 02 JUN). The value date then says which month's statement it belongs to.
        const date = printed && !inPeriod(printed) && valueDate && inPeriod(valueDate) ? valueDate : printed;
        const movement = readMovement(amounts, current.lastBalance, { page: page.page, text }, warnings);
        if (!date || !movement) {
          warn(date ? "This row has a date but no amount, so it was left out." : "This row's date could not be read, so it was left out.");
          continue;
        }
        if (!inPeriod(date)) warn("This row's date is outside the statement period.");
        const type = joinItems(amounts.rest.filter((i) => !isCheque(i.x, i.str, columns)));
        row = {
          lines: label ? [label] : [],
          data: {
            seq: acc.rows.length + 1, page: page.page, date,
            valueDate,
            purchaseDate: null, bankType: type, knownType: KNOWN_TYPES.has(type.toUpperCase()), rawText: "",
            ...movement, originalCurrency: null, originalAmount: null, feeForSeq: null,
          },
        };
        acc.rows.push(row.data);
        current.lastBalance = movement.balanceCents;
        continue;
      }

      const hasAmount = amounts.withdrawal !== null || amounts.deposit !== null || amounts.balance !== null;
      const inDescription = Math.abs(line.items[0]!.x - columns.description) <= 4;
      if (!row || dates || hasAmount || !inDescription) {
        warn("This line could not be matched to a transaction.");
        continue;
      }
      if (row.lines.length === 1) row.data.purchaseDate = parseSlashDate(label);
      row.lines.push(label);
    }
  }
  finishRow();

  if (accounts.size === 0) throw new StatementError("parse_error", "No account was found in this OCBC statement.");
  for (const { account, opened, closed } of accounts.values()) {
    if (!opened) throw new StatementError("parse_error", "This OCBC statement has no opening balance (BALANCE B/F). The file may be incomplete.");
    if (!closed) throw new StatementError("parse_error", "This OCBC statement has no closing balance (BALANCE C/F). The file may be incomplete.");
    if (account.printedWithdrawalsCents === null || account.printedDepositsCents === null) {
      warnings.push({ page: null, message: "The printed totals were not found, so they could not be compared.", text: null });
    }
    finishRows(account.rows, account.currency);
  }
  return { type: "ocbc", accounts: [...accounts.values()].map((a) => a.account), warnings };
}

/** Dates sit left of the description; everything else is the body. */
function splitDates(line: Line, c: BankColumns) {
  const isDate = (x: number) => x < c.description - 4;
  return {
    dates: joinItems(line.items.filter((i) => isDate(i.x))),
    body: line.items.filter((i) => !isDate(i.x)),
  };
}

const isCheque = (x: number, str: string, c: BankColumns) =>
  c.cheque !== null && x >= c.cheque - 10 && /^\d+$/.test(str.trim());

function readAccount(top: Line[], page: number): ParsedBankAccount {
  const text = top.map(lineText).join("\n");
  const period = PERIOD.exec(text);
  const start = period && parseLongDate(period[1]!);
  const end = period && parseLongDate(period[2]!);
  if (!start || !end) throw new StatementError("parse_error", `The statement period could not be read on page ${page}.`);

  const at = top.findIndex((l) => /Account No/i.test(lineText(l)));
  const number = at < 0 ? "" : (/Account No\.?\s*:?\s*([\d -]+)/i.exec(lineText(top[at]!))?.[1] ?? "").replace(/\D/g, "");
  if (!number) throw new StatementError("parse_error", `The account number could not be read on page ${page}.`);
  const left = top[at]!.items.find((i) => /Account/i.test(i.str))!.x;
  const above = top.slice(0, at).reverse().flatMap((l) => l.items.filter((i) => Math.abs(i.x - left) <= 4));
  return {
    bank: "OCBC", accountNumber: number, accountName: above[0]?.str.trim() || "OCBC account", currency: "SGD",
    periodStart: start, periodEnd: end, openingCents: 0, closingCents: 0,
    printedWithdrawalsCents: null, printedDepositsCents: null, rows: [],
  };
}

/** A page with no table header is a legend or a promotion, unless it holds something shaped like a row. */
function warnAboutRows(lines: Line[], warnings: ParseWarning[]) {
  for (const l of lines) {
    const text = lineText(l);
    if (/^\d{1,2} [A-Z]{3} \d{1,2} [A-Z]{3}\b.*\d\.\d\d$/.test(text)) {
      warnings.push({ page: l.page, message: "This looks like a transaction, but it is outside the transaction table.", text });
    }
  }
}

export const ocbc: StatementParser = { type: "ocbc", detect, parse };
