import type { Category } from "@/shared/types";

/** Slots 1 to 18 are seeded by the database; 19 to 26 are the choices for a new category. */
const SLOTS = 26;
export const NEW_CATEGORY_SLOTS = ["cat-19", "cat-20", "cat-21", "cat-22", "cat-23", "cat-24", "cat-25", "cat-26"] as const;

/** The two page surfaces and the strength of the pale square, as in globals.css. */
export const SURFACE = { light: "#ffffff", dark: "#1b2021" } as const;
export const TINT = { light: 0.13, dark: 0.17 } as const;

type Rgb = [number, number, number];
const HEX = /^#[0-9a-f]{6}$/i;
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: Rgb, b: Rgb, share: number) => a.map((c, i) => c * share + b[i]! * (1 - share)) as Rgb;
function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const x = luminance(toRgb(a)), y = luminance(toRgb(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** The pale square behind an icon of this colour. */
export const tintOf = (hex: string, theme: "light" | "dark") => toHex(mix(toRgb(hex), toRgb(SURFACE[theme]), TINT[theme]));

/** Moves the user's own colour towards black or white only as far as needed for 4.5:1 on its own pale square. */
export function readable(hex: string, theme: "light" | "dark"): string {
  const from = toRgb(hex), to: Rgb = theme === "light" ? [0, 0, 0] : [255, 255, 255];
  for (let share = 1; share > 0; share -= 0.02) {
    const c = toHex(mix(from, to, share));
    if (contrast(c, tintOf(c, theme)) >= 4.5) return c;
  }
  return toHex(to);
}

/** `Category.color` ("cat-3" or "#rrggbb") as a CSS colour that works in both themes. null = not reviewed yet. */
export function categoryColor(color: string | null | undefined): string {
  if (!color) return "var(--unreviewed)";
  const slot = /^cat-(\d{1,2})$/.exec(color);
  if (slot && Number(slot[1]) >= 1 && Number(slot[1]) <= SLOTS) return `var(--${color})`;
  return HEX.test(color) ? `light-dark(${readable(color, "light")}, ${readable(color, "dark")})` : "var(--unreviewed)";
}

/** The colour already picked for a new category: the first one no category uses, else the least used. */
export function nextCategoryColor(categories: Pick<Category, "color">[]): string {
  const uses = (slot: string) => categories.filter((c) => c.color === slot).length;
  return [...NEW_CATEGORY_SLOTS].sort((a, b) => uses(a) - uses(b))[0]!;
}

/** Two letters for a category without a drawing: "Date night" -> "DN", "Pets" -> "PE". */
export function categoryInitials(name: string): string {
  const words = name.trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (!words.length) return "?";
  const [first, second] = words as [string, string?];
  return (second ? [...first][0]! + [...second][0]! : [...first].slice(0, 2).join("")).toUpperCase();
}

const FIXED_KEYS: Record<number, string> = {
  1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6", 7: "7", 8: "8", 9: "9", 10: "0", 11: "C", 12: "I", 13: "F", 14: "X",
  15: "1", 16: "2", 17: "3", 18: "4",
};
/** A B K M N P S T U W are commands on the review card. */
const FREE_KEYS = "DEGHJLOQRVYZ";

/** The review key of each category (id -> key). Pass one kind at a time. A new category never changes an existing key. */
export function categoryKeys(categories: Pick<Category, "id" | "name">[]): Map<number, string> {
  const keys = new Map<number, string>();
  for (const c of categories) if (FIXED_KEYS[c.id]) keys.set(c.id, FIXED_KEYS[c.id]!);
  const used = new Set(["C", "I", "F", "X", ...keys.values()]);
  for (const c of categories.filter((x) => !FIXED_KEYS[x.id]).sort((a, b) => a.id - b.id)) {
    const key = [...c.name.toUpperCase(), ...FREE_KEYS].find((k) => FREE_KEYS.includes(k) && !used.has(k));
    if (key) { keys.set(c.id, key); used.add(key); }
  }
  return keys;
}
