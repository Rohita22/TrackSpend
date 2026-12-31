import { describe, expect, it } from "vitest";
import type { Direction } from "../shared/types";
import { cleanMerchant } from "./index";

const clean = (rawText: string, direction: Direction = "out") =>
  cleanMerchant({ rawText, bankType: rawText.split("\n")[0]!, direction });
const card = (merchant: string) => clean(`DEBIT PURCHASE\n04/11/26\nxx-1234 ${merchant}`);

describe("the prompt's examples", () => {
  it.each([
    ["MY KAMPUNG - CHAN CITY S", "My Kampung"],
    ["MY KAMPUNG - CHAN\nCITY S", "My Kampung"],
    ["FAIRPRICE XTRA-CHANGI BIZS", "FairPrice Xtra"],
    ["FAIRPRICE XTRA-CHANGI BIZ\nS", "FairPrice Xtra"],
    ["FAIRPRICE XT\nRA-CHANGI BIZ\nS", "FairPrice Xtra"],
    ["SMP**Madras Baker", "Madras Baker"],
    ["SMP**Madras\nBaker", "Madras Baker"],
    ["SIMBATELECOM*5550001110", "Simba Telecom"],
    ["SIMBATELECOM*555000111\n0", "Simba Telecom"],
    ["SIMBATELE\nCOM*5550001110", "Simba Telecom"],
  ])("%j", (text, name) => expect(card(text).name).toBe(name));

  it("keys do not depend on how the line was cut", () => {
    expect(card("FAIRPRICE XT\nRA-CHANGI BIZ\nS").key).toBe(card("FAIRPRICE XTRA-CHANGI BIZS").key);
    expect(card("MY KAMP\nUNG - CHAN").key).toBe(card("MY KAMPUNG").key);
  });
});

describe("products after *", () => {
  it("keeps a product name and collapses the repeated company", () => {
    const one = card("Google GOOGLE*ONE\n14M\nS");
    expect(one).toMatchObject({ name: "Google One", key: "googleone" });
    expect(card("Google GOOGLE*ONE").key).toBe(one.key);
    expect(card("Google GOOGLE*PLAY").key).toBe("googleplay");
  });
  it("still drops a reference or code", () => {
    expect(card("GRAB*A-7XYZ123").name).toBe("Grab");
    expect(card("SIMBATELECOM*555000111\n0").name).toBe("Simba Telecom");
  });
});

describe("capitals", () => {
  it.each([
    ["NTUC FP", "NTUC FP"],
    ["GV GRAND", "GV Grand"],
    ["SG MART", "SG Mart"],
    ["KREME-CCP", "Kreme-CCP"],
    ["THE OLD TEA HUT", "The Old Tea Hut"],
    ["MR BEAN ST", "Mr Bean St"],
  ])("%s", (text, name) => expect(card(text).name).toBe(name));
  it("leaves a person's short surname alone", () => {
    expect(clean("FAST PAYMENT\nvia PayNow-Mobile\nto NG KXXX").name).toBe("Ng Kxxx");
  });
});

describe("businesses", () => {
  it("handles NETS QR and POS", () => {
    expect(clean("NETS QR\n12345678\nNETS QR PURCHASE\nCORNER FOOD CEN")).toMatchObject({
      name: "Corner Food Cen", kind: "business", paymentType: "NETS QR",
    });
    expect(clean("POS PURCHASE NETS\nTRANSITGO\nxx-1234 TRANSITGO PTE. LTD\nD")).toMatchObject({
      key: "transitgo", paymentType: "NETS",
    });
  });
  it("gives one key across payment methods", () => {
    const paynow = clean("FAST PAYMENT\nvia PayNow-UEN\nto CITYBUS PTE. LTD.\nOTHR-CB1234");
    expect(paynow).toMatchObject({ key: "citybus", kind: "business", paymentType: "PayNow" });
    expect(card("CITYBUS PTE LTD").key).toBe("citybus");
    expect(cleanMerchant({ rawText: "Citybus", bankType: "", direction: "out" }).key).toBe("citybus");
  });
  it("keeps digits that belong to a name and drops store numbers", () => {
    expect(card("7-ELEVEN 1234").name).toBe("7-Eleven");
    expect(card("STUDIO 54").name).toBe("Studio 54");
    expect(card("GREEN BOWL - EAST\nCITY S").name).toBe("Green Bowl");
    expect(card("TOAST HUT @ EAST MALL").name).toBe("Toast Hut");
  });
  it("keeps different shops apart", () => {
    expect(card("GREEN BOWL").key).not.toBe(card("GREEN BOWL CAFE").key);
  });
  it("reads a QR payee and a salary", () => {
    expect(clean("FUND TRANSFER\nvia PayNow-QR Code\nto NORTH DRIVING SCH\nOTHR - QR123999").name).toBe("North Driving Sch");
    expect(clean("IBG GIRO\nSALA\nAcmeApacpteltd\n01234567_202611_20261125_\n0107", "in")).toMatchObject({
      name: "AcmeApac", kind: "business", paymentType: "GIRO",
    });
  });
});

describe("people", () => {
  it.each([
    ["FAST PAYMENT\nvia PayNow-Mobile\nto ALEXXXX TANXX\nOTHR-OTHR", "out", "Alexxxx Tanxx"],
    ["FAST PAYMENT\nvia PayNow-Mobile\nto ALEXXXX TANXX\nlunch", "out", "Alexxxx Tanxx"],
    ["PAYMENT/TRANSFER\nvia PayNow-DBSS\nfrom SAM LEE WEI\nOTHR PayNow Transfer", "in", "Sam Lee Wei"],
    ["FUND TRANSFER\nInternet Banking\nfrom Dad LEE KOK\nOTHR - Other", "in", "Dad Lee Kok"],
    ["Advice Funds Transfer\nFT261103XX12345678\nIB:SAM LEE WEI\nVALUE DATE : 03/11/2026", "in", "Sam Lee Wei"],
  ] as const)("%j", (text, direction, name) => {
    expect(clean(text, direction)).toMatchObject({ name, kind: "person", system: null });
  });
});

describe("system rows", () => {
  it.each([
    ["CASH REBATE\nCASH REBATE", "in", "rebate"],
    ["CREDIT ADVICE\nSAVE BOOSTER", "in", "interest"],
    ["INTEREST CREDIT", "in", "interest"],
    ["CCY CONVERSION FEE\nFOR: 11.00 SGD", "out", "conversion_fee"],
    ["CASH WITHDRAWAL ATM\nxx-1234 BANK BRANCH\nPARK\nS", "out", "atm"],
    ["FAST PAYMENT\nvia PayNow-UEN\nto TIGER BROKERS\nOTHR-1", "out", "tiger"],
    ["FAST PAYMENT\nvia PayNow-UEN\nto TIGER BROKERS (SINGAP\nORE) PTE. LTD.", "out", "tiger"],
  ] as const)("%j", (text, direction, system) => expect(clean(text, direction).system).toBe(system));

  it("does not take any tiger for the broker", () => {
    expect(card("TIGER SUGAR").system).toBeNull();
    expect(clean("FAST PAYMENT\nvia PayNow-Mobile\nto TIGER TANXX").system).toBeNull();
  });
  it("marks an unknown bank row without recognising it", () => {
    expect(clean("CREDIT ADVICE\nSOMETHING NEW", "in")).toMatchObject({ kind: "system", system: null });
  });
  it("never throws on odd input", () => {
    for (const text of ["", "NEW TYPE", "NEW TYPE\n123\n***", "DEBIT PURCHASE"]) {
      expect(clean(text).key).not.toBe("");
    }
  });
});
