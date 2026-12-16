// Pins the held-payment headline's wording: board 56 "Your job is live" (owner
// 2026-10-20, superseding Q1536's "Payment Authorized."). The payment-held
// sentence stays below it on the page. The page reads it from paymentHeading.
// @mutate src/pages/post-job/paymentReturnCopy.ts | live ? "Your job is live" : "Payment confirmed" | live ? "Payment Authorized." : "Payment confirmed"
import { describe, expect, it } from "vitest";
import { paymentHeading, type ConfirmState } from "./paymentReturnCopy";

const STATES: ConfirmState[] = ["checking", "held", "not_held", "unknown", "not_yours"];

describe("payment return headline (board 56)", () => {
  it("a held payment reads exactly 'Your job is live'", () => {
    expect(paymentHeading("held", true)).toBe("Your job is live");
  });

  it("every state has its own non-empty headline (cannot pass vacuously)", () => {
    const headings = STATES.map((st) => paymentHeading(st, true));
    expect(paymentHeading("held", false)).toBe("Payment confirmed");
    expect(headings.length).toBeGreaterThan(4);
    expect(headings.every((h) => h.trim().length > 0)).toBe(true);
    expect(new Set(headings).size).toBe(STATES.length);
  });
});

// JOB-123 (audit 12-03): headings were punctuated two ways ("Your job is live" but "Payment confirmed.").
// JOB-102 / JOB-104: a held direct offer and a released card hold have their own heading.
describe("payment return headings read one way", () => {
  it("no heading ends in a period, whatever the state or variant", () => {
    const all = (["checking", "held", "not_held", "unknown", "not_yours", "bank_pending"] as ConfirmState[]).flatMap((st) =>
      [true, false].flatMap((live) => [null, "offer", "released"].map((v) => paymentHeading(st, live, v as "offer" | "released" | null))),
    );
    expect(all.filter((h) => h.endsWith("."))).toEqual([]);
  });
  it("a direct offer and a released hold say what happened", () => {
    expect(paymentHeading("held", false, "offer")).toBe("Your offer is sent");
    expect(paymentHeading("not_held", false, "released")).toBe("Your card was not charged");
  });
});
