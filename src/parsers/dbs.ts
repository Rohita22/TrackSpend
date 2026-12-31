import type { Cents } from "../shared/money";
import type { IsoDate, ParsedBankAccount, ParsedBankRow, ParsedBankStatement, ParseWarning } from "../shared/types";
import { finishRows, readMovement } from "./bank-row";
import {
  dayNumber, joinItems, lineText, makeDate, monthNumber, parseLongDate, parseSlashDate, readAmounts, readBankHeader, toLines,
  type BankColumns, type Line,
} from "./layout";
import { StatementError, type PageText, type StatementParser } from "./types";

const KNOWN_TYPES =
  /^(Advice )?(Funds? Transfer|FAST (Payment|Collection|Receipt)|FAST Payment \/ Receipt|PayNow Transfer|Incoming PayNow.*|Debit Card Transaction|Point-of-Sale Transaction.*|NETS QR.*|Cash Withdrawal.*|ATM Cash Withdrawal|Cash Deposit.*|GIRO.*|Inter-?bank GIRO.*|Interest Earned|Bonus Interest|Salary|Service Charge|Cheque.*|Remittance.*|Standing Instruction|Bill Payment.*|Cashback|Cash Rebate|Currency Conversion Fee)$/i;

const SECTION = /^Transaction Details\b/i;
const FOOTER = /\bPage \d+ of \d+$|^PDS_\w+$/i;
const ACCOUNT_NO = /^(.*?)\s*Account No\.?\s*:?\s*([\d][\d -]+\d)$/i;
/** Headings over groups of accounts. */
const GROUP = /^(Deposits|Current and Savings Accounts?|Savings Accounts?|Current Accounts?|Multi-?Currency Accounts?)( \(continued\))?$/i;

const CURRENCY_NAMES: Record<string, string> = {
  "UNITED STATES DOLLAR": "USD", "STERLING POUND": "GBP", "POUND STERLING": "GBP", "RENMINBI": "CNH", "CHINESE RENMINBI": "CNH",
  "OFFSHORE RENMINBI": "CNH", "OFFSHORE CHINESE RENMINBI": "CNH", "CHINESE RENMINBI (OFFSHORE)": "CNH", "MALAYSIAN RINGGIT": "MYR", "THAI BAHT": "THB",
};
const display = new Intl.DisplayNames("en", { type: "currency" });
for (const code of Intl.supportedValuesOf("currency")) CURRENCY_NAMES[display.of(code)!.toUpperCase()] ??= code;

interface Open {
  account: ParsedBankAccount;
  opened: boolean;
  closed: boolean;
  lastBalance: Cents | null;
}

function detect(pages: PageText[]): boolean {
  let dbs = false;
  let section = false;
  for (const p of pages) {
    const lines = toLines(p);
    if (p.items.some((i) => /\bDBS\b|\bPOSB\b/.test(i.str))) dbs = true;
    const text = lines.map(lineText);
    if (text.some((t) => /Consolidated Statement/i.test(t)) || (text.some((t) => SECTION.test(t)) && lines.some((l) => readBankHeader(l)))) section = true;
  }
  return dbs && section;
}

function parse(pages: PageText[]): ParsedBankStatement {
  const warnings: ParseWarning[] = [];
  const all = pages.map((p) => ({ page: p.page, lines: toLines(p) }));
  const period = readPeriod(all.flatMap((p) => p.lines));
  const accounts = new Map<string, Open>();
  let columns: BankColumns | null = null;
  let heading = null as { name: string; number: string } | null;
  let currency: string | null = null;
  let current: Open | null = null;
  let row: { data: ParsedBankRow; lines: string[] } | null = null;

  const finishRow = () => {
    if (row) row.data.rawText = row.lines.join("\n");
    row = null;
  };

  for (const { page, lines } of all) {
    // The page is part of the section when its title or its footer says so.
    if (!lines.some((l) => SECTION.test(lineText(l)))) continue;
    const title = lines.findIndex((l) => SECTION.test(lineText(l)) && !FOOTER.test(lineText(l)));

    for (const line of lines.slice(title + 1)) {
      const text = lineText(line);
      const warn = (message: string) => warnings.push({ page, message, text });
      if (FOOTER.test(text) || GROUP.test(text)) continue;

      const header = readBankHeader(line);
      if (header) {
        columns = header;
        continue;
      }
      const acc = ACCOUNT_NO.exec(text);
      if (acc) {
        const number = acc[2]!.replace(/\D/g, "");
        if (heading?.number !== number) {
          finishRow();
          current = null;
          currency = null;
        }
        heading = { name: acc[1]!.replace(/\s*\((continued|cont'd)\)/i, "").trim() || "DBS account", number };
        continue;
      }
      const cur = /^CURRENCY\s*:\s*(.+?)(?:\s*\((?:continued|cont'd)\))?$/i.exec(text);
      if (cur) {
        const name = cur[1]!.toUpperCase();
        const code = /^[A-Z]{3}$/.test(name) ? name : CURRENCY_NAMES[name];
        if (!code) warn("This currency is not known, so its printed name is used.");
        if (currency !== (code ?? name)) {
          finishRow();
          current = null;
        }
        currency = code ?? name;
        continue;
      }
      if (!columns) {
        warn("This line comes before the table header, so it was not used.");
        continue;
      }

      const c = columns;
      const dates = joinItems(line.items.filter((i) => i.x < c.description - 4));
      const amounts = readAmounts(line.items.filter((i) => i.x >= c.description - 4), c);
      const label = joinItems(amounts.rest);

      if (/^Balance Brought Forward/i.test(label)) {
        if (!heading || amounts.balance === null) {
          warn("An opening balance could not be matched to an account.");
          continue;
        }
        const printed = line.items.map((i) => /^([A-Z]{3})\s*[\d,]+\.\d\d/.exec(i.str.trim())?.[1]).find(Boolean)
          ?? /\b([A-Z]{3})$/.exec(label)?.[1];
        currency ??= printed ?? "SGD";
        const key = `${heading.number}/${currency}`;
        const known = accounts.get(key);
        if (known) {
          // Printed again at the top of a continuation page.
          if (known.lastBalance !== amounts.balance) warn("The balance brought forward differs from the last balance on the page before.");
          current = known;
          continue;
        }
        finishRow();
        current = {
          opened: true, closed: false, lastBalance: amounts.balance,
          account: {
            bank: "DBS", accountNumber: heading.number, accountName: heading.name, currency,
            periodStart: period.start, periodEnd: period.end, openingCents: amounts.balance, closingCents: amounts.balance,
            printedWithdrawalsCents: null, printedDepositsCents: null, rows: [],
          },
        };
        accounts.set(key, current);
        continue;
      }
      if (/^Total Balance Carried Forward/i.test(label)) {
        finishRow();
        if (!current || amounts.balance === null) {
          warn("A closing balance could not be matched to an account.");
          continue;
        }
        current.account.closingCents = amounts.balance;
        current.account.printedWithdrawalsCents = amounts.withdrawal;
        current.account.printedDepositsCents = amounts.deposit;
        current.closed = true;
        current = null;
        currency = null;
        continue;
      }
      if (/^Balance Carried Forward/i.test(label)) {
        if (current && amounts.balance !== null && amounts.balance !== current.lastBalance) {
          warn("The balance carried forward differs from the last balance on this page.");
        }
        continue;
      }

      const date = parseSlashDate(dates);
      if (date) {
        finishRow();
        if (!current) {
          warn("This row comes before an opening balance, so it was left out.");
          continue;
        }
        const movement = readMovement(amounts, current.lastBalance, { page, text }, warnings);
        if (!movement) {
          if (amounts.balance === null) warn("This row has a date but no amount, so it was left out.");
          else if (amounts.balance !== current.lastBalance) warn("The closing row's balance differs from the row before.");
          else if (label) warn("This row has a balance but no amount, so it was read as a closing row.");
          continue;
        }
        if (date < period.start || date > period.end) warn("This row's date is outside the statement period.");
        row = {
          lines: label ? [label] : [],
          data: {
            seq: current.account.rows.length + 1, page, date, valueDate: null, purchaseDate: null,
            bankType: label, knownType: KNOWN_TYPES.test(label), rawText: "", ...movement,
            originalCurrency: null, originalAmount: null, feeForSeq: null,
          },
        };
        current.account.rows.push(row.data);
        current.lastBalance = movement.balanceCents;
        continue;
      }

      const hasAmount = amounts.withdrawal !== null || amounts.deposit !== null || amounts.balance !== null;
      if (!row || dates || hasAmount || Math.abs(line.items[0]!.x - c.description) > 4) {
        warn("This line could not be matched to a transaction.");
        continue;
      }
      row.lines.push(label);
      const value = /^VALUE DATE\s*:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})$/i.exec(label);
      if (value) row.data.valueDate = parseSlashDate(value[1]!);
      else if (/card|point-of-sale/i.test(row.data.bankType)) row.data.purchaseDate ??= cardDate(label, row.data.date);
    }
  }
  finishRow();

  if (accounts.size === 0) {
    throw new StatementError("parse_error", "No account with a balance was found in the Transaction Details of this DBS statement.");
  }
  for (const { account, closed } of accounts.values()) {
    const name = `the ${account.currency} account ending ${account.accountNumber.slice(-4)}`;
    if (!closed) throw new StatementError("parse_error", `This DBS statement has no closing total for ${name}. The file may be incomplete.`);
    if (account.printedWithdrawalsCents === null || account.printedDepositsCents === null) {
      warnings.push({ page: null, message: `The printed totals of ${name} were not found, so they could not be compared.`, text: null });
    }
    finishRows(account.rows, account.currency);
  }
  warnAboutMissingAccounts(all, accounts, warnings);
  return { type: "dbs", accounts: [...accounts.values()].map((a) => a.account), warnings };
}

/** The statement prints only its end date. It is monthly, so the period starts on the 1st. */
function readPeriod(lines: Line[]): { start: IsoDate; end: IsoDate } {
  for (const re of [/^Transaction Details as (?:of|at) (\d{1,2} [A-Z]{3,9} \d{4})/i, /as (?:of|at) (\d{1,2} [A-Z]{3,9} \d{4})/i]) {
    for (const l of lines) {
      const end = parseLongDate(re.exec(lineText(l))?.[1] ?? "");
      if (end) return { start: `${end.slice(0, 7)}-01`, end };
    }
  }
  throw new StatementError("parse_error", "The date of this DBS statement could not be read.");
}

/** Card lines end in the purchase date with no year ("SHOP SI SG 28OCT"): the latest one not after the row. */
function cardDate(line: string, rowDate: IsoDate): IsoDate | null {
  const m = /\b(\d{2}) ?(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/i.exec(line);
  if (!m) return null;
  const year = Number(rowDate.slice(0, 4));
  for (const y of [year, year - 1]) {
    const d = makeDate(y, monthNumber(m[2]!), Number(m[1]));
    if (d && dayNumber(d) <= dayNumber(rowDate)) return d;
  }
  return null;
}

/** Every account in the Account Summary should have shown up in the details. */
function warnAboutMissingAccounts(all: { page: number; lines: Line[] }[], accounts: Map<string, Open>, warnings: ParseWarning[]) {
  const found = new Set([...accounts.values()].map((a) => a.account.accountNumber));
  for (const { page, lines } of all) {
    if (!lines.some((l) => /^Account Summary/i.test(lineText(l)))) continue;
    for (const l of lines) {
      const number = l.items.map((i) => i.str.trim()).find((s) => /^\d{3,4}-\d{4,}-\d$/.test(s))?.replace(/\D/g, "");
      if (number && !found.has(number)) {
        warnings.push({ page, message: `The account ending ${number.slice(-4)} is in the summary but has no transaction details.`, text: lineText(l) });
      }
    }
  }
}

export const dbs: StatementParser = { type: "dbs", detect, parse };
