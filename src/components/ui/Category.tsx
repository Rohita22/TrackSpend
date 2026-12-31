import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Category, Treatment } from "@/shared/types";
import { categoryColor, categoryInitials } from "./categories";
import { cx } from "./cx";
import { Icon } from "./Icon";
import { Kbd } from "./Kbd";

/** 24 by 24 line drawings for the categories the database seeds, by id. */
export const CATEGORY_DRAWINGS: Record<number, ReactNode> = {
  1: <path d="M3 11h18a9 9 0 0 1-18 0zM8.500 7.500c0-2 1.500-2 1.500-4M14 7.500c0-2 1.500-2 1.500-4" />,
  2: <path d="M3 10h18l-2 10H5zM8 10l3-6M16 10l-3-6" />,
  3: <><rect x="4" y="3.500" width="16" height="14" rx="3" /><path d="M4 11h16M8 17.500V21M16 17.500V21" /></>,
  4: <path d="M5.500 8h13l1.200 12.500H4.300zM9 8V6.500a3 3 0 0 1 6 0V8" />,
  5: <path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z" />,
  6: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10 9l5 3-5 3z" /></>,
  7: <><rect x="7" y="2.500" width="10" height="19" rx="2.500" /><path d="M11 17.800h2" /></>,
  8: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.500" /><path d="M3.300 10.500h6.500M14.200 10.500h6.500M12 14.500V21" /></>,
  9: <path d="M4.500 11h15v9.500h-15zM3 7.200h18V11H3zM12 7.200v13.300M12 7.200c-4 0-5.500-4-3.300-4.700S12 7.200 12 7.200s1.100-5.400 3.300-4.700S16 7.200 12 7.200" />,
  10: <><circle cx="9" cy="8" r="3.200" /><path d="M3 20c0-4 2.800-6 6-6s6 2 6 6M16 5a3.200 3.200 0 0 1 0 6M18 14.500c2 .9 3 2.800 3 5.500" /></>,
  11: <><rect x="2.500" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.800" /></>,
  12: <path d="M12 21v-8M12 13c0-4-3-6.500-7.500-6.500C4.500 11 7.500 13 12 13zM12 15.500c0-3.500 3-5.500 7.500-5.500 0 3.500-3 5.500-7.500 5.500z" />,
  13: <><path d="M6 18L18 6" /><circle cx="7.500" cy="7.500" r="2.500" /><circle cx="16.500" cy="16.500" r="2.500" /></>,
  14: <><path d="M12 3l4.500 7.500h-9z" /><circle cx="7" cy="17" r="3.300" /><rect x="13.700" y="13.700" width="6.600" height="6.600" rx="1" /></>,
  15: <><rect x="3" y="7.500" width="18" height="12.500" rx="2" /><path d="M9 7.500V4h6v3.500M3 13h18" /></>,
  16: <path d="M3 11.500l9-8 9 8M5.500 9.500V20.500h13v-11" />,
  17: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  18: <><path d="M12 3l4.500 7.500h-9z" /><circle cx="7" cy="17" r="3.300" /><rect x="13.700" y="13.700" width="6.600" height="6.600" rx="1" /></>,
};
const QUESTION = <path d="M8.500 9a3.500 3.500 0 1 1 5.200 3c-1.200.7-1.700 1.400-1.700 2.700M12 19h.01" />;
const SWAP = <path d="M4 8.500h15M15.500 5l3.500 3.500L15.500 12M20 16H5M8.500 12.500L5 16l3.500 3.500" />;

export type CategoryLook = Pick<Category, "id" | "name" | "color">;
/** Names for rows that have a treatment instead of a category. */
export const TREATMENT_NAMES: Record<Treatment, string> = {
  normal: "Normal", investment: "Investment", pass_through: "Pass-through", own_transfer: "Own transfer", payback: "Payback",
};

const SQUARE = { 24: "size-6 rounded-[6px] [&_svg]:size-3.75", 28: "size-7 rounded-sm [&_svg]:size-4.5", 46: "size-11.5 rounded-[9px] [&_svg]:size-7" };

export interface CategoryIconProps {
  /** null = not reviewed yet. */
  category: CategoryLook | null;
  /** For a row that has no category because of its treatment. */
  treatment?: Treatment;
  size?: keyof typeof SQUARE;
  className?: string;
}

/** The colour of a category always comes with its drawing or two letters, because colour alone is not enough to tell them apart. */
export function CategoryIcon({ category, treatment, size = 28, className }: CategoryIconProps) {
  const moved = !category && treatment !== undefined && treatment !== "normal";
  const color = category ? categoryColor(category.color) : "var(--unreviewed)";
  const drawing = category ? CATEGORY_DRAWINGS[category.id] : moved ? SWAP : QUESTION;
  return (
    <span aria-hidden data-icon className={cx("inline-grid flex-none place-items-center", SQUARE[size], className)}
      style={{ color, background: `color-mix(in srgb, ${color} var(--tint), var(--surface))` }}>
      {drawing ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{drawing}</svg>
        : <b className={cx("leading-none", size === 46 ? "text-[1.125rem]" : size === 28 ? "text-[0.75rem]" : "text-[0.65625rem]")}>{categoryInitials(category!.name)}</b>}
    </span>
  );
}

export interface CategoryChipProps { category: CategoryLook | null; treatment?: Treatment; className?: string }
/** Icon and name together, for table cells, details and dropdown buttons. */
export function CategoryChip({ category, treatment, className }: CategoryChipProps) {
  const name = category?.name ?? (treatment && treatment !== "normal" ? TREATMENT_NAMES[treatment] : "Not reviewed yet");
  return <span className={cx("inline-flex min-w-0 items-center gap-2.5", className)}><CategoryIcon category={category} treatment={treatment} size={24} /><span className="truncate">{name}</span></span>;
}

export interface CategoryButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /** "new" is the last tile, which starts a new category. */
  category: CategoryLook | "new";
  kbd?: string;
  selected?: boolean;
}
/** One choice on the review card. Enter does not press it but goes on to "save", see useHotkeys. */
export function CategoryButton({ category, kbd, selected = false, className, ...rest }: CategoryButtonProps) {
  const add = category === "new";
  return (
    <button type="button" data-enter-passes="" aria-pressed={add ? undefined : selected} {...rest}
      className={cx("grid min-h-10.75 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.25 rounded-md px-2 py-1.25 text-left leading-tight hover:bg-hover",
        "aria-pressed:bg-selected aria-pressed:font-semibold aria-pressed:inset-ring-[1.5px] aria-pressed:inset-ring-accent", add && "text-muted", className)}>
      {add ? <span aria-hidden className="grid size-7 place-items-center"><Icon name="plus" /></span> : <CategoryIcon category={category} />}
      <span className="wrap-anywhere">{add ? "New category" : category.name}</span>
      {kbd && <Kbd>{kbd}</Kbd>}
    </button>
  );
}

export interface ColorSwatchesProps { value: string; onChange: (color: string) => void; colors: readonly string[]; label?: string }
/** Colour choices for a new or edited category. */
export function ColorSwatches({ value, onChange, colors, label = "Colour" }: ColorSwatchesProps) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2.5">
      {colors.map((c, i) => (
        <button key={c} type="button" aria-pressed={c === value} aria-label={`Colour ${i + 1}`} onClick={() => onChange(c)} style={{ background: categoryColor(c) }}
          className="grid size-7.5 place-items-center rounded-md text-surface ring-offset-2 ring-offset-surface aria-pressed:ring-2 aria-pressed:ring-accent">
          {c === value && <Icon name="tick" />}
        </button>
      ))}
    </div>
  );
}
