import { amount, money, plural } from "@/lib/client/format";
import type { ParsedStatement } from "@/shared/types";

/** "13,960.10 − 1,369.61 + 3,664.29 = 16,254.78" for each account. */
export function StatementSum({ statement }: { statement: ParsedStatement }) {
  if (statement.type === "tiger") {
    return (
      <p>
        {[plural(statement.trades.length, "trade"), plural(statement.cashMoves.length, "deposit"),
          plural(statement.fx.length, "conversion"), plural(statement.rebates.length, "rebate"),
          plural(statement.dividends.length, "dividend")].join(", ")}
        {statement.cash.map((c) => (
          <span key={c.currency} className="block">{c.currency} cash {money(c.startingCents, c.currency)} to {money(c.endingCents, c.currency)}</span>
        ))}
      </p>
    );
  }
  return (
    <>
      {statement.accounts.map((a, i) => {
        const total = (way: "in" | "out") => a.rows.reduce((n, r) => n + (r.direction === way ? r.amountCents : 0), 0);
        return (
          <p key={i} className="text-ink">
            {statement.accounts.length > 1 && `${a.currency} ${a.accountNumber.slice(-4)}: `}
            {amount(a.openingCents)} − {amount(total("out"))} + {amount(total("in"))} = {amount(a.closingCents)}
          </p>
        );
      })}
    </>
  );
}
