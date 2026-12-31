/** The dark box next to the pointer on every chart. Give it to Recharts' `content`, or place it yourself for an SVG chart. */
export function TooltipCard({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="pointer-events-none max-w-67 rounded-md bg-tip px-2.75 py-2 text-small text-tip-ink shadow-pop">
      <b>{title}</b>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span>{r.color && <i aria-hidden className="mr-1.5 inline-block size-2 rounded-[2px] ring-1 ring-tip-ink/40" style={{ background: r.color }} />}{r.label}</span><span>{r.value}</span>
        </div>
      ))}
    </div>
  );
}
