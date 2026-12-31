/** Which key does what on the review card. The keys are those of the approved mockup. */

/**
 * Where the keyboard focus is:
 * - card: nothing that takes keys (also a button that was clicked with the mouse)
 * - field / tagField: text is being typed
 * - combobox: a closed dropdown; it opens with its own keys
 * - button: a button or link reached with the keyboard; Enter is its own
 * - dropdown: an open dropdown, month picker or suggestion list
 * - dialog: another dialog lies over the card
 */
export type Focus = "card" | "field" | "tagField" | "combobox" | "button" | "dropdown" | "dialog";

export interface KeyPress {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

export interface KeyContext {
  focus: Focus;
  /** "summary" follows the last card; only undo works there. */
  view: "card" | "summary";
  newCategoryOpen: boolean;
  direction: "in" | "out";
  /** Text in the tag field. */
  tagText?: string;
}

export type Command =
  | { type: "save" } | { type: "skip" } | { type: "later" } | { type: "undo" } | { type: "back" }
  | { type: "newCategory" } | { type: "createCategory" } | { type: "cancelNewCategory" }
  | { type: "focus"; field: "who" | "note" | "tags" }
  | { type: "split" }
  | { type: "treatment"; treatment: "pass_through" | "own_transfer" | "payback" }
  | { type: "categoryKey"; key: string }
  | { type: "addTag"; name: string }
  /** Leave the field. */
  | { type: "blur" }
  /** Close the pop-up; progress is kept. */
  | { type: "close" };

/** Null means the key is not ours: leave it to the browser. Otherwise call `preventDefault`. */
export function commandFor(press: KeyPress, context: KeyContext): Command | null {
  const { key } = press;
  const { focus } = context;
  if (press.ctrlKey || press.metaKey || press.altKey || press.isComposing || press.defaultPrevented) return null;
  if (focus === "dropdown" || focus === "dialog") return null;
  const typing = focus === "field" || focus === "tagField";

  if (context.newCategoryOpen) {
    if (key === "Escape") return { type: "cancelNewCategory" };
    return key === "Enter" && focus !== "button" && !press.repeat ? { type: "createCategory" } : null;
  }
  if (typing) {
    if (key === "Escape") return { type: "blur" };
    if (key !== "Enter" || press.repeat) return null;
    const tag = focus === "tagField" ? context.tagText?.trim() : "";
    return tag ? { type: "addTag", name: tag } : { type: "save" };
  }
  if (key === "Escape") return { type: "close" };
  if (focus === "combobox") return key === "Enter" && !press.repeat ? { type: "save" } : null;
  if (press.repeat) return null;

  const upper = key.toUpperCase();
  if (upper === "U") return { type: "undo" };
  if (context.view === "summary") return null;
  if (key === "Enter") return focus === "button" ? null : { type: "save" };
  if (key === "ArrowLeft") return { type: "back" };
  if (upper === "K") return { type: "skip" };
  if (upper === "L") return { type: "later" };
  if (upper === "A") return { type: "newCategory" };
  if (upper === "W") return { type: "focus", field: "who" };
  if (upper === "N") return { type: "focus", field: "note" };
  if (upper === "T") return { type: "focus", field: "tags" };
  if (upper === "S") return context.direction === "out" ? { type: "split" } : null;
  if (upper === "P") return { type: "treatment", treatment: "pass_through" };
  if (upper === "M") return { type: "treatment", treatment: "own_transfer" };
  if (upper === "B") return context.direction === "in" ? { type: "treatment", treatment: "payback" } : null;
  return /^[0-9A-Z]$/.test(upper) ? { type: "categoryKey", key: upper } : null;
}

/** The parts of an element that decide the focus kind. */
export interface FocusTarget {
  tagName: string;
  isContentEditable?: boolean;
  getAttribute(name: string): string | null;
  closest(selector: string): unknown;
  matches(selector: string): boolean;
}

const TEXTLESS = ["button", "submit", "checkbox", "radio", "range", "color", "file", "reset"];

/**
 * Relies on ARIA: an open dropdown has `aria-expanded="true"` on its combobox. Mark the tag input with
 * `data-field="tags"`.
 */
export function focusOf(target: FocusTarget | null): Focus {
  if (!target) return "card";
  const role = target.getAttribute("role");
  if (role === "combobox" && target.getAttribute("aria-expanded") === "true") return "dropdown";
  if (target.closest('[role="listbox"], [role="grid"], [role="menu"]')) return "dropdown";
  const tag = target.tagName;
  if (tag === "TEXTAREA" || target.isContentEditable
    || (tag === "INPUT" && !TEXTLESS.includes(target.getAttribute("type") ?? ""))) {
    return target.getAttribute("data-field") === "tags" ? "tagField" : "field";
  }
  if (role === "combobox" || tag === "SELECT") return "combobox";
  if ((tag === "BUTTON" || tag === "A" || tag === "INPUT" || tag === "SUMMARY") && target.matches(":focus-visible")
    // `data-enter-passes`: a button that leaves Enter to the card.
    && target.getAttribute("data-enter-passes") === null) {
    return "button";
  }
  return "card";
}
