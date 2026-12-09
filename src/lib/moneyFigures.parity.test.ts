import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TIER_PERKS } from "./subscriptionTiers";
import { POSTER_SERVICE_FEE_PERCENT, posterCardCostFeeCents } from "./posterFees";
import { blankComments } from "../test/helpers/blankNonCode";
import {
  URGENT_FEE_FLOOR_DOLLARS,
  URGENT_FEE_PRESETS,
  DEFAULT_URGENT_FEE_DOLLARS,
  FORM_1099K_GROSS_THRESHOLD_DOLLARS,
  FORM_1099K_TRANSACTION_THRESHOLD,
  form1099kGrossLabel,
} from "./moneyLimits";

// moneyFigures.parity — guards the user-facing money figures that are NOT yet
// consolidated into a single importable config: the poster "service fee", and
// the urgent-job bonus floor / presets. These currently live as duplicated
// literals (a DB-backed value with a hardcoded fallback, plus prose in Legal /
// Terms). This test asserts the CURRENT canonical values so an unintended edit
// to any one copy site is caught, and TODO-flags the literals that should be
// promoted to a shared const so a real import-based guard becomes possible.
//
// Companion guards:
//   - helperFees.parity.test.ts     — helper-side platform commission ladder
//   - posterFees.parity.test.ts     — poster card-cost service fee (UI↔edge)
//   - escrowTiming.parity.test.ts   — escrow auto-release schedule (48h/24h/72h)
//   - productPrices.parity.test.ts  — fixed boost / background-check prices

describe("poster service fee — Stripe's card cost only, no percentage (owner, 2026-10-11)", () => {
  // SOURCE OF TRUTH: posterCardCostFeeCents (src/lib/posterFees.ts), mirrored
  // by the edge authority supabase/functions/_shared/posterFees.ts and guarded
  // against drift by posterFees.parity.test.ts. Posters pay no platform
  // percentage on any tier; the Helpr commission keeps the 12/11/10/9/8 ladder.
  //
  // platform_settings.customer_fee_percent (DB, shown read-only in
  // AdminSettings.tsx) prices nothing any more.
  //
  // User copy that describes the fee:
  //   src/pages/info/legal/TermsSection.tsx
  //   src/pages/info/helpCenter/helpCenterContent.ts
  //   src/components/profile/SubscriptionTab.tsx
  //   src/components/profile/subscriptionTab/MembershipFootnotes.tsx (the fee note, moved out of SubscriptionTab)
  //   src/components/postjob/CheckoutStep.tsx

  it("charges no platform percentage", () => {
    expect(POSTER_SERVICE_FEE_PERCENT).toBe(0);
  });

  it("the Helpr commission keeps its own ladder, which no longer prices posting", () => {
    expect(TIER_PERKS.free.platformFeePercent).toBe(12);
    expect(TIER_PERKS.basic.platformFeePercent).toBe(11);
    expect(TIER_PERKS.pro.platformFeePercent).toBe(10);
    expect(TIER_PERKS.elite.platformFeePercent).toBe(8);
    for (const tier of Object.keys(TIER_PERKS) as (keyof typeof TIER_PERKS)[]) {
      // $100 job: the poster's fee is the card cost ($3.30), never the tier's %.
      expect(posterCardCostFeeCents(10_000)).not.toBe(TIER_PERKS[tier].platformFeePercent * 100);
    }
    expect(Object.keys(TIER_PERKS).length, "floor (Q1073, 2026-10-07)").toBeGreaterThan(3);
  });

  it("no user copy still sells a plan-based or percentage poster fee", () => {
    for (const file of [
      "src/pages/info/legal/TermsSection.tsx",
      "src/pages/info/helpCenter/helpCenterContent.ts",
      "src/components/profile/SubscriptionTab.tsx",
      "src/components/profile/subscriptionTab/MembershipFootnotes.tsx",
      "src/components/postjob/CheckoutStep.tsx",
    ]) {
      const code = blankComments(readFileSync(resolve(__dirname, "../..", file), "utf8"));
      expect(code, file).not.toMatch(/posting or helping|plan-based service fee|Poster service fee:|service fee you pay to post|Service Fee \(\$\{customerFee/);
    }
  });
});

describe("urgent-job bonus — floor & presets", () => {
  // SOURCE OF TRUTH: the urgent bonus is POSTER-SET (not a fixed platform fee),
  // with a hard $5 minimum and quick-tap presets. It is validated in two places
  // that must agree:
  //   src/components/postjob/BudgetSection.tsx:103  → warn when `urgentFeeNum < 5`
  //   src/components/postjob/BudgetSection.tsx:412  → presets ["5","10","15","20"]
  //   src/components/postjob/BudgetSection.tsx:447  → <input min="5">
  //   src/pages/post-job/usePostJobForm.ts:84        → default urgentFee "5"
  //
  // These now import from the single source `moneyLimits.ts` — a change to
  // the floor/presets there flows through every consumer (BudgetSection,
  // useJobSubmit, LegalTab) automatically. This test still asserts the
  // CURRENT values so a policy change is a deliberate two-place edit
  // (moneyLimits.ts + this test), not a silent drift.

  it("enforces a $5 urgent-bonus floor", () => {
    expect(URGENT_FEE_FLOOR_DOLLARS).toBe(5);
  });

  it("presets start at the floor and ascend", () => {
    expect(URGENT_FEE_PRESETS[0]).toBe(URGENT_FEE_FLOOR_DOLLARS);
    expect([...URGENT_FEE_PRESETS]).toEqual([5, 10, 15, 20]);
    // presets are strictly increasing so the quick-tap row reads sensibly
    for (let i = 1; i < URGENT_FEE_PRESETS.length; i++) {
      expect(URGENT_FEE_PRESETS[i]).toBeGreaterThan(URGENT_FEE_PRESETS[i - 1]);
    }
  });

  it("default urgent bonus is at (not below) the floor", () => {
    expect(DEFAULT_URGENT_FEE_DOLLARS).toBeGreaterThanOrEqual(URGENT_FEE_FLOOR_DOLLARS);
  });
});

describe("Form 1099-K threshold — one number for the whole product", () => {
  // The Earnings tab used to disagree with ITSELF: the banner fired at "$600"
  // (a step-down the One Big Beautiful Bill repealed before it took effect)
  // while the tax note at the bottom of the same tab, and both Legal pages,
  // said $20,000 / 200 transactions. All four now import from moneyLimits:
  //   src/components/profile/EarningsTab.tsx              (banner gate + tax note)
  //   src/components/profile/earningsTab/ThresholdBanner.tsx (headline + body)
  //   src/pages/info/legal/TermsSection.tsx
  //   src/pages/info/legal/CommunitySection.tsx

  it("is the restored federal $20,000 / 200-transaction pair", () => {
    expect(FORM_1099K_GROSS_THRESHOLD_DOLLARS).toBe(20000);
    expect(FORM_1099K_TRANSACTION_THRESHOLD).toBe(200);
  });

  it("renders the gross threshold with a thousands separator", () => {
    expect(form1099kGrossLabel()).toBe("$20,000");
  });

  it("is not the repealed $600 step-down", () => {
    expect(FORM_1099K_GROSS_THRESHOLD_DOLLARS).not.toBe(600);
  });

  it("the Earnings tab does not state a threshold as tax guidance", () => {
    // Softened 2026-09-06. Earnings -> Payouts told helpers the IRS "requires a
    // Form 1099-K for Helprs who exceed $20,000 in gross payments and 200
    // transactions" — a bare, undated number presented as tax advice on the
    // screen where they read about their own money. That threshold has moved
    // repeatedly (a $600 rule scheduled, deferred twice, then repealed), and a
    // helper below a stale line concludes no form is coming.
    //
    // The threshold CONSTANT stays: ThresholdBanner needs a level to fire a
    // heads-up at, and the banner hedges ("you may receive"). What must not
    // come back is the product asserting the number as the rule. Read from
    // source rather than rendered, so this cannot pass by the tab failing to
    // mount.
    const tab = readFileSync(
      resolve(process.cwd(), "src/components/profile/EarningsTab.tsx"),
      "utf8",
    );
    // Strip comments — the reasoning above is repeated in the file and would
    // otherwise match every pattern this test forbids.
    // Was a deleting comment-stripper. That chain makes 157 of 1,054 source files
    // lose REAL CODE (one edge function loses 98% of its own), because a `/` + `*`
    // inside a string or regex literal opens a comment running to the next `*` + `/`
    // anywhere later in the file. `blankComments` is a single left-to-right scan that
    // knows whether it is inside a string first, and BLANKS rather than deletes, so
    // every offset and line number still matches the input. Measured 2026-09-21.
    // Q3-24 (V-311): the tax note is its own component (MoneyTaxNote.tsx) that EarningsTab draws; both are read.
    expect(blankComments(tab)).toContain("<MoneyTaxNote />");
    const rendered = blankComments(tab) + blankComments(readFileSync(resolve(process.cwd(), "src/components/profile/earningsTab/MoneyTaxNote.tsx"), "utf8"));
    expect(rendered).not.toMatch(/form1099kGrossLabel\(\)/);
    expect(rendered).not.toMatch(/FORM_1099K_TRANSACTION_THRESHOLD/);
    expect(rendered).not.toMatch(/\$20,000/);
    // …and it still points somewhere authoritative instead of going silent.
    expect(rendered).toContain("irs.gov");
  });
});

// Shown able to fail:
// A platform percentage creeps back onto the poster's checkout. (This used to
// mutate tierFeePercent's unknown-tier fallback, which this file stopped
// exercising when posters stopped paying a tier rate on 2026-10-11; that
// mutation now lives in helperFees.parity.test.ts, which calls it.)
// @mutate src/lib/posterFees.ts | export const POSTER_SERVICE_FEE_PERCENT = 0; | export const POSTER_SERVICE_FEE_PERCENT = 5;
// The $5 urgent-bonus floor drops.
// @mutate src/lib/moneyLimits.ts | export const URGENT_FEE_FLOOR_DOLLARS = 5; | export const URGENT_FEE_FLOOR_DOLLARS = 1;
