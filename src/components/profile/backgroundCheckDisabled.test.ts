import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, it, expect } from "vitest";

/**
 * The background-check purchase is switched off while the screening provider
 * has no accounts.
 *
 * The reason it needs a guard and not just a comment: `create-bgc-payment`
 * charges live money, and `verification-webhook` 401s without
 * CHECKR_WEBHOOK_SECRET / CERTIFICIAL_WEBHOOK_SECRET — so a helper can pay for
 * a check whose result can never be recorded, and sit at "in progress" forever
 * with no badge and no refund path.
 *
 * Both halves must stay off together. Turning only the card off leaves the
 * endpoint callable; turning only the endpoint off leaves a button that
 * charges nothing but fails.
 */
const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("background-check purchase stays disabled", () => {
  it("hides the purchase card", () => {
    const src = read("./BackgroundCheckCard.tsx");
    expect(src).toMatch(/const BGC_PURCHASE_ENABLED = false/);
    expect(src).toMatch(/if \(!BGC_PURCHASE_ENABLED\) return null/);
  });

  it("still renders pending, which is a fact about the user", () => {
    // Switching the purchase off must not hide a check already in flight.
    const src = read("./BackgroundCheckCard.tsx");
    const guardAt = src.indexOf("if (!BGC_PURCHASE_ENABLED) return null");
    expect(src.indexOf('status === "pending"')).toBeGreaterThan(-1);
    expect(src.indexOf('status === "pending"')).toBeLessThan(guardAt);
  });

  it("shows no Background-Checked badge anywhere (owner 2026-12-30): we don't run background checks", () => {
    const row = read("../../pages/user/RecognitionRow.tsx");
    expect(row).toContain("payouts_set_up");
    for (const src of [row, read("../../pages/user/UserProfileMasthead.tsx"), read("./BackgroundCheckCard.tsx")]) {
      expect(src).not.toMatch(/Background-Checked|backgroundChecked/);
    }
  });

  it("refuses at the edge function, which is the real enforcement point", () => {
    // An edge function is callable directly with any signed-in token, so
    // hiding a button stops nobody who has already seen the endpoint.
    const src = read("../../../supabase/functions/create-bgc-payment/index.ts");
    expect(src).toMatch(/const BGC_PURCHASE_ENABLED = false/);
    expect(src).toMatch(/status: 503/);
    // The refusal must come BEFORE any Stripe work.
    const guardAt = src.indexOf("if (!BGC_PURCHASE_ENABLED)");
    const stripeAt = src.indexOf("stripe.checkout.sessions.create");
    expect(guardAt).toBeGreaterThan(-1);
    if (stripeAt > -1) expect(guardAt).toBeLessThan(stripeAt);
  });

  it("leaves Stripe Identity alone", () => {
    // verification-webhook serves BOTH Checkr/Certificial and Stripe Identity.
    // IDV works and must keep working.
    const src = read("../../../supabase/functions/verification-webhook/index.ts");
    expect(src).toMatch(/STRIPE_IDV_WEBHOOK_SECRET/);
  });
});

// Both halves, because turning only one off is the failure mode the file
// names: the card comes back (a button that charges live money for a check
// nothing can record), and the edge function starts serving again (the real
// enforcement point, callable with any signed-in token).
// @mutate src/components/profile/BackgroundCheckCard.tsx | const BGC_PURCHASE_ENABLED = false | const BGC_PURCHASE_ENABLED = true
// @mutate src/pages/user/RecognitionRow.tsx | label: PAYOUTS_SET_UP_LABEL, | label: "Background-Checked",
// @mutate supabase/functions/create-bgc-payment/index.ts | const BGC_PURCHASE_ENABLED = false | const BGC_PURCHASE_ENABLED = true
