import { describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { mergeMerchants, updateMerchant } from "@/db/repo/merchants";
import { useTempDirs } from "@/db/testing";
import { merchantRow, merchantRows } from "./merchants";
import { arrive, row, shop } from "./testing";

useTempDirs();

describe("merchant names", () => {
  it("lists the bank's readable name once, however it was capitalised", () => {
    const db = getDb();
    const [id] = arrive(db, [shop("MY KAMPUNG"), shop("My Kampung"), shop("MY KAMPUNG")]) as [number];
    expect(merchantRows(db)).toMatchObject([{ name: "My Kampung", aliases: ["My Kampung"] }]);
    expect(merchantRow(db, row(db, id).merchantId!).aliases).toEqual(["My Kampung"]);
  });

  it("still shows the bank's name after a rename", () => {
    const db = getDb();
    const [id] = arrive(db, [shop("MY KAMPUNG")]) as [number];
    const merchantId = row(db, id).merchantId!;
    updateMerchant(db, merchantId, { name: "Lunch stall" });
    expect(merchantRow(db, merchantId)).toMatchObject({ name: "Lunch stall", aliases: ["My Kampung"] });
  });

  it("lists the names from both sides of a merge, newest first", () => {
    const db = getDb();
    const [old, recent] = arrive(db, [
      { date: "2026-01-01", ...shop("BOOK NOOK") }, { date: "2026-02-01", ...shop("MY KAMPUNG") },
    ]) as [number, number];
    const [from, into] = [row(db, recent).merchantId!, row(db, old).merchantId!];
    mergeMerchants(db, from, into);
    expect(merchantRows(db)).toMatchObject([{ id: into, name: "Book Nook", aliases: ["My Kampung", "Book Nook"] }]);
  });
});
