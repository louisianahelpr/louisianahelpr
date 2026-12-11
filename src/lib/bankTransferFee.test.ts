/**
 * OWN-8 (owner 2026-12-11): free at $100 or more; $2.25 under; the member can
 * wait instead. The app and the server read ONE rule.
 */
// @mutate supabase/functions/_shared/bankTransferFee.ts | export const BANK_TRANSFER_FEE_CENTS = 225; | export const BANK_TRANSFER_FEE_CENTS = 250;
// @mutate supabase/functions/_shared/bankTransferFee.ts |   if (gross >= BANK_TRANSFER_FREE_FROM_CENTS) { |   if (gross > BANK_TRANSFER_FREE_FROM_CENTS) {
import { describe, it, expect } from "vitest";
import { quoteBankTransfer, BANK_TRANSFER_FEE_CENTS as EDGE_FEE } from "../../supabase/functions/_shared/bankTransferFee";
import { BANK_TRANSFER_FEE_CENTS, BANK_TRANSFER_FREE_FROM_CENTS, bankTransferDollars } from "./bankTransferFee";
import { enMoneyPages } from "./i18n/enMoneyPages";
import { esMoneyPages } from "./i18n/esMoneyPages";

describe("the bank transfer rule", () => {
  it("is $2.25 under $100 and free at $100.00 or more", () => {
    expect(BANK_TRANSFER_FEE_CENTS).toBe(225);
    expect(BANK_TRANSFER_FREE_FROM_CENTS).toBe(10_000);
    expect(quoteBankTransfer(9_999)).toEqual({ grossCents: 9_999, feeCents: 225, netCents: 9_774, sendable: true, reason: "ok" });
    expect(quoteBankTransfer(10_000)).toEqual({ grossCents: 10_000, feeCents: 0, netCents: 10_000, sendable: true, reason: "ok" });
    expect(quoteBankTransfer(250_000).feeCents).toBe(0);
  });

  it("never sends a negative, empty or too-small balance", () => {
    for (const c of [-500, 0, Number.NaN, Number.POSITIVE_INFINITY]) expect(quoteBankTransfer(c).sendable, String(c)).toBe(false);
    expect(quoteBankTransfer(324)).toMatchObject({ sendable: false, reason: "too_small", netCents: 0 });
    expect(quoteBankTransfer(325)).toMatchObject({ sendable: true, feeCents: 225, netCents: 100 });
  });

  it("the app re-exports the server's numbers, not a copy", () => {
    expect(BANK_TRANSFER_FEE_CENTS).toBe(EDGE_FEE);
  });

  it("the words say the same numbers as the rule, in English and Spanish", () => {
    const fee = bankTransferDollars(BANK_TRANSFER_FEE_CENTS);
    const free = bankTransferDollars(BANK_TRANSFER_FREE_FROM_CENTS);
    expect([fee, free]).toEqual(["$2.25", "$100"]);
    expect(enMoneyPages["mny.bt.rule"]).toBe(`Bank transfers are free at ${free} or more. Under ${free}, it's ${fee}, or wait until you reach ${free}.`);
    expect(esMoneyPages["mny.bt.rule"]).toBe(`Las transferencias a su banco son gratis desde ${free}. Por menos de ${free}, cuestan ${fee}, o puede esperar a llegar a ${free}.`);
  });
});
