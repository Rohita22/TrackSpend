"use client";
import { plural, amount, dateLabel } from "@/lib/client/format";
import type { CheckResult, ImportPreview, ParsedBankRow, ParsedBankStatement } from "@/shared/types";
import { Figures, RowsTable, type Draft, type Editor, type FieldSpec, type Values } from "./editing";

const FIELDS: FieldSpec[] = [
  { key: "date", label: "Date", kind: "date" },
  { key: "direction", label: "Direction", kind: "choice", options: [{ value: "out", label: "Money out" }, { value: "in", label: "Money in" }] },
  { key: "amountCents", label: "Amount", kind: "money", aboveZero: true },
  { key: "balanceCents", label: "Balance after it", kind: "signed" },
  { key: "rawText", label: "Bank description", kind: "area" },
];

const FIGURES: FieldSpec[] = [
  { key: "openingCents", label: "Opening balance", kind: "signed" },
  { key: "closingCents", label: "Closing balance", kind: "signed" },
  { key: "printedWithdrawalsCents", label: "Printed total out", kind: "money", optional: true },
  { key: "printedDepositsCents", label: "Printed total in", kind: "money", optional: true },
];

const firstLine = (text: string) => text.trim().split("\n")[0]!.trim();

/** Numbers follow the order on the statement, and a fee keeps pointing at its purchase. */
function renumber(rows: ParsedBankRow[]): ParsedBankRow[] {
  const now = new Map(rows.map((r, i) => [r.seq, i + 1]));
  return rows.map((r, i) => ({ ...r, seq: i + 1, feeForSeq: r.feeForSeq === null ? null : now.get(r.feeForSeq) ?? null }));
}

export function BankAccount({ statement, index, data, failed, editor }: {
  statement: ParsedBankStatement; index: number; data: ImportPreview; failed: CheckResult[]; editor: Editor | null;
}) {
  const account = statement.accounts[index]!;
  const duplicates = new Set(data.duplicates.filter((d) => d.accountIndex === index).map((d) => d.rowSeq));
  const bad = new Set(failed.filter((c) => c.accountIndex === index).map((c) => c.rowSeq));
  const title = `${account.accountNumber} ${account.currency}`;
  const withAccount = (change: Partial<typeof account>): ParsedBankStatement =>
    ({ ...statement, accounts: statement.accounts.map((a, i) => (i === index ? { ...a, ...change } : a)) });
  const withRows = (rows: ParsedBankRow[]) => withAccount({ rows: renumber(rows) });

  const changed = (base: ParsedBankRow, v: Values): ParsedBankRow => {
    const rawText = String(v.rawText);
    const typeFollows = !base.bankType || base.bankType === firstLine(base.rawText);
    return {
      ...base, date: String(v.date), direction: v.direction as ParsedBankRow["direction"],
      amountCents: v.amountCents as number, balanceCents: v.balanceCents as number,
      rawText, bankType: typeFollows ? firstLine(rawText) : base.bankType,
    };
  };

  /** A new row at position `at`, dated like its neighbour. */
  const fresh = (at: number): Draft => {
    const near = account.rows[at] ?? account.rows[at - 1];
    const base: ParsedBankRow = {
      seq: 0, page: near?.page ?? 1, date: near?.date ?? account.periodEnd, valueDate: null, purchaseDate: null, bankType: "",
      knownType: true, rawText: "", direction: "out", amountCents: 0, balanceCents: 0,
      originalCurrency: null, originalAmount: null, feeForSeq: null,
    };
    return {
      name: "a new row", fields: FIELDS,
      values: { date: base.date, direction: "out", amountCents: null, balanceCents: null, rawText: "" },
      apply: (v) => withRows(account.rows.toSpliced(at, 0, changed(base, v))),
    };
  };

  const printed = [
    account.printedWithdrawalsCents === null ? null : `${amount(account.printedWithdrawalsCents)} out`,
    account.printedDepositsCents === null ? null : `${amount(account.printedDepositsCents)} in`,
  ].filter(Boolean).join(" and ");

  return (
    <section aria-label={`Account ${title}`} className="mt-11">
      <h2 className="text-body">{account.accountName}, account {account.accountNumber}, {account.currency}</h2>
      <p className="mb-2 text-muted">
        {dateLabel(account.periodStart)} to {dateLabel(account.periodEnd)}. {account.currency} {amount(account.openingCents)} at the start,{" "}
        {amount(account.closingCents)} at the end. {printed && `Printed totals: ${printed}. `}{plural(account.rows.length, "row")}
        {duplicates.size > 0 && `, ${duplicates.size} already uploaded`}.
      </p>
      {editor && (
        <Figures id={`figures-${index}`} button="Correct these figures" editor={editor} draft={{
          name: `the figures of account ${title}`, fields: FIGURES,
          values: {
            openingCents: account.openingCents, closingCents: account.closingCents,
            printedWithdrawalsCents: account.printedWithdrawalsCents, printedDepositsCents: account.printedDepositsCents,
          },
          apply: (v) => withAccount(v as Partial<typeof account>),
        }} />
      )}
      <RowsTable id={`account-${index}`} label={`Rows of account ${title}`} editor={editor}
        columns={[["Row"], ["Date"], ["Bank description"], ["Out", true], ["In", true], ["Balance", true]]}
        add={() => fresh(account.rows.length)}
        rows={account.rows.map((r, at) => ({
          key: r.seq, name: `row ${r.seq}`, bad: bad.has(r.seq), fields: FIELDS,
          values: { date: r.date, direction: r.direction, amountCents: r.amountCents, balanceCents: r.balanceCents, rawText: r.rawText },
          apply: (v) => withRows(account.rows.toSpliced(at, 1, changed(r, v))),
          remove: () => withRows(account.rows.toSpliced(at, 1)),
          insert: () => fresh(at),
          cells: [
            <span key="seq" className="text-muted">{r.seq}</span>,
            dateLabel(r.date),
            <span key="text">
              <pre className="font-mono text-small whitespace-pre">{r.rawText}</pre>
              {duplicates.has(r.seq) && <span className="text-small text-muted">Already uploaded</span>}
              {bad.has(r.seq) && <span className="text-small text-warn">Check this row</span>}
            </span>,
            r.direction === "out" ? amount(r.amountCents) : "",
            r.direction === "in" ? amount(r.amountCents) : "",
            amount(r.balanceCents),
          ],
        }))} />
    </section>
  );
}
