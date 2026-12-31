import type { InvestmentTable } from "@/shared/types";
import { HttpError, type Params } from "./http";

export type TableParams = Params<"table">;
export type TableRowParams = Params<"table" | "id">;

export async function tableParam(ctx: TableParams): Promise<InvestmentTable> {
  const { table } = await ctx.params;
  if (!["trades", "deposits", "rebates", "fx", "dividends"].includes(table)) throw new HttpError(404, "Not found.");
  return table as InvestmentTable;
}
