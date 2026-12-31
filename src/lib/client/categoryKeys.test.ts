import { describe, expect, it } from "vitest";
import { assignKeys, cardCategories } from "./categoryKeys";
import { categories, category } from "./testing";

const keysOf = (list: typeof categories, direction: "in" | "out") => {
  const { keys } = assignKeys(list);
  return cardCategories(list, direction).map((c) => keys[c.id]).join("");
};

describe("category keys", () => {
  it("gives the seeded categories the mockup's keys, Miscellaneous last", () => {
    expect(keysOf(categories, "out")).toBe("1234567890CIFX");
    expect(keysOf(categories, "in")).toBe("1234");
  });

  it("takes a letter of the name that is not a command or in use", () => {
    const list = [...categories, category(19, "Pets"), category(20, "Travel"), category(21, "Books", { kind: "income" })];
    const { keys } = assignKeys(list);
    // P, T, S and B are commands.
    expect([keys[19], keys[20], keys[21]]).toEqual(["E", "R", "O"]);
  });

  it("never moves a key when categories are added, renamed, reordered, archived or merged away", () => {
    const first = assignKeys([...categories, category(19, "Gym"), category(20, "Gadgets")]);
    expect([first.keys[19], first.keys[20]]).toEqual(["G", "D"]);
    const later = assignKeys([
      ...categories.filter((c) => c.id !== 4).map((c) => (c.id === 1 ? { ...c, name: "Meals", sort: 99 } : c)),
      category(20, "Zoo", { sort: -1 }),
      category(21, "Garden"),
    ], first.memory);
    expect(later.keys[1]).toBe("1");
    expect(later.keys[20]).toBe("D");
    expect(later.keys[21]).not.toBe("G");
    expect(cardCategories([...categories, category(19, "Old", { archived: true })], "out").map((c) => c.id)).not.toContain(19);
  });

  it("keeps L for Later, also from a category that remembered it", () => {
    expect(assignKeys([...categories, category(19, "Lunch")]).keys[19]).not.toBe("L");
    const before = assignKeys([...categories, category(19, "Lunch")], { 19: "L" });
    expect(before.keys[19]).toBe("H");
    expect(before.memory[19]).toBe("H");
  });

  it("leaves a category without a key when none is free", () => {
    const many = Array.from({ length: 30 }, (_, i) => category(19 + i, "Zz"));
    const { keys } = assignKeys([...categories, ...many]);
    const given = many.map((c) => keys[c.id]).filter(Boolean);
    expect(new Set(given).size).toBe(given.length);
    expect(keys[48]).toBe("");
  });
});
