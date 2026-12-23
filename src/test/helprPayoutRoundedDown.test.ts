/**
 * FTU-0805 (owner, 2026-12-22): every Helpr payout is the EXACT cents. $41.87
 * owed pays $41.87. (From 2026-09-27, Q236, it was a whole dollar, rounded
 * down, with the platform keeping the cents; the names are from then.)
 *
 * One rule, one place: `roundPayoutDownCents` in
 * supabase/functions/_shared/money.ts. This guard holds the class:
 *
 *  1. Inventory from source: every `transfers.create(` in supabase/functions
 *     (comments blanked). The per-file count is EXACT in both directions, so a
 *     new transfer site fails here until it is classified below.
 *  2. Each Helpr-payout site sets its `amount` from `roundPayoutDownCents`,
 *     either inline or through a local whose EVERY assignment goes through it.
 *  3. Transfers that are not a Helpr's job payout are allowlisted with the
 *     reason.
 *  4. The rule is defined once, and every display of a Helpr payout (client
 *     take-home, edge copy) says the same cents; float noise never costs a
 *     cent.
 *  5. The other half of the same owner decision: user payments other than job
 *     checkout (gift card, boost, background-check fee) show whole dollars.
 *     Job checkout's exact-cents pins live in displayedMoneyMatchesReality.
 *  6. formatPayoutDollars is for Helpr payouts ONLY: a poster refund, a restored gift or
 *     a referral cash-out shows exact cents (`formatExactDollars`). Every
 *     `formatPayoutDollars(` argument is inventoried (its cents sibling left with
 *     instant cash-out, 2026-12-11).
 */
// @mutate supabase/functions/release-payout/index.ts | let payoutCents = roundPayoutDownCents(unroundedPayoutCents); | let payoutCents = unroundedPayoutCents;
// @mutate supabase/functions/release-payout/index.ts |       payoutCents = roundPayoutDownCents(unroundedPayoutCents - onboardingFeeCents); |       payoutCents = unroundedPayoutCents - onboardingFeeCents;
// @mutate supabase/functions/void-cancelled-payments/index.ts | amount: roundPayoutDownCents(Math.round(memberPayout * 100)), | amount: Math.round(memberPayout * 100),
// @mutate supabase/functions/create-payment/index.ts | const amountCents = roundPayoutDownCents(unroundedCents) - helprFaultFeeCents; | const amountCents = unroundedCents - helprFaultFeeCents;
// @mutate supabase/functions/_shared/crewBlockFees.ts | const payoutCents = roundPayoutDownCents(Math.round((feeDollars - platformCut) * 100)); | const payoutCents = Math.round((feeDollars - platformCut) * 100);
// @mutate supabase/functions/_shared/money.ts | return Math.round(cents); | return Math.floor(Math.round(cents) / 100) * 100;
// @mutate supabase/functions/execute-dispute-split/index.ts | : `$${formatExactDollars(refundDollars)} has been refunded | : `$${formatPayoutDollars(refundDollars)} has been refunded
// @mutate src/lib/productPrices.ts | `$${formatPrice(cents / 100)}` | `$${(cents / 100).toFixed(2)}`
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";
import { roundPayoutDownCents, formatPayoutDollars, formatExactDollars } from "../../supabase/functions/_shared/money";
import { formatPriceFloor } from "@/lib/format";
import { formatFeeUsd } from "@/lib/productPrices";
import {
  floorPayoutDollars as clientFloor,
  helperTakeHomeDollars as clientTakeHome,
} from "@/lib/helperEarnings";
import {
  floorPayoutDollars as edgeFloor,
  helperTakeHomeDollars as edgeTakeHome,
} from "../../supabase/functions/_shared/helperEarnings";

type PayoutSite =
  | { kind: "var"; name: string }
  | { kind: "inline"; count: number };

/** Transfers that pay a Helpr for a job. Amount must go through the rule. */
const HELPR_PAYOUT_SITES: Record<string, PayoutSite> = {
  "supabase/functions/release-payout/index.ts": { kind: "var", name: "payoutCents" },
  "supabase/functions/process-scheduled-payouts/index.ts": { kind: "var", name: "payoutCents" },
  // The decided split's Helpr leg: helperCents less the exact Helpr-fault debt (Q2165).
  "supabase/functions/execute-dispute-split/index.ts": { kind: "var", name: "helperTransferCents" },
  "supabase/functions/create-payment/index.ts": { kind: "var", name: "amountCents" },
  "supabase/functions/void-cancelled-payments/index.ts": { kind: "inline", count: 2 },
  // Q1390: a crew member's cancellation fee for a block, paid from the job's escrow.
  "supabase/functions/_shared/crewBlockFees.ts": { kind: "var", name: "payoutCents" },
};

/** Transfers that are not a Helpr's job payout, with the reason. */
const NOT_A_JOB_PAYOUT: Record<string, string> = {
  "supabase/functions/_shared/bankTransferSend.ts":
    "moves the bank-transfer fee (OWN-8, owner 2026-12-11) from the member's own connected balance to the platform, like the old instant-payout fee; not a job payout",
  "supabase/functions/cash-out-credits/index.ts":
    "cashes out referral/credit balance the user already holds, at its exact value",
  "supabase/functions/_shared/chargebackClawback.ts":
    "re-pays exactly the cents a clawback reversed (row.reversed_cents); the original transfer already followed the rule",
  "supabase/functions/_shared/heldTipRepay.ts":
    "re-pays exactly the tip cents a payout hold reversed (Q1222); a tip goes to the Helpr in full, never rounded",
  "supabase/functions/declutter-money/index.ts":
    "a Declutter SELLER's item price minus their card-fee debt (row 93, B53; exact cents, sellers are not rounded), and (slice 5) a Helpr's DELIVERY pay, sent as its SQL payout row's own amount_cents (helpr_task_payouts), which SQL already sets to the exact take-home (FTU-0805; src/test/helprDeliveryPayoutRoundedDown.test.ts); and (manager mode, 20261101230509) a seller's MANAGER's share, sent as declutter_manager_payouts.amount_cents (exact cents, split off the seller's item money; the manager is not a Helpr); and (Shops custom orders, 20261107162454) the REST leg of a deposit order paid in two charges, the shop's exact cents from the rest's own charge (a shop is not a Helpr); none is a job payout",
};

/** EXACT per-file count of `transfers.create(` (comments blanked). */
const EXPECTED_TRANSFER_CALLS: Record<string, number> = {
  "supabase/functions/_shared/bankTransferSend.ts": 1,
  "supabase/functions/cash-out-credits/index.ts": 1,
  "supabase/functions/create-payment/index.ts": 1,
  "supabase/functions/declutter-money/index.ts": 5, // + Shops M2 shop payouts (20261018211820); + the Declutter manager's share (20261101230509, owner 11-01 manager mode); + the rest leg of a Shops 50% deposit order paid in two charges (20261107162454)
  "supabase/functions/execute-dispute-split/index.ts": 2, // the second is the same transfer sent once under a new key, after Stripe was asked and had none (FTU-0805)
  "supabase/functions/process-scheduled-payouts/index.ts": 1,
  "supabase/functions/release-payout/index.ts": 1,
  "supabase/functions/_shared/chargebackClawback.ts": 1,
  "supabase/functions/_shared/crewBlockFees.ts": 1,
  "supabase/functions/_shared/heldTipRepay.ts": 1,
  "supabase/functions/void-cancelled-payments/index.ts": 2,
};

/** Every argument handed to the payout floor, per file. Each one is a Helpr's
 *  own payout. A
 *  refund, gift or credit figure appearing here is the bug. */
const PAYOUT_FORMAT_ARGS: Record<string, string[]> = {
  // The approval notices of auto-release-payment and create-payment now quote what the payout will really send.
  // Only the no-debt wording uses the floor; with a debt the figure is exact.
  "supabase/functions/_shared/payoutPromise.ts": ["promised.cents / 100"],
  "supabase/functions/_shared/crewBlockFees.ts": ["payoutCents / 100"],
  "supabase/functions/execute-dispute-split/index.ts": ["helperDollars"],
  "supabase/functions/process-scheduled-payouts/index.ts": ["helperPayout", "helperPayout", "helperPayout"],
  "supabase/functions/void-cancelled-payments/index.ts": ["helperPayout", "memberPayout"],
  "supabase/functions/weekly-helper-report/index.ts": ["weeklyEarnings"],
};

function edgeFiles(): string[] {
  return execFileSync("git", ["ls-files", "supabase/functions"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
}

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("Helpr payouts are the exact cents (FTU-0805)", () => {
  it("inventory: every transfers.create in supabase/functions is known, exact count", () => {
    const found: Record<string, number> = {};
    for (const f of edgeFiles()) {
      const n = count(code(f), /\btransfers\.create\(/g);
      if (n > 0) found[f] = n;
    }
    expect(found).toEqual(EXPECTED_TRANSFER_CALLS);
    expect(Object.values(found).reduce((a, b) => a + b, 0)).toBe(17); // 17: + the dispute split's new-key retry (FTU-0805); 16: + the bank-transfer fee (bankTransferSend, OWN-8, owner 2026-12-11); 15: instant-payout moves no fee any more (bank only, owner 2026-12-11); 16: + the rest leg of a Shops deposit order paid in two charges (20261107162454); 15: + the Declutter manager's share (20261101230509)
    // Every file is classified exactly once.
    for (const f of Object.keys(found)) {
      const classes = [f in HELPR_PAYOUT_SITES, f in NOT_A_JOB_PAYOUT].filter(Boolean).length;
      expect(classes, `${f} must be a Helpr payout site or allowlisted, not both/neither`).toBe(1);
    }
  });

  for (const [file, site] of Object.entries(HELPR_PAYOUT_SITES)) {
    it(`${file} sets the transfer amount through roundPayoutDownCents`, () => {
      const src = code(file);
      expect(src).toMatch(/import\s*\{[^}]*\broundPayoutDownCents\b[^}]*\}\s*from\s*"\.\.\/_shared\/money\.ts"/);
      if (site.kind === "inline") {
        const calls = count(src, /\btransfers\.create\(/g);
        expect(count(src, /\bamount:\s*roundPayoutDownCents\(/g)).toBe(site.count);
        expect(site.count).toBe(calls);
        return;
      }
      const v = site.name;
      expect(src, `transfer params must read amount: ${v}`).toMatch(new RegExp(`\\bamount:\\s*${v}\\b`));
      // Every assignment to the amount local (declaration or reassignment,
      // not ==/===) must be `roundPayoutDownCents(...)`.
      const assign = new RegExp(`\\b${v}\\s*=(?!=)\\s*([^;]*)`, "g");
      const rhs = [...src.matchAll(assign)].map((m) => m[1].trim());
      expect(rhs.length, `no assignment to ${v} found`).toBeGreaterThan(0);
      // Q2176 (lead PASS 11-03): an ADOPTED orphan transfer records the amount Stripe already sent (rounded
      // when it was sent), so exactly one assignment per file may read unrecorded.amountCents, nothing else.
      const adoptedRhs = rhs.filter((r) => r === "unrecorded.amountCents");
      expect(adoptedRhs.length, `${file}: at most one adopted-amount assignment`).toBeLessThanOrEqual(1);
      for (const r of rhs.filter((x) => x !== "unrecorded.amountCents")) {
        expect(r, `${file}: ${v} = ${r}`).toMatch(/^roundPayoutDownCents\(/);
      }
    });
  }

  // Q2165 (owner, 2026-10-19): a Helpr-fault card-fee debt comes off a payout
  // in EXACT CENTS, outside the rule, so what the transfer
  // withholds is exactly what the deduction rows book as collected. The old
  // roundPayoutDownCents(x - debt) withheld up to 99c more or less
  // (x=1580, debt=175: 100 withheld, 175 booked).
  // @mutate supabase/functions/release-payout/index.ts |       payoutCents = roundPayoutDownCents(unroundedPayoutCents - onboardingFeeDeductedCents) - helprFaultFeeCents; |       payoutCents = roundPayoutDownCents(unroundedPayoutCents - onboardingFeeDeductedCents - helprFaultFeeCents);
  // @mutate supabase/functions/execute-dispute-split/index.ts |     const helperTransferCents = roundPayoutDownCents(unroundedHelperCents) - helprFaultFeeCents; |     const helperTransferCents = roundPayoutDownCents(unroundedHelperCents - helprFaultFeeCents);
  it("Q2165: the Helpr-fault debt comes off outside the payout rule, in exact cents", () => {
    const FAULT_SITES = [
      "supabase/functions/release-payout/index.ts",
      "supabase/functions/process-scheduled-payouts/index.ts",
      "supabase/functions/create-payment/index.ts",
      "supabase/functions/execute-dispute-split/index.ts",
    ];
    /** Each roundPayoutDownCents( call's argument text (balanced parens). */
    const roundingArgs = (src: string): string[] => {
      const out: string[] = [];
      for (const m of src.matchAll(/\broundPayoutDownCents\(/g)) {
        let depth = 1;
        let i = m.index! + m[0].length;
        const start = i;
        while (i < src.length && depth > 0) {
          if (src[i] === "(") depth++;
          else if (src[i] === ")") depth--;
          i++;
        }
        out.push(src.slice(start, i - 1));
      }
      return out;
    };
    let exactSubtractions = 0;
    for (const f of FAULT_SITES) {
      const src = code(f);
      expect(src, `${f} takes the debt`).toMatch(/\btakeHelprFaultFee\(/);
      expect(roundingArgs(src).filter((a) => /helprFaultFee/.test(a)), `${f}: the debt is inside the rounding`).toEqual([]);
      const n = count(src, /=\s*roundPayoutDownCents\([^;]*\)\s*-\s*helprFaultFeeCents\s*[;)]/g);
      expect(n, `${f}: no "roundPayoutDownCents(...) - helprFaultFeeCents"`).toBeGreaterThan(0);
      exactSubtractions += n;
    }
    expect(exactSubtractions).toBeGreaterThan(3);
  });

  it("the rule is defined once, in _shared/money.ts", () => {
    const defs = edgeFiles().filter((f) => /function\s+roundPayoutDownCents\b/.test(code(f)));
    expect(defs).toEqual(["supabase/functions/_shared/money.ts"]);
    const clientDefs = execFileSync("git", ["ls-files", "src"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => /function\s+roundPayoutDownCents\b/.test(code(f)));
    expect(clientDefs).toEqual([]);
  });

  it("roundPayoutDownCents: $41.87 stays $41.87, float noise never costs a cent", () => {
    expect(roundPayoutDownCents(4187)).toBe(4187);
    expect(roundPayoutDownCents(4186.9999999)).toBe(4187);
    expect(roundPayoutDownCents(4199.9999999)).toBe(4200);
    expect(roundPayoutDownCents(4099.9999999)).toBe(4100);
    expect(roundPayoutDownCents(4100)).toBe(4100);
    expect(roundPayoutDownCents(99)).toBe(99);
    expect(roundPayoutDownCents(0)).toBe(0);
    expect(roundPayoutDownCents(-150)).toBe(-150);
    expect(roundPayoutDownCents(Number.NaN)).toBe(0);
  });

  it("every payout display says the same cents, on both sides", () => {
    // 410 ÷ 3 at 10% = 122.99999999999999 in floats: that is $123, not $122.
    const noisy = 122.99999999999999;
    expect(formatPayoutDollars(noisy)).toBe("123");
    expect(formatPriceFloor(noisy)).toBe("123");
    expect(clientFloor(noisy)).toBe(123);
    expect(edgeFloor(noisy)).toBe(123);
    expect(formatPayoutDollars(41.87)).toBe("41.87");
    expect(formatPriceFloor(41.87)).toBe("41.87");
    expect(clientFloor(41.87)).toBe(41.87);
    expect(edgeFloor(41.87)).toBe(41.87);

    // Take-home: $46.52 at 10% = $41.868 owed, $41.87 paid, on both sides.
    const job = { budget: 46.52, helper_fee_percent: 10 };
    expect(clientTakeHome(job, 10)).toBe(41.87);
    expect(edgeTakeHome(job, 10)).toBe(41.87);
    expect(Math.round(clientTakeHome(job, 10) * 100)).toBe(roundPayoutDownCents(Math.round(41.868 * 100)));
  });

  it("the payout formatter is for Helpr payouts only; refunds/gifts/credits are exact", () => {
    const found: Record<string, string[]> = {};
    for (const f of edgeFiles()) {
      if (f === "supabase/functions/_shared/money.ts") continue;
      const args = [...code(f).matchAll(/\bformatPayout(?:Dollars|Cents)\(([^)]*)\)/g)].map((m) => m[1].trim());
      if (args.length) found[f] = args.sort();
    }
    expect(found).toEqual(PAYOUT_FORMAT_ARGS);
    expect(formatExactDollars(41.87)).toBe("41.87");
    expect(formatExactDollars(41)).toBe("41");
    expect(formatExactDollars(1234.5)).toBe("1,234.50");
    expect(formatExactDollars(Number.NaN)).toBe("0");
  });

  it("other user payments show whole dollars; only job checkout shows cents", () => {
    expect(formatFeeUsd(3500)).toBe("$35");
    expect(formatFeeUsd(240)).toBe("$2");
    const gift = code("src/pages/profile/GiftCard.tsx");
    expect(gift).not.toMatch(/\bformatPriceExact\b/);
    const prices = code("src/lib/productPrices.ts");
    expect(prices).not.toMatch(/\bformatPriceExact\b|toFixed\(2\)/);
  });
});
