import type { ReactNode } from "react";

/** The top row of a page: its title on the left, the page's controls on the right. */
export function PageHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <h1 className="text-title tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>}
    </div>
  );
}
