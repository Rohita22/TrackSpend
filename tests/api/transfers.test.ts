/** Own transfers are marked automatically (contract section 5). Each test has its own month and amounts. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ImportSummary, Transaction, TransferSuggestion } from "@/shared/types";
import { client } from "../helpers/api";
import { API_ENABLED, startServer, type Server } from "../helpers/server";
import {
  atm, card, dbsCard, dbsPdf, fromPerson, interest, netsQr, ocbcPdf, payNowPerson, rebate, toTiger, type Row,
} from "../helpers/statements";

const ME = "SELF PLACEHOLDER";
const sendOcbc = (date: string, cents: number) => payNowPerson(date, ME, cents);
const receiveOcbc = (date: string, cents: number) => fromPerson(date, ME, cents);
const sendDbs = (date: string, cents: number): Row => ({ date, type: "Advice Funds Transfer", details: [`IB:${ME}`], out: cents });
const receiveDbs = (date: string, cents: number): Row => ({ date, type: "Advice Funds Transfer", details: [`IB:${ME}`], in: cents });

describe.skipIf(!API_ENABLED)("own transfers", () => {
  let server: Server;
  const api = client(() => server);
  beforeAll(async () => { server = await startServer(); }, 60_000);
  afterAll(async () => server?.stop());

  const ocbcFile = (month: string, rows: Row[]) => ocbcPdf({ month, opening: 1_000_000, rows });
  const dbsFile = (month: string, rows: Row[]) => dbsPdf({ month, opening: 1_000_000, rows });
  const ocbc = (month: string, rows: Row[]) => api.importPdf(ocbcFile(month, rows));
  const dbs = (month: string, rows: Row[]) => api.importPdf(dbsFile(month, rows));
  const inMonth = async (month: string) =>
    (await api.transactions({ from: `${month}-01`, to: `${month}-28`, sort: "date", order: "asc" })).rows;
  const ofAmount = async (month: string, cents: number) => (await inMonth(month)).filter((t) => t.amountCents === cents);
  const queueIds = async () => (await api.queue()).cards.map((c) => c.tx.id);
  const suggestions = () => api.call<TransferSuggestion[]>("GET", "/api/transfers/suggestions");
  const ids = (list: TransferSuggestion[]) => list.map((s) => [s.outTx.id, s.inTx.id]);

  async function expectPaired(month: string, cents: number, summary: ImportSummary) {
    const rows = await ofAmount(month, cents);
    expect(rows.map((t) => t.direction).sort()).toEqual(["in", "out"]);
    for (const t of rows) {
      expect(t).toMatchObject({ status: "filed", filedBy: "auto", treatment: "own_transfer", countedCents: 0 });
      expect(t.reason).toMatch(/DBS/);
      expect(t.reason).toMatch(/OCBC/);
    }
    const out = rows.find((t) => t.direction === "out")!;
    const into = rows.find((t) => t.direction === "in")!;
    expect(out.accountId).not.toBe(into.accountId);
    expect(ids(summary.ownTransfers)).toEqual([[out.id, into.id]]);
    expect(summary.autoFiled.map((t) => t.id)).not.toContain(out.id);
    expect(summary.autoFiled.map((t) => t.id)).not.toContain(into.id);
    const queued = await queueIds();
    for (const t of rows) expect(queued).not.toContain(t.id);
    expect(ids(await suggestions()).flat()).not.toContain(out.id);
  }

  async function expectNotPaired(month: string) {
    const rows = await inMonth(month);
    expect(rows.filter((t) => t.treatment === "own_transfer")).toEqual([]);
    const listed = new Set(ids(await suggestions()).flat());
    expect(rows.filter((t) => listed.has(t.id))).toEqual([]);
  }

  it("pairs when OCBC is saved first, and leaves every total and balance line right", async () => {
    const first = await ocbc("2025-01", [card("2025-01-02", "PLAIN SHOP", 1000), sendOcbc("2025-01-10", 25_000)]);
    expect(first.ownTransfers).toEqual([]);
    const second = await dbs("2025-01", [dbsCard("2025-01-03", "OTHER MART", 400), receiveDbs("2025-01-11", 25_000)]);
    await expectPaired("2025-01", 25_000, second);
    const later = await api.call<ImportSummary>("GET", `/api/imports/${first.import.id}/summary`);
    expect(ids(later.ownTransfers)).toEqual(ids(second.ownTransfers));

    const [a, b] = [await api.accountId("OCBC"), await api.accountId("DBS")];
    for (const [account, spent, moved] of [
      ["all", 1400, null],
      [a, 1000, { inCents: 0, outCents: 25_000 }],
      [b, 400, { inCents: 25_000, outCents: 0 }],
    ] as const) {
      const d = await api.dashboard(account, "2025-01-01", "2025-01-31");
      const h = d.headline;
      expect([h.spentCents, h.inCents, h.investedCents], String(account)).toEqual([spent, 0, 0]);
      expect(d.movedBetweenAccounts, String(account)).toEqual(moved);
    }
  });

  it("pairs when DBS is saved first, in the other direction", async () => {
    await dbs("2025-02", [sendDbs("2025-02-05", 31_000)]);
    const second = await ocbc("2025-02", [receiveOcbc("2025-02-05", 31_000)]);
    await expectPaired("2025-02", 31_000, second);
    const d = await api.dashboard("all", "2025-02-01", "2025-02-28");
    expect([d.headline.spentCents, d.headline.inCents, d.headline.investedCents]).toEqual([0, 0, 0]);
  });

  it("pairs two statements uploaded together, at the second save", async () => {
    const results = await api.upload(
      { name: "a.pdf", bytes: ocbcFile("2025-03", [sendOcbc("2025-03-05", 42_000)]) },
      { name: "b.pdf", bytes: dbsFile("2025-03", [receiveDbs("2025-03-06", 42_000)]) },
    );
    const [a, b] = results.map((r) => {
      if (!r.ok) throw new Error(r.message);
      return r.importId;
    });
    expect((await api.save(b!)).ownTransfers).toEqual([]);
    await expectPaired("2025-03", 42_000, await api.save(a!));
  });

  it("teaches nothing: the same payment without a partner is asked about", async () => {
    const next = await ocbc("2025-04", [sendOcbc("2025-04-05", 25_000)]);
    expect([next.autoFiled, next.ownTransfers]).toEqual([[], []]);
    const [tx] = await ofAmount("2025-04", 25_000);
    expect(tx).toMatchObject({ status: "unreviewed", treatment: "normal" });
    expect(await queueIds()).toContain(tx!.id);
  });

  it("pairs rows 3 days apart but not 4, nor different amounts, nor within one account", async () => {
    await ocbc("2025-05", [
      sendOcbc("2025-05-02", 51_000), sendOcbc("2025-05-10", 52_000), sendOcbc("2025-05-18", 53_000),
      sendOcbc("2025-05-22", 54_000), receiveOcbc("2025-05-23", 54_000),
    ]);
    const second = await dbs("2025-05", [
      receiveDbs("2025-05-05", 51_000), receiveDbs("2025-05-14", 52_000), receiveDbs("2025-05-18", 53_001),
    ]);
    expect(second.ownTransfers.map((s) => [s.outTx.amountCents, s.daysApart])).toEqual([[51_000, 3]]);
    const rows = await inMonth("2025-05");
    expect(rows.filter((t) => t.treatment === "own_transfer").map((t) => t.amountCents)).toEqual([51_000, 51_000]);
  });

  it.each([
    ["two possible sources", "2025-06", 61_000,
      [sendOcbc("2025-06-05", 61_000), sendOcbc("2025-06-06", 61_000)], [receiveDbs("2025-06-07", 61_000)]],
    ["two possible destinations", "2025-07", 62_000,
      [sendOcbc("2025-07-05", 62_000)], [receiveDbs("2025-07-05", 62_000), receiveDbs("2025-07-06", 62_000)]],
  ] as const)("leaves %s in review with own transfer pre-selected", async (_, month, cents, left, right) => {
    await ocbc(month, [...left]);
    const second = await dbs(month, [...right]);
    expect(second.ownTransfers).toEqual([]);
    const rows = await ofAmount(month, cents);
    expect(rows.map((t) => [t.status, t.treatment])).toEqual(Array(3).fill(["unreviewed", "normal"]));
    const cards = (await api.queue()).cards;
    for (const t of rows) expect(cards.find((c) => c.tx.id === t.id)?.suggestedTreatment).toBe("own_transfer");
    const wanted = rows.filter((o) => o.direction === "out")
      .flatMap((o) => rows.filter((i) => i.direction === "in").map((i) => `${o.id}-${i.id}`)).sort();
    for (const list of [second.transferSuggestions, await suggestions()]) {
      expect(ids(list).map((p) => p.join("-")).filter((p) => wanted.includes(p)).sort()).toEqual(wanted);
    }
  });

  it("never pairs card, NETS, ATM, GIRO, business PayNow, interest, rebate, fee or Tiger rows", async () => {
    const payBusiness = (date: string, via: string, out: number): Row =>
      ({ date, type: "FAST PAYMENT", details: [`via ${via}`, "to MADE UP TRADING"], out });
    await ocbc("2025-08", [
      card("2025-08-02", "PLAIN SHOP", 7001),
      netsQr("2025-08-03", "MADE UP STALL", 7002),
      { date: "2025-08-04", type: "POS PURCHASE NETS", details: ["00000000", "MADE UP MART"], out: 7003 },
      atm("2025-08-05", 7004),
      { date: "2025-08-06", type: "IBG GIRO", details: ["MADE UP INSURER"], out: 7005 },
      payBusiness("2025-08-07", "PayNow-UEN", 7006),
      payBusiness("2025-08-08", "PayNow-QR Code", 7007),
      { date: "2025-08-09", type: "CCY CONVERSION FEE", details: ["FOR: 11.00 SGD"], out: 7008 },
      toTiger("2025-08-10", 7009),
      sendOcbc("2025-08-11", 7010), sendOcbc("2025-08-12", 7011), sendOcbc("2025-08-13", 7012),
    ]);
    const second = await dbs("2025-08", [
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((day, i) => receiveDbs(`2025-08-${String(day).padStart(2, "0")}`, 7001 + i)),
      { ...interest("2025-08-11", 7010), type: "Interest Earned" },
      { ...rebate("2025-08-12", 7011), type: "Cash Rebate" },
      { date: "2025-08-13", type: "GIRO", details: ["MADE UP PAYROLL"], in: 7012 },
    ]);
    expect(second.ownTransfers).toEqual([]);
    await expectNotPaired("2025-08");
  });

  it("never pairs a DBS card row with money coming into OCBC", async () => {
    await dbs("2025-09", [dbsCard("2025-09-02", "PLAIN SHOP", 8001)]);
    await ocbc("2025-09", [receiveOcbc("2025-09-02", 8001)]);
    await expectNotPaired("2025-09");
  });

  it("never pairs a row the user has already filed", async () => {
    await ocbc("2025-10", [sendOcbc("2025-10-05", 81_000)]);
    const [sent] = await ofAmount("2025-10", 81_000);
    await api.file(sent!.id, { categoryId: await api.category("Miscellaneous"), treatment: "normal" });
    const second = await dbs("2025-10", [receiveDbs("2025-10-05", 81_000)]);
    expect(second.ownTransfers).toEqual([]);
    await expectNotPaired("2025-10");
  });

  it("'Not a transfer' returns both rows to review and is remembered at the next import", async () => {
    await ocbc("2025-11", [sendOcbc("2025-11-05", 91_000)]);
    const second = await dbs("2025-11", [receiveDbs("2025-11-06", 91_000)]);
    const [pair] = second.ownTransfers;
    const body = { outTxId: pair!.outTx.id, inTxId: pair!.inTx.id, action: "dismiss" };
    await api.call("POST", "/api/transfers", body);

    const check = async () => {
      const rows: Transaction[] = await ofAmount("2025-11", 91_000);
      expect(rows.map((t) => [t.status, t.treatment])).toEqual(Array(2).fill(["unreviewed", "normal"]));
      expect(await queueIds()).toEqual(expect.arrayContaining(rows.map((t) => t.id)));
      expect(ids(await suggestions())).not.toContainEqual([body.outTxId, body.inTxId]);
      const d = await api.dashboard("all", "2025-11-01", "2025-11-30");
      expect([d.headline.spentCents, d.headline.inCents]).toEqual([91_000, 91_000]);
    };
    await check();
    const next = await ocbc("2025-12", [card("2025-12-02", "PLAIN SHOP", 100)]);
    expect(next.ownTransfers).toEqual([]);
    await check();
  });
});
