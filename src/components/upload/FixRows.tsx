"use client";

import { useEffect, useRef, useState } from "react";
import { AmountField, Icon, Table, TBody, Td, Th, THead, Tr } from "@/components/ui";
import { amount, dayLabel } from "@/lib/client/format";
import type { UploadController } from "@/lib/client/uploadController";
import { correctRow, failedChecks, rowsAround, type UploadFile } from "@/lib/client/uploadSession";
import type { CheckResult, ParsedStatement } from "@/shared/types";

/** The failed row with its neighbours; the wrong amount can be typed over, and is checked while typing. */
export function FixRows({ file, statement, controller }: {
  file: UploadFile;
  statement: ParsedStatement;
  controller: UploadController;
}) {
  const failed = failedChecks(file);
  // Kept from the first failure, so the row stays on screen once it is right.
  const [first] = useState<CheckResult | undefined>(() => failed.find((c) => c.rowSeq !== null) ?? failed[0]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!first) return null;
  const rows = rowsAround(statement, first);
  const account = statement.type === "tiger" || first.accountIndex === null ? null : statement.accounts[first.accountIndex];

  const change = (rowSeq: number, amountCents: number | null) => {
    clearTimeout(timer.current);
    if (amountCents === null || amountCents <= 0) return;
    timer.current = setTimeout(() =>
      void controller.correct(file.id, correctRow(statement, first.accountIndex!, rowSeq, { amountCents })), 350);
  };

  return (
    <div className="mt-2">
      <p role="status">
        {failed.length === 0
          ? <><Icon name="tick" className="mr-1.5 text-ok" /><strong className="text-ok">Fixed.</strong> All {account?.rows.length} rows add up now.</>
          : <span className="text-warn">{(failed.find((c) => c.rowSeq !== null) ?? failed[0]!).message}</span>}
      </p>
      {rows.length > 0 && (
        <Table label="Rows around the one that does not add up" className="mt-2 text-small">
          <THead><Th>Row</Th><Th>Date</Th><Th>Description</Th><Th num>Out</Th><Th num>In</Th><Th num>Balance</Th></THead>
          <TBody>
            {rows.map((row) => {
              const wrong = row.seq === first.rowSeq;
              const cell = (way: "in" | "out") => row.direction !== way ? null
                : wrong ? (
                  <AmountField label={`Amount ${way === "out" ? "out" : "in"} in row ${row.seq}`} hideLabel value={row.amountCents}
                    onChange={(cents) => change(row.seq, cents)} className="ml-auto w-28" />
                ) : amount(row.amountCents);
              return (
                <Tr key={row.seq} bad={wrong && failed.length > 0}>
                  <Td>{row.seq}</Td><Td>{dayLabel(row.date)}</Td>
                  <Td><pre className="max-w-56 overflow-x-auto font-mono text-caption whitespace-pre">{row.rawText}</pre></Td>
                  <Td num>{cell("out")}</Td><Td num>{cell("in")}</Td><Td num>{amount(row.balanceCents)}</Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
    </div>
  );
}
