import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { formatPrice, formatPriceExact, formatPriceFloor } from "./format";
import { posterCardCostFeeCents } from "./posterFees";
import { helperTakeHomeDollars } from "./helperEarnings";

/**
 * THE BUG THESE PREVENT — external QA, real clicks against production,
 * 2026-09-06: three surfaces that state a real, moving sum of money rendered it
 * with `formatPrice`, which rounds to the nearest whole dollar. The post-a-job
 * CTA read "Review & pay · $136" and then charged $136.40. `/payment-success`
 * said "$136 is held securely" about a $136.40 escrow. A helper's Schedule row
 * quoted a take-home 40c above the transfer.
 *
 * `formatPrice` is not the villain — it is correct for a GROSS BUDGET, a number
 * the poster typed against which no money is owed, and for the fixed $25-step
 * preset chips. The defect was three sites choosing it over the two formatters
 * that exist precisely for the other two cases. The house rule, in full:
 *
 *   CHARGED or HELD  → `formatPriceExact`. Must equal the Stripe amount to the
 *                      cent. Never higher, never lower — it is a receipt.
 *   OWED TO VIEWER   → `formatPriceFloor`. May read below the payout, never
 *                      above (owner, 2026-08-19).
 *   GROSS BUDGET     → `formatPrice`. Nobody is owed it; it rounds.
 *
 * Every assertion below is computed through the same authority that charges the
 * money (`posterCardCostFeeCents`, `helperTakeHomeDollars`) rather than against a
 * transcribed constant, so the test cannot agree with a formatter that has
 * drifted away from the ledger.
 */

describe("a quoted charge equals the charge", () => {
  it("shows the cents the poster is actually billed", () => {
    // The live case QA hit was a $120 budget. Since 2026-10-11 (owner) the
    // poster's service fee is Stripe's card cost only, no tier percent:
    //   budget            $120.00
    //   + service fee     $  3.90   (covers card processing on $123.90)
    //   = total charge    $123.90
    const budgetCents = 12_000;
    const feeCents = posterCardCostFeeCents(budgetCents, 0);
    expect(feeCents).toBe(390);
    const totalCharge = (budgetCents + feeCents) / 100;
    expect(totalCharge).toBeCloseTo(123.9, 10);

    expect(formatPrice(totalCharge)).not.toBe("123.90"); // the shipped bug: a rounded total
    expect(formatPriceExact(totalCharge)).toBe("123.90");
  });

  it("round-trips to the exact cents Stripe moves, across a sweep of budgets", () => {
    // The real guard: reconstruct cents FROM THE RENDERED STRING and require it
    // to equal what create-payment charges. A formatter that drops, pads or
    // rounds a cent fails here for some budget in this sweep.
    //
    // `driftedUnderOldFormatter` is the anti-vacuity latch. If someone reverts
    // the CTA to `formatPrice`, or "simplifies" this loop into one that both
    // formatters satisfy, the count goes to zero and the final expect fails —
    // so this test cannot quietly stop testing anything.
    let driftedUnderOldFormatter = 0;
    let casesChecked = 0;

    for (let budgetCents = 2_500; budgetCents <= 60_000; budgetCents += 137) {
      {
        for (const urgentCents of [0, 500, 1_250]) {
          const feeCents = posterCardCostFeeCents(budgetCents, urgentCents);
          const chargedCents = budgetCents + feeCents + urgentCents;
          const totalCharge = chargedCents / 100;

          const shown = formatPriceExact(totalCharge).replace(/,/g, "");
          expect(Math.round(Number(shown) * 100)).toBe(chargedCents);

          const oldShown = formatPrice(totalCharge).replace(/,/g, "");
          if (Math.round(Number(oldShown) * 100) !== chargedCents) driftedUnderOldFormatter++;
          casesChecked++;
        }
      }
    }

    expect(casesChecked).toBeGreaterThan(1_000);
    // Rounding was the COMMON case, not an edge case: a percentage of a budget
    // lands on a whole dollar roughly one time in a hundred.
    expect(driftedUnderOldFormatter).toBeGreaterThan(casesChecked * 0.9);
  });
});

describe("an escrow balance is stated, not approximated", () => {
  it("never rounds a held sum in either direction", () => {
    // `/payment-success` asserts "$X is held securely" about money that really
    // is sitting in escrow. Rounding makes the sentence false both ways: down,
    // and it understates what the poster paid; up, and it claims money that is
    // not there.
    expect(formatPrice(136.4)).toBe("136"); // understated the poster's payment
    expect(formatPrice(136.6)).toBe("137"); // claimed 40c that is not in escrow
    expect(formatPriceExact(136.4)).toBe("136.40");
    expect(formatPriceExact(136.6)).toBe("136.60");
    // A whole-dollar escrow still reads clean — no gratuitous ".00".
    expect(formatPriceExact(136)).toBe("136");
  });
});

describe("a take-home never reads above the transfer", () => {
  it("shows the Schedule row to the cent, the way every other take-home surface does", () => {
    // $120 job at the 12% free-tier rate pays $105.60. The Schedule tab was the
    // one helper-facing surface rounding up: it announced "$106". Helprs are paid
    // the exact cents (FTU-0805), so every surface says "$105.60".
    const job = {
      budget: 120,
      helper_fee_percent: 12,
      urgent_fee: 0,
      is_group_job: false,
      helpers_needed: 1,
    };
    expect(formatPrice(105.6)).toBe("106"); // the shipped bug: 40c overquoted
    expect(formatPriceFloor(105.6)).toBe("105.60");
    const takeHome = helperTakeHomeDollars(job, 12);
    expect(takeHome).toBe(105.6);
    expect(formatPriceFloor(takeHome)).toBe("105.60");
  });
});

describe("the three fixed sites do not drift back", () => {
  // A formatter choice is one identifier long and reads correct either way, so
  // the three sites above are pinned to their SOURCE. Derived from the files
  // themselves, not from a list this test also defines — a registry checked
  // against itself cannot fail for the member it is missing.
  const site = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

  // Owner, 2026-10-01: the CTA shows the budget, the same number as the field
  // and the "Use $X" chip; fees are shown on the review screen.
  it("quotes the post-a-job CTA budget exactly, not the fee-inclusive total", () => {
    // JPO-14 moved the button's words into SubmitLabel; the form hands it the typed budget.
    const form = site("../pages/post-job/FormStep.tsx");
    expect(form).toMatch(/<SubmitLabel [^>]*price=\{!askingQuotes && formReady \? form\.budgetNum : 0\}/);
    expect(form).not.toMatch(/formatPrice(Exact)?\(form\.totalCharge\)/);
    const src = site("../pages/post-job/SubmitLabel.tsx");
    expect(src).toMatch(/formatPriceExact\(price\)/);
    expect(src).not.toMatch(/formatPrice\(price\)/);
  });

  it("states the payment-success escrow amount exactly", () => {
    // Q2087 moved the sentence into PaidAmountLine; the page's body (PaymentReturnBody) hands it the escrow amount.
    const page = site("../pages/post-job/PaymentReturnBody.tsx");
    expect(page).toMatch(/<PaidAmountLine amount=\{escrowAmount\}/);
    expect(page).not.toMatch(/formatPrice\(escrowAmount\)/);
    const src = site("../pages/post-job/PaidAmountLine.tsx");
    expect(src).toMatch(/formatPriceExact\(amount\)/);
    expect(src).not.toMatch(/formatPrice\(amount\)/);
  });

  it("shows the Schedule row take-home and the poster's own price exactly", () => {
    const src = site("../components/profile/schedule/ScheduleCard.tsx");
    // The take-home branch is exact...
    expect(src).toMatch(/formatPriceFloor\(helperTakeHomeDollars\(/);
    // ...and so is the poster's own price: the budget box takes cents, so $45.50 never reads "$46" (MOQ-08, audit 12-27).
    expect(src).toMatch(/formatPriceExact\(job\.budget\)/);
    expect(src).not.toMatch(/formatPrice\(isPosted \?/);
  });
});

// Shown able to fail:
// formatPriceExact dropping the cents — the exact shipped bug: "Review & pay
// $136" on a card that is then charged $136.40.
// @mutate src/lib/format.ts | const hasFraction = cents % 100 !== 0; | const hasFraction = false;
// ...and padding them the other way, which claims money that is not in escrow.
// @mutate src/lib/format.ts | const cents = Math.round(amount * 100); | const cents = Math.ceil(amount * 100);
// formatPriceFloor rounding to whole dollars — a take-home that reads 40c
// ABOVE the transfer the helper actually receives.
// @mutate src/lib/format.ts | return formatPriceExact(amount); | return Math.round(amount).toLocaleString("en-US");
