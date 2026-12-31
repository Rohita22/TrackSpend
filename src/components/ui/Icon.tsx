/** Small signs, drawn so they look the same everywhere. Never type an arrow, tick or cross as text. */
const PATHS = {
  up: "M6 10.500V1.500M2.500 5L6 1.500 9.500 5",
  down: "M6 1.500v9M2.500 7L6 10.500 9.500 7",
  out: "M2.500 9.500l7-7M4 2.500h5.500V8",
  in: "M9.500 2.500l-7 7M8 9.500H2.500V4",
  tick: "M1.500 6.500l3 3 6-7",
  back: "M10.500 6h-9M5 2.500L1.500 6 5 9.500",
  close: "M2 2l8 8M10 2l-8 8",
  left: "M7.500 2L3.500 6l4 4",
  right: "M4.500 2l4 4-4 4",
  chevron: "M2.500 4.500L6 8l3.500-3.500",
  plus: "M6 1.500v9M1.500 6h9",
  minus: "M1.500 6h9",
  search: "M8 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM7.300 7.300l3.200 3.200",
  menu: "M1.500 3h9M1.500 6h9M1.500 9h9",
  alert: "M6 2v5M6 9.800v.01",
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps {
  name: IconName;
  /** Pixels. Default 12. */
  size?: number;
  /** Give a label only when the sign is the whole message; otherwise it is hidden from screen readers. */
  label?: string;
  className?: string;
}

export function Icon({ name, size = 12, label, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 12 12" width={size} height={size} className={className} style={{ flex: "none", display: "inline-block" }}
      fill="none" stroke="currentColor" strokeWidth={size > 15 ? 1.3 : 1.6} strokeLinecap="round" strokeLinejoin="round"
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
