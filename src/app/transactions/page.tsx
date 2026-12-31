import { Suspense } from "react";
import { TransactionsScreen } from "@/components/transactions/TransactionsScreen";

export const metadata = { title: "Transactions, Trackspend" };

export default function Page() {
  return <Suspense><TransactionsScreen /></Suspense>;
}
