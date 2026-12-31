"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, cx, useTheme } from "@/components/ui";
import { holdReviewQueue, useDashboard, useReviewQueue } from "@/lib/client/queries";
import { periodRange, pageHref } from "@/lib/client/urlState";
import { useUpload } from "@/lib/client/useUpload";
import { useUrlState } from "@/lib/client/useUrlState";
import { amount, dateLabel, plural } from "@/lib/client/format";
import { accountLabels } from "../dashboard/labels";
import { FlowDialog, type Flow } from "../upload/FlowDialog";
import { AppActionsContext, type AppActions } from "./actions";

const MAIN = [["/", "Dashboard"], ["/transactions", "Transactions"], ["/investments", "Investments"]] as const;
const MORE = [["/merchants", "Merchants"], ["/categories", "Categories"], ["/imports", "Past uploads"], ["/backup", "Backup"]] as const;

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");

/** The frame around every page: side menu, accounts, and the upload, review and summary pop-up. */
export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { state: url, setState } = useUrlState();
  const [theme, setTheme] = useTheme();
  const [menu, setMenu] = useState(false);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [dragging, setDragging] = useState(false);
  const { state: upload, controller } = useUpload();
  const saving = upload.files.some((f) => f.status === "saving" || (f.status === "saved" && flow?.step === "upload"));
  useEffect(() => holdReviewQueue(saving), [saving]);
  const waiting = useReviewQueue().data?.left ?? 0;
  const withAccounts = pathname === "/" || pathname === "/transactions";
  const chooseAccount = useCallback((account: number | "all") => setState({ account }), [setState]);

  const actions = useMemo<AppActions>(() => ({
    openUpload(files) {
      setFlow({ step: "upload" });
      void controller.loadLeftovers().catch(() => {});
      if (files?.length) void controller.add(files);
    },
    openReview: (importId) => setFlow({ step: "review", importId }),
    openSummary: (importIds) => setFlow({ step: "summary", importIds }),
  }), [controller]);

  useEffect(() => setMenu(false), [pathname]);

  // A PDF can be dropped on any page.
  const flowNow = useRef(flow);
  useEffect(() => { flowNow.current = flow; });
  useEffect(() => {
    let depth = 0;
    const busy = () => flowNow.current !== null && flowNow.current.step !== "upload";
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      if (busy()) return;
      setDragging(true);
      if (flowNow.current === null) actions.openUpload();
    };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (!busy()) actions.openUpload([...(e.dataTransfer?.files ?? [])]);
    };
    const events = { dragenter: enter, dragover: over, dragleave: leave, drop } as const;
    for (const [name, run] of Object.entries(events)) window.addEventListener(name, run as EventListener);
    return () => {
      for (const [name, run] of Object.entries(events)) window.removeEventListener(name, run as EventListener);
    };
  }, [actions]);

  const link = ([path, label]: readonly [string, string], quiet: boolean) => {
    const here = path === "/" ? pathname === "/" : pathname.startsWith(path);
    return (
      <Link key={path} href={pageHref(path, url)} aria-current={here ? "page" : undefined}
        className={cx("block rounded-md px-3 hover:bg-hover", quiet ? "py-1.25 text-small text-muted md:text-body" : "py-2 font-medium",
          here && "bg-selected font-semibold text-accent-ink hover:bg-selected")}>
        {label}
      </Link>
    );
  };

  return (
    <AppActionsContext.Provider value={actions}>
      <div className="min-h-dvh md:flex">
        <nav aria-label="Main" className="flex-none bg-rail md:sticky md:top-0 md:h-dvh md:w-47.5 md:overflow-y-auto xl:w-53">
          <div className="flex min-h-full flex-col gap-4 px-3.5 py-3.5 md:py-6">
            <div className="flex items-center justify-between gap-2 md:block">
              <p className="px-2 text-[1.125rem] font-semibold tracking-tight">Trackspend</p>
              <div className="flex gap-2 md:mt-5 md:block">
                <Button className="md:hidden" aria-expanded={menu} onClick={() => setMenu(!menu)}>Menu</Button>
                <Button variant="primary" className="md:w-full" onClick={() => actions.openUpload()}>Upload</Button>
              </div>
            </div>
            <div className={cx("md:block", menu ? "grid grid-cols-2 items-start gap-x-3" : "hidden")}>
              <div className="grid gap-0.5">{MAIN.map((l) => link(l, false))}</div>
              <div className="grid gap-0.5 md:mt-4">{MORE.map((l) => link(l, true))}</div>
            </div>
            {withAccounts && <Accounts account={url.account} period={url.period} onChoose={chooseAccount} />}
            {waiting > 0 && (
              <Button className={cx("w-full border-accent! text-accent-ink", !menu && "max-md:hidden!")} onClick={() => actions.openReview()}>
                Finish {plural(waiting, "card")}
              </Button>
            )}
            <div className={cx("mt-auto md:block", menu ? "block" : "hidden")}>
              <Button variant="quiet" className="px-2" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </Button>
            </div>
          </div>
        </nav>
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-317 px-4 pt-6.5 pb-12 md:px-7 xl:px-11">{children}</div>
        </main>
        {/* The dashboard puts its side panel here, beside the page. */}
        <div id="dock" />
      </div>
      {flow && (
        <FlowDialog key={flow.step === "review" ? `review ${flow.importId ?? ""}` : flow.step}
          flow={flow} setFlow={setFlow} upload={upload} controller={controller} dragging={dragging} />
      )}
    </AppActionsContext.Provider>
  );
}

function Accounts({ account, period, onChoose }: {
  account: number | "all";
  period: ReturnType<typeof useUrlState>["state"]["period"];
  onChoose: (account: number | "all") => void;
}) {
  const { data } = useDashboard({ account: "all", ...(period ? periodRange(period) : {}) });
  if (!data?.accounts.length) return null;
  const names = accountLabels(data.accounts);
  const rows = [...data.accounts].sort((a, b) => Number(a.currency !== "SGD") - Number(b.currency !== "SGD"));
  const row = (id: number | "all", name: string, value: string, note?: string) => (
    <button key={id} type="button" aria-pressed={account === id} onClick={() => onChoose(id)}
      className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-1.25 text-left hover:bg-hover aria-pressed:font-semibold aria-pressed:text-accent-ink max-md:block max-md:w-auto max-md:px-2">
      <span className="min-w-0">
        <span className="block">{name}</span>
        {note && <span className="block text-caption font-normal whitespace-nowrap text-muted">{note}</span>}
      </span>
      <span className="block whitespace-nowrap">{value}</span>
    </button>
  );
  return (
    <div role="group" aria-label="Accounts" className="max-md:flex max-md:flex-wrap max-md:items-start max-md:justify-between max-md:gap-x-2">
      <h2 className="px-3 pb-1 text-small font-normal text-muted max-md:sr-only">Accounts</h2>
      {row("all", data.accounts.length > 2 ? "All" : data.accounts.length === 2 ? "Both" : "All", amount(data.balance.combinedCents))}
      {rows.map((a) => {
        const balance = data.balance.perAccount.find((b) => b.accountId === a.id);
        const note = [balance?.asOf ? dateLabel(balance.asOf) : "No statement yet", a.currency !== "SGD" ? "Not in the total" : ""]
          .filter(Boolean).join(", ");
        const value = balance?.balanceCents == null ? "" : `${a.currency !== "SGD" ? `${a.currency} ` : ""}${amount(balance.balanceCents)}`;
        return row(a.id, names[a.id]!, value, note);
      })}
    </div>
  );
}
