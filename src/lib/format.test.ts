import { describe, it, expect } from "vitest";
import { formatPrice, formatPriceFloor } from "./format";
import { helperTakeHomeDollars } from "./helperEarnings";

describe("formatPriceFloor — a payout may never read above the payout", () => {
  it("shows the exact cents rather than a rounded dollar", () => {
    // The live case: a $120 job at 12% pays $105.60. Rounding to nearest gives
    // "$106" and promises 40c that never lands; dropping the cents hides 60c that does.
    expect(formatPriceFloor(105.6)).toBe("105.60");
    expect(formatPriceFloor(83.6)).toBe("83.60");
    expect(formatPriceFloor(99.99)).toBe("99.99");
  });

  it("keeps the cents where round, ceil and floor to the dollar would disagree", () => {
    expect(formatPriceFloor(83.5)).toBe("83.50");
    expect(formatPriceFloor(83.01)).toBe("83.01");
    // Sub-cent noise is cent-rounded, exactly as the transfer is
    // (Math.round(83.999 * 100) = 8400): $84.
    expect(formatPriceFloor(83.999)).toBe("84");
  });

  it("leaves whole amounts alone", () => {
    expect(formatPriceFloor(132)).toBe("132");
    expect(formatPriceFloor(0)).toBe("0");
  });

  it("never reads higher than formatPriceExact", () => {
    for (const v of [105.6, 83.6, 123.2, 96.8, 74.8, 61.6, 39.6, 0.99]) {
      expect(Number(formatPriceFloor(v).replace(/,/g, ""))).toBeLessThanOrEqual(v);
    }
  });

  it("guards non-finite input like its siblings", () => {
    expect(formatPriceFloor(NaN)).toBe("0");
    expect(formatPriceFloor(Infinity)).toBe("0");
  });
});

describe("payout headlines show the take-home they are given", () => {
  // The worked example behind the sweep that moved seven take-home headlines
  // (Profile identity card, Work record, Wrapped, monthly goal, JobCard's
  // aria-label) from formatPrice to formatPriceFloor:
  //
  //   $120 budget · 12% platform fee · group job, 2 helprs · $10 urgent bonus
  //   per-helpr budget  $60.00
  //   − commission      $ 7.20   (12% of $60)
  //   + urgent share    $ 5.00   ($10 ÷ 2; Q362: the whole bonus)
  //   = take-home       $57.80
  //
  // formatPrice rounds that to "$58" — 20c the helpr never receives.
  const job = {
    budget: 120,
    helper_fee_percent: 12,
    urgent_fee: 10,
    is_group_job: true,
    helpers_needed: 2,
  };

  it("never announces more than the transfer", () => {
    // The raw figure the formatters were once handed. helperTakeHomeDollars
    // returns the same exact cents (FTU-0805), pinned below.
    const raw = 57.8;
    expect(formatPrice(raw)).toBe("58"); // the old behaviour: overstated
    expect(formatPriceFloor(raw)).toBe("57.80"); // the payout, to the cent
    const takeHome = helperTakeHomeDollars(job, 12);
    expect(takeHome).toBe(57.8); // FTU-0805: $57.80 owed, $57.80 transferred
    expect(formatPriceFloor(takeHome)).toBe("57.80");
  });
});

// A payout headline may read BELOW the money that lands and may never read
// above it (owner, 2026-08-19). `formatPriceExact`'s cents rounding is pinned
// separately, by displayedMoneyMatchesReality.test.ts; this is the take-home.
// @mutate src/lib/format.ts | return formatPriceExact(amount); | return Math.round(amount).toLocaleString("en-US");
// Non-finite input must read "$0", not "$NaN" — the same guard formatPrice and
// formatPriceExact carry, on the one formatter that is quoting someone's pay.
// @mutate src/lib/format.ts | export function formatPriceExact(amount: number): string {\n  if (!Number.isFinite(amount)) return "0"; | export function formatPriceExact(amount: number): string {

