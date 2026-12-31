import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { listBackups } from "@/db/backup";
import { folders, useTempDirs } from "@/db/testing";
import type { ParsedBankRow, ParsedStatement, ParsedTigerStatement } from "@/shared/types";
import * as uploadRoute from "@/app/api/imports/route";
import * as toReviewRoute from "@/app/api/imports/to-review/route";
import * as saveRoute from "@/app/api/imports/[id]/save/route";
import * as undoRoute from "@/app/api/imports/[id]/undo/route";
import { editStatement, impact, importList, periodInWords, preview, save, summary, undo, upload } from "./imports";
import { investments } from "./investments";
import { decideTransfer, suggestions } from "./transfers";
import { fileCard, reviewQueue, skipCard, undoReview } from "./review";
import { correctedStatement } from "./statementSchema";
import { cat, row } from "./testing";
import { editTransaction } from "./transactions";

// The "PDF" is the made-up statement itself, so no parser is needed.
vi.mock("@/parsers", async (original) => {
  const real = await original<typeof import("@/parsers")>();
  return {
    ...real,
    parseStatement: async (bytes: Uint8Array) => {
      const text = new TextDecoder().decode(bytes);
      if (!text.startsWith("{")) throw new real.StatementError("not_pdf", "This file is not a PDF.");
      return JSON.parse(text) as ParsedStatement;
    },
  };
});

useTempDirs();

const NUMBER = "900800700600";

interface R { day: string; text: string; cents: number; in?: boolean; feeForSeq?: number; type?: string }

function bank(type: "ocbc" | "dbs", rows: R[], number = NUMBER, month = "2026-01"): ParsedStatement {
  let balance = 1_000_000;
  const list: ParsedBankRow[] = rows.map((r, i) => {
    balance += r.in ? r.cents : -r.cents;
    const bankType = r.type ?? "DEBIT PURCHASE";
    return {
      seq: i + 1, page: 1, date: `${month}-${r.day}`, valueDate: null, purchaseDate: null, bankType, knownType: true,
      rawText: `${bankType}\n${r.text}`, direction: r.in ? "in" : "out", amountCents: r.cents, balanceCents: balance,
      originalCurrency: null, originalAmount: null, feeForSeq: r.feeForSeq ?? null,
    };
  });
  return {
    type, warnings: [{ page: 1, message: "A made-up warning", text: `Account ${NUMBER}` }],
    accounts: [{
      bank: type.toUpperCase() as "OCBC", accountNumber: number, accountName: "Made-up account", currency: "SGD",
      periodStart: `${month}-01`, periodEnd: `${month}-28`, openingCents: 1_000_000, closingCents: balance,
      printedWithdrawalsCents: null, printedDepositsCents: null, rows: list,
    }],
  };
}

const tiger: ParsedTigerStatement = {
  type: "tiger", accountNumber: "55556666", periodStart: "2026-01-01", periodEnd: "2026-01-31", warnings: [],
  unknownSections: [], holdings: [], trades: [], fx: [], rebates: [], dividends: [],
  cash: [{ currency: "SGD", startingCents: 0, endingCents: 100_000, lines: [{ label: "Deposits", cents: 100_000 }] }],
  cashMoves: [{ seq: 1, date: "2026-01-06", kind: "deposit", currency: "SGD", amountCents: 100_000 }],
};

const file = (statement: object | string, name = "s.pdf") =>
  new File([typeof statement === "string" ? statement : JSON.stringify(statement)], name);

async function draft(statement: ParsedStatement, name?: string): Promise<number> {
  const [result] = await upload([file(statement, name)]);
  if (!result?.ok) throw new Error(result?.message);
  return result.importId;
}
const bring = async (statement: ParsedStatement) => save(getDb(), await draft(statement), {});

const noodle = { day: "05", text: "xx-0000 NOODLE HOUSE", cents: 500 };
const toBroker = { day: "05", type: "FUND TRANSFER", text: "to TIGER BROKERS", cents: 100_000 };

describe("upload and preview", () => {
  it("gives each file its own result and returns the same draft for the same file", async () => {
    const statement = bank("ocbc", [noodle]);
    const results = await upload([file("nonsense", "a.pdf"), file(statement, "b.pdf"), file(statement, "c.pdf")]);
    expect(results.map((r) => (r.ok ? r.importId : r.code))).toEqual(["not_pdf", 1, 1]);
    save(getDb(), 1, {});
    expect((await upload([file(statement)]))[0]).toMatchObject({ ok: false, code: "duplicate_file" });
    await expect(upload([])).rejects.toThrow(/at least one/);
    await expect(upload(Array.from({ length: 21 }, () => file("x")))).rejects.toThrow(/at most 20/);
  });

  it("never stores or sends the account number, and knows a draft's account once it exists", async () => {
    const first = await draft(bank("ocbc", [noodle]));
    const view = preview(getDb(), first);
    expect(JSON.stringify(view)).not.toContain(NUMBER);
    expect(view.statement).toMatchObject({ accounts: [{ accountNumber: "0600", bank: "OCBC", accountName: "Made-up account" }] });
    expect(JSON.stringify(view.statement)).not.toContain("numberHash");
    expect(view.import.accountIds).toEqual([]);
    save(getDb(), first, {});

    const second = await draft(bank("ocbc", [noodle, { ...noodle, day: "09" }]));
    expect(preview(getDb(), second).import.accountIds).toHaveLength(1);
    expect(preview(getDb(), second).duplicates).toMatchObject([{ accountIndex: 0, rowSeq: 1 }]);
    expect(importList(getDb()).find((r) => r.id === second)!.accountIds).toHaveLength(1);
    save(getDb(), second, {});
    expect(preview(getDb(), second).duplicates).toHaveLength(1);
    expect(getDb().prepare("SELECT COUNT(*) FROM transactions").pluck().get()).toBe(2);
    getDb().pragma("wal_checkpoint(TRUNCATE)");
    expect(readFileSync(path.join(folders.data, "tracker.db")).includes(NUMBER)).toBe(false);
  });

  it("blocks a failed check until it is corrected or overridden with a reason", async () => {
    const wrong = bank("ocbc", [noodle, { ...noodle, day: "06" }]);
    if (wrong.type !== "tiger") wrong.accounts[0]!.rows[1]!.amountCents += 1;
    const id = await draft(wrong);
    expect(preview(getDb(), id).checksOk).toBe(false);
    for (const input of [{}, { override: true }, { override: true, reason: "  " }]) {
      expect(() => save(getDb(), id, input)).toThrow(/balance check/);
    }
    expect(listBackups()).toHaveLength(0);

    const sent = structuredClone(preview(getDb(), id).statement);
    if (sent.type !== "tiger") sent.accounts[0]!.rows[1]!.amountCents = 500;
    const fixed = editStatement(getDb(), id, correctedStatement.parse(sent));
    expect(fixed.checksOk).toBe(true);
    expect(save(getDb(), id, {}).import).toMatchObject({ overridden: false, status: "saved" });
    expect(() => editStatement(getDb(), id, correctedStatement.parse(sent))).toThrow(/already saved/);
  });
});

describe("cards left after saving", () => {
  const everything = () => {
    const db = getDb();
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").pluck().all() as string[];
    return Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
  };

  it("counts what will really be shown, and leaves no trace", async () => {
    const db = getDb();
    await bring(bank("dbs", [{ day: "10", type: "FAST PAYMENT", text: "via PayNow-Mobile\nfrom ME", cents: 5000, in: true }], "111222333"));
    const backups = listBackups().length;
    const person = { day: "11", type: "FAST PAYMENT", text: "via PayNow-Mobile\nto JO ONG", cents: 700 };
    const id = await draft(bank("ocbc", [
      noodle, { ...noodle, day: "06" }, { ...noodle, day: "07" }, // one card, the others follow
      person, { ...person, day: "12" }, // a person: one each
      { day: "08", type: "CASH WITHDRAWAL", text: "ATM", cents: 2000 }, // filed
      { day: "10", type: "FAST PAYMENT", text: "via PayNow-Mobile\nto ME", cents: 5000 }, // own transfer
    ]));
    const before = everything();
    expect(preview(db, id).toReview).toBe(3);
    expect(everything()).toEqual(before);
    expect(listBackups()).toHaveLength(backups);

    expect(save(db, id, {}).unreviewed).toBe(5);
    expect(preview(db, id).toReview).toBeNull();
    let cards = 0;
    for (let next = reviewQueue(db).cards[0]; next; next = reviewQueue(db).cards[0], cards++) {
      fileCard(db, next.tx.id, { categoryId: cat(db, "Gifts"), treatment: "normal" });
    }
    expect(cards).toBe(3);
  });

  it("agrees with review when a Tiger and a bank statement are uploaded together", async () => {
    const db = getDb();
    const list = [tiger, bank("ocbc", [toBroker, noodle, { ...noodle, day: "06" }])];
    const drafts = [await draft(list[0]!), await draft(list[1]!)];
    const promised = drafts.reduce((n, id) => n + preview(db, id).toReview!, 0);
    for (const id of drafts) save(db, id, {});
    // Two rows wait, but one answer is enough for both.
    expect(reviewQueue(db).cards).toHaveLength(2);
    expect(reviewQueue(db)).toMatchObject({ left: promised, total: promised });
    expect(promised).toBe(1);
  });
});

describe("saving", () => {
  it("files what it can, links conversion fees, and never doubles", async () => {
    const id = await draft(bank("ocbc", [
      noodle,
      { day: "07", text: "FOREIGN SHOP", cents: 3000 },
      { day: "07", type: "CCY CONVERSION FEE", text: "FOR: 30.00 SGD", cents: 90, feeForSeq: 2 },
      { day: "08", type: "CASH WITHDRAWAL", text: "ATM", cents: 5000 },
    ]));
    const done = save(getDb(), id, {});
    expect(done).toMatchObject({ unreviewed: 2, filedByUser: 0 });
    expect(done.autoFiled.map((t) => t.amountCents)).toEqual([90, 5000]);
    const fee = done.autoFiled[0]!;
    expect(row(getDb(), fee.feeForTxId!).amountCents).toBe(3000);
    expect(listBackups().map((b) => b.reason)).toEqual(["before_import"]);
    expect(() => save(getDb(), id, {})).toThrow(/already saved/);
    expect(getDb().prepare("SELECT COUNT(*) FROM transactions").pluck().get()).toBe(4);
  });

  it("puts several uploads into one review session", async () => {
    await bring(bank("ocbc", [noodle]));
    await bring(bank("dbs", [{ day: "06", text: "BOOK NOOK", cents: 700 }], "111222333"));
    expect(reviewQueue(getDb())).toMatchObject({ done: 0, left: 2, total: 2 });
  });

  it.each(["bank first", "broker first"])("matches Tiger deposits, %s", async (order) => {
    const list = [bank("ocbc", [toBroker]), tiger];
    for (const s of order === "bank first" ? list : list.reverse()) await bring(s);
    expect(investments(getDb()).deposits.map((d) => d.match.status)).toEqual(["matched"]);
    expect(JSON.stringify(importList(getDb()))).not.toContain("55556666");
  });
});

describe("summary", () => {
  it("lists skipped rows apart until they are refiled", async () => {
    const db = getDb();
    const done = await bring(bank("ocbc", [noodle, { ...noodle, day: "06" }]));
    const [first] = reviewQueue(db).cards.map((c) => c.tx.id) as [number];
    skipCard(db, first);
    expect(summary(db, done.import.id)).toMatchObject({ skipped: [{ id: first }], filedByUser: 0, unreviewed: 1 });
    editTransaction(db, first, { categoryId: cat(db, "Gifts"), treatment: "normal" });
    expect(summary(db, done.import.id)).toMatchObject({ skipped: [], filedByUser: 1, unreviewed: 0 });
  });
});

const sentTo = (name: string, day = "10", cents = 5000): R =>
  ({ day, type: "FAST PAYMENT", text: `via PayNow-Mobile\nto ${name}`, cents });
const gotFrom = (name: string, day = "10", cents = 5000): R =>
  ({ day, type: "FAST PAYMENT", text: `via PayNow-Mobile\nfrom ${name}`, cents, in: true });
const mine = (rows: R[], month?: string) => bank("ocbc", rows, NUMBER, month);
const theirs = (rows: R[], month?: string) => bank("dbs", rows, "111222333", month);
const treatments = () =>
  getDb().prepare("SELECT treatment, status FROM transactions ORDER BY account_id, date, id").all();

describe("own transfers", () => {
  it.each(["OCBC first", "DBS first"])("marks a certain pair on saving, %s, with no review card", async (order) => {
    const list = [mine([sentTo("ME", "03")]), theirs([gotFrom("ME", "04")])];
    const [first, second] = order === "OCBC first" ? list : list.reverse();
    expect((await bring(first!)).ownTransfers).toEqual([]);
    const done = await bring(second!);
    expect(done).toMatchObject({ autoFiled: [], unreviewed: 0, transferSuggestions: [] });
    expect(done.ownTransfers).toMatchObject([{ daysApart: 1, outTx: { filedBy: "auto", treatment: "own_transfer" } }]);
    expect(done.ownTransfers[0]!.inTx.reason).toBe("Same amount left OCBC on 3 Jan 2026 and reached DBS on 4 Jan 2026");
    expect(reviewQueue(getDb()).cards).toEqual([]);
    expect(getDb().prepare("SELECT COUNT(*) FROM transactions WHERE auto_filed_at_import = 1").pluck().get()).toBe(2);
    expect(getDb().prepare("SELECT COUNT(*) FROM filings").pluck().get()).toBe(0);
  });

  it("finds a partner in a statement saved a month later", async () => {
    await bring(mine([sentTo("ME", "28")]));
    const done = await bring(theirs([gotFrom("ME", "31")], "2026-01"));
    expect(done.ownTransfers).toHaveLength(1);
  });

  it("leaves two rows with one candidate in review, pre-selected, in either order", async () => {
    await bring(theirs([gotFrom("ME", "11")]));
    const done = await bring(mine([sentTo("ME"), sentTo("JO ONG")]));
    expect(done).toMatchObject({ ownTransfers: [], unreviewed: 2 });
    expect(done.transferSuggestions).toHaveLength(2);
    expect(reviewQueue(getDb()).cards.map((c) => c.suggestedTreatment)).toEqual(["own_transfer", "own_transfer", "own_transfer"]);
  });

  it("takes a mark back when a later statement shows a second possible partner", async () => {
    await bring(mine([sentTo("ME", "28")]));
    await bring(theirs([gotFrom("ME", "28")]));
    await bring(theirs([gotFrom("ME", "30")], "2026-01"));
    expect(treatments()).toEqual(Array(3).fill({ treatment: "normal", status: "unreviewed" }));
  });

  it("never pairs a friend's payment with a card purchase, a business PayNow or a user-filed row", async () => {
    const db = getDb();
    await bring(mine([
      { day: "10", text: "xx-0000 NOODLE HOUSE", cents: 5000 },
      { day: "10", type: "FAST PAYMENT", text: "via PayNow-UEN\nto SOME SHOP PTE LTD", cents: 700 },
      sentTo("JO ONG", "10", 900),
    ]));
    const filed = reviewQueue(db).cards.find((c) => c.tx.amountCents === 900)!.tx.id;
    fileCard(db, filed, { categoryId: cat(db, "Gifts"), treatment: "normal" });
    const done = await bring(theirs([gotFrom("FRIEND", "10"), gotFrom("FRIEND TWO", "10", 700), gotFrom("ME", "10", 900)]));
    expect(done).toMatchObject({ ownTransfers: [], transferSuggestions: [] });
    expect(row(db, filed).treatment).toBe("normal");
  });

  it("sends both rows back on 'Not a transfer' and never marks them again", async () => {
    const db = getDb();
    await bring(mine([sentTo("ME")]));
    const [pair] = (await bring(theirs([gotFrom("ME")]))).ownTransfers;
    decideTransfer(db, pair!.outTx.id, pair!.inTx.id, "dismiss");
    for (const id of [pair!.outTx.id, pair!.inTx.id]) {
      expect(row(db, id)).toMatchObject({ status: "unreviewed", treatment: "normal", filedBy: null, reason: null });
    }
    await bring(theirs([{ ...noodle, day: "20" }], "2026-01"));
    expect(row(db, pair!.outTx.id).treatment).toBe("normal");
    expect(suggestions(db)).toEqual([]);
  });

  it("leaves a skipped row alone, and undo does not reach back past the upload", async () => {
    const db = getDb();
    await bring(mine([{ day: "02", text: "xx-0000 NOODLE HOUSE", cents: 100 }, sentTo("ME")]));
    fileCard(db, reviewQueue(db).cards[0]!.tx.id, { categoryId: cat(db, "Gifts"), treatment: "normal" });
    skipCard(db, reviewQueue(db).cards[0]!.tx.id);
    // A skipped row is the user's, so it is not paired.
    const done = await bring(theirs([gotFrom("ME")]));
    expect(done.ownTransfers).toEqual([]);
    expect(() => undoReview(db)).toThrow(/nothing/);
  });
});

describe("cards for several uploads together", () => {
  const together = async (ids: (number | string)[]) => {
    const response = await toReviewRoute.GET(new Request(`http://127.0.0.1/api/imports/to-review?ids=${ids.join(",")}`,
      { headers: { host: "127.0.0.1" } }), {});
    return { status: response.status, ...(await response.json()) as { toReview?: number | null; error?: string } };
  };
  const everything = () => {
    const db = getDb();
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").pluck().all();
    return tables.map((t) => db.prepare(`SELECT * FROM ${t as string} ORDER BY rowid`).all());
  };
  const newShop = { day: "05", text: "xx-0000 BRAND NEW SHOP", cents: 700 };

  it("counts a new shop in two files once, and writes nothing", async () => {
    const ids = [await draft(bank("ocbc", [newShop])), await draft(bank("dbs", [newShop], "111222333444"))];
    expect(ids.map((id) => preview(getDb(), id).toReview)).toEqual([1, 1]);
    const before = everything();
    const backups = listBackups().length;
    expect(await together(ids)).toEqual({ status: 200, toReview: 1 });
    expect(everything()).toEqual(before);
    expect(listBackups()).toHaveLength(backups);
    for (const id of ids) save(getDb(), id, {});
    expect(reviewQueue(getDb()).left).toBe(1);
  });

  it("does not ask about a transfer between two of the drafts", async () => {
    const ids = [
      await draft(mine([sentTo("ME")])), await draft(theirs([gotFrom("ME")])),
    ];
    expect(ids.map((id) => preview(getDb(), id).toReview)).toEqual([1, 1]);
    expect(await together(ids)).toMatchObject({ toReview: 0 });
  });

  it("counts a draft that fails its checks as its preview does", async () => {
    const broken = bank("dbs", [{ ...noodle, text: "xx-0000 OTHER SHOP" }], "111222333444");
    if (broken.type !== "tiger") broken.accounts[0]!.closingCents += 1;
    const ids = [await draft(bank("ocbc", [newShop])), await draft(broken)];
    expect(preview(getDb(), ids[1]!)).toMatchObject({ checksOk: false, toReview: 1 });
    expect(await together(ids)).toMatchObject({ toReview: 2 });
  });

  it("refuses unknown ids and leaves saved uploads out", async () => {
    const saved = (await bring(bank("ocbc", [newShop]))).import.id;
    const open = await draft(bank("dbs", [{ ...noodle, text: "xx-0000 OTHER SHOP" }], "111222333444"));
    expect(await together([saved, open])).toMatchObject({ toReview: 1 });
    expect(await together([saved])).toMatchObject({ toReview: null });
    expect(await together([999])).toMatchObject({ status: 404 });
    for (const bad of ["", "a", "1,,2", "-1"]) expect((await together([bad])).status).toBe(400);
  });

  it("counts 11 drafts at once quickly", async () => {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const ids: number[] = [];
    for (let file = 0; file < 11; file++) {
      // 30 shops of this file's own and one that every file has.
      const rows = Array.from({ length: 30 }, (_, i) => ({ ...noodle, text: `xx-0000 SHOP ${letters[file]}${letters[i % 26]}${letters[Math.floor(i / 26)]}` }));
      ids.push(await draft(bank("ocbc", [...rows, newShop], NUMBER, `2025-${String(file + 1).padStart(2, "0")}`)));
    }
    const start = performance.now();
    const result = await together(ids);
    console.log(`11 drafts, ${result.toReview} cards: ${Math.round(performance.now() - start)} ms`);
    expect(result.toReview).toBe(11 * 30 + 1);
  });
});

describe("messages and Tiger counts", () => {
  it("says which period a repeated upload covers", async () => {
    expect(periodInWords("2026-11-01", "2026-11-30")).toBe("November 2026");
    expect(periodInWords("2028-02-01", "2028-02-29")).toBe("February 2028");
    expect(periodInWords("2026-11-15", "2026-12-14")).toBe("15 Nov 2026 to 14 Dec 2026");
    expect(periodInWords("2026-10-01", "2026-11-30")).toBe("1 Oct 2026 to 30 Nov 2026");
    await bring(tiger);
    expect((await upload([file(tiger)]))[0]).toMatchObject({
      message: "You already uploaded this statement (January 2026). Nothing was added.",
    });
  });

  it("reports the rows a Tiger import really added", async () => {
    expect((await bring(tiger)).brokerAdded).toEqual({ trades: 0, deposits: 1, rebates: 0, fx: 0, dividends: 0 });
    const more: ParsedTigerStatement = {
      ...tiger,
      cash: [{ currency: "SGD", startingCents: 0, endingCents: 200_000, lines: [{ label: "Deposits", cents: 200_000 }] }],
      cashMoves: [...tiger.cashMoves, { ...tiger.cashMoves[0]!, seq: 2, date: "2026-01-20" }],
    };
    expect((await bring(more)).brokerAdded).toMatchObject({ deposits: 1 });
    expect((await bring(bank("ocbc", [noodle]))).brokerAdded).toBeNull();
  });
});

describe("undo", () => {
  it("removes the import and leaves nothing stranded", async () => {
    const db = getDb();
    const out = await bring(mine([toBroker, sentTo("ME")]));
    const into = await bring(theirs([gotFrom("ME")]));
    await bring(tiger);
    const sent = into.ownTransfers[0]!.outTx.id;
    expect(impact(db, into.import.id)).toMatchObject({ transactions: 1, manualWork: [] });
    undo(db, into.import.id);
    expect(row(db, sent)).toMatchObject({ status: "unreviewed", treatment: "normal" });
    expect(reviewQueue(db)).toMatchObject({ done: 0, total: 1 });
    undo(db, out.import.id);
    expect(investments(db).deposits.map((d) => d.match.status)).toEqual(["unmatched"]);
  });
});

describe("import routes", () => {
  const headers = { host: "127.0.0.1", origin: "http://127.0.0.1" };
  const post = (body: BodyInit, json = false) => new Request("http://127.0.0.1/x", {
    method: "POST", body, headers: json ? { ...headers, "content-type": "application/json" } : headers,
  });
  const ctx = { params: Promise.resolve({ id: "1" }) };

  it("uploads, refuses a bad save with details, and needs confirmation to undo", async () => {
    const wrong = bank("ocbc", [noodle]);
    if (wrong.type !== "tiger") wrong.accounts[0]!.closingCents += 1;
    const form = new FormData();
    form.append("files", file(wrong));
    expect(await (await uploadRoute.POST(post(form), {})).json()).toMatchObject([{ ok: true, importId: 1 }]);
    const refused = await saveRoute.POST(post("{}", true), ctx);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "checks_failed" });
    const saved = await saveRoute.POST(post('{"override":true,"reason":"test"}', true), ctx);
    expect((await saved.json()).import.overridden).toBe(true);
    expect((await undoRoute.POST(post("{}", true), ctx)).status).toBe(400);
    expect((await undoRoute.POST(post('{"confirm":true}', true), ctx)).status).toBe(200);
  });
});
