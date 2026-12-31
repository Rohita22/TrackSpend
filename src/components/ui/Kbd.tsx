/** A small grey key hint next to the thing it does. Never the only label. */
export function Kbd({ children, className }: { children: string; className?: string }) {
  return <kbd className={`font-sans text-caption font-normal opacity-80 ${className ?? ""}`}>{children}</kbd>;
}
