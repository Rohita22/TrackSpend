import { describe, expect, it } from "vitest";
import { commandFor, focusOf, type Focus, type KeyContext } from "./reviewKeys";

const context = (patch: Partial<KeyContext> = {}): KeyContext =>
  ({ focus: "card", view: "card", newCategoryOpen: false, direction: "out", ...patch });
const run = (key: string, patch: Partial<KeyContext> = {}) => commandFor({ key }, context(patch))?.type ?? null;

describe("review keys", () => {
  it("has the mockup's keys", () => {
    const expected = {
      Enter: "save", ArrowLeft: "back", k: "skip", u: "undo", a: "newCategory", s: "split", p: "treatment",
      m: "treatment", w: "focus", n: "focus", t: "focus", "1": "categoryKey", x: "categoryKey", Escape: "close",
    };
    for (const [key, type] of Object.entries(expected)) expect(run(key), key).toBe(type);
    expect(run("b")).toBeNull();
    expect(run("b", { direction: "in" })).toBe("treatment");
    expect(run("s", { direction: "in" })).toBeNull();
    for (const key of ["Tab", " ", "ArrowDown", "ArrowRight", "F5", "?"]) expect(run(key), key).toBeNull();
  });

  it("never takes a key from typing", () => {
    for (const focus of ["field", "tagField"] as Focus[]) {
      for (const key of ["a", "k", "u", "1", "p", "ArrowLeft", "Backspace", " "]) expect(run(key, { focus })).toBeNull();
      expect(run("Escape", { focus })).toBe("blur");
      expect(run("Enter", { focus })).toBe("save");
    }
    expect(commandFor({ key: "Enter" }, context({ focus: "tagField", tagText: " JB " }))).toEqual({ type: "addTag", name: "JB" });
  });

  it("stays out of dropdowns, other dialogs, browser shortcuts and held keys", () => {
    for (const focus of ["dropdown", "dialog"] as Focus[]) {
      for (const key of ["Enter", "Escape", "1", "u"]) expect(run(key, { focus })).toBeNull();
    }
    expect(run("1", { focus: "combobox" })).toBeNull();
    expect(run("Enter", { focus: "combobox" })).toBe("save");
    expect(run("Enter", { focus: "button" })).toBeNull();
    expect(run("k", { focus: "button" })).toBe("skip");
    expect(run("l", { focus: "button" })).toBe("later");
    expect(run("l", { focus: "field" })).toBeNull();
    expect(run("l", { view: "summary" })).toBeNull();
    for (const modifier of ["ctrlKey", "metaKey", "altKey", "repeat", "isComposing", "defaultPrevented"]) {
      expect(commandFor({ key: "Enter", [modifier]: true }, context()), modifier).toBeNull();
    }
  });

  it("limits keys while a new category is typed, and after the last card", () => {
    const open = { newCategoryOpen: true, focus: "field" as const };
    expect(run("Enter", open)).toBe("createCategory");
    expect(run("Escape", open)).toBe("cancelNewCategory");
    expect(run("k", { newCategoryOpen: true })).toBeNull();
    expect(run("Enter", { newCategoryOpen: true, focus: "button" })).toBeNull();
    expect(run("u", { view: "summary" })).toBe("undo");
    expect(run("Enter", { view: "summary" })).toBeNull();
    expect(run("1", { view: "summary" })).toBeNull();
  });

  it("reads the focus from the element", () => {
    const element = (tagName: string, attrs: Record<string, string> = {}, inside = false, focusVisible = false) =>
      focusOf({ tagName, getAttribute: (n) => attrs[n] ?? null, closest: () => (inside ? {} : null), matches: () => focusVisible });
    expect(focusOf(null)).toBe("card");
    expect(element("INPUT")).toBe("field");
    expect(element("INPUT", { "data-field": "tags" })).toBe("tagField");
    expect(element("INPUT", { role: "combobox", "aria-expanded": "false" })).toBe("field");
    expect(element("INPUT", { role: "combobox", "aria-expanded": "true" })).toBe("dropdown");
    expect(element("BUTTON", { role: "combobox", "aria-expanded": "false" })).toBe("combobox");
    expect(element("DIV", {}, true)).toBe("dropdown");
    expect(element("BUTTON")).toBe("card");
    expect(element("BUTTON", {}, false, true)).toBe("button");
    expect(element("DIALOG")).toBe("card");
  });
});
