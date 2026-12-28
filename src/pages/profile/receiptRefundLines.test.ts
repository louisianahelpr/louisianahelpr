/**
 * F089 (owner UI audit 2026-11-09, data): a part-refunded job's receipt showed a bare rust "$12.00". The figure stays
 * (job 5d43debf: $112.00 charged, $100.00 refunded, $12.00 kept, read on prod); it now opens to Charged / Refunded /
 * You paid, and those lines must add up to the figure shown.
 *
 * @mutate src/lib/posterSpend.ts | { label: "Charged", cents: jobKept + r.refundedCents }, | { label: "Charged", cents: jobKept },
 * @mutate src/lib/posterSpend.ts |   if (r.refundedCents <= 0 \|\| r.cents <= 0) return undefined; |   if (r.cents <= 0) return undefined;
 */
import { describe, expect, it } from "vitest";
import { jobRefundLines } from "@/lib/posterSpend";

const sum = (lines: { cents: number }[]) => lines.reduce((t, l) => t + l.cents, 0);

describe("a part-refunded job's receipt adds up (F089)", () => {
  it("the measured job: $112 charged, $100 back, $12 paid", () => {
    const lines = jobRefundLines({ cents: 1200, refundedCents: 10000, tipCents: 0 });
    expect(lines).toEqual([
      { label: "Charged", cents: 11200 },
      { label: "Refunded", cents: -10000 },
    ]);
    expect(sum(lines!)).toBe(1200);
  });

  it("a tip on the job is its own line and the lines still add up", () => {
    const lines = jobRefundLines({ cents: 1700, refundedCents: 10000, tipCents: 500 })!;
    expect(lines.map((l) => l.label)).toEqual(["Charged", "Refunded", "Tip"]);
    expect(sum(lines)).toBe(1700);
  });

  it("no refund, or nothing kept: no breakdown (the row says Refunded in full or is a plain charge)", () => {
    expect(jobRefundLines({ cents: 5000, refundedCents: 0, tipCents: 0 })).toBeUndefined();
    expect(jobRefundLines({ cents: 0, refundedCents: 5000, tipCents: 0 })).toBeUndefined();
  });
});

/**
 * FTU-0666: a job receipt with no refund read only "Total $57.00", while the Spent list said "includes $5.00 tip ·
 * includes $2.00 one-time setup fee". It now opens to Job / Tax / Tip / One-time account setup fee, adding up to the
 * card charge to the cent, and the row's note says the same as the Spent row. No line names a Jobs fee (owner
 * 2026-10-25: the Jobs fee stays unnamed; the job line carries the price with any included service fee folded in).
 *
 * @mutate src/lib/posterSpend.ts |   const jobPart = r.cents - tip - tax - fee; |   const jobPart = r.cents - tip - tax;
 * @mutate src/pages/profile/Receipts.tsx |       const refundLines = r.job ? jobRefundLines(r) ?? jobReceiptLines(r) : undefined; |       const refundLines = r.job ? jobRefundLines(r) : undefined;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { jobReceiptLines } from "@/lib/posterSpend";

describe("a job receipt says what its total is made of (FTU-0666)", () => {
  const job = (o: { sales_tax_amount?: number; onboarding_fee_amount?: number } = {}) => ({ id: "j1", budget: 50, sales_tax_amount: 0, onboarding_fee_amount: 0, ...o });

  it("the finding's $57: a $50 job, a $5 tip, the $2 setup fee", () => {
    const lines = jobReceiptLines({ job: job({ onboarding_fee_amount: 2 }), cents: 5700, tipCents: 500, refundedCents: 0 })!;
    expect(lines).toEqual([
      { label: "Job", cents: 5000 },
      { label: "Tip", cents: 500 },
      { label: "One-time account setup fee", cents: 200 },
    ]);
    expect(sum(lines)).toBe(5700);
  });

  // @mutate src/lib/posterSpend.ts | r.tipGivenCents < r.tipCents ? "Tip, with its card cost" : "Tip" | false ? "Tip, with its card cost" : "Tip"
  it("MOQ-10: a $3 tip that cost the card $3.40 says why, beside the row's 'includes $3.00 tip'", () => {
    const tip = { cents: 2840, tipCents: 340, tipGivenCents: 300 };
    expect(jobReceiptLines({ job: job(), ...tip, refundedCents: 0 })).toEqual([{ label: "Job", cents: 2500 }, { label: "Tip, with its card cost", cents: 340 }]);
    expect(jobRefundLines({ ...tip, refundedCents: 500 })?.[2]).toEqual({ label: "Tip, with its card cost", cents: 340 });
    expect(jobReceiptLines({ job: job(), ...tip, tipGivenCents: 340, refundedCents: 0 })?.[1].label).toBe("Tip");
  });

  it("sales tax is its own line, and the lines still add up; no line names a Jobs fee", () => {
    const lines = jobReceiptLines({ job: job({ sales_tax_amount: 4.73 }), cents: 5873, tipCents: 0, refundedCents: 0 })!;
    expect(lines.map((l) => l.label)).toEqual(["Job", "Tax"]);
    expect(sum(lines)).toBe(5873);
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l.label).not.toMatch(/service|platform|processing|card|helpr/i); // membersSeeNoFeeWords scans the source too
  });

  it("nothing to break down, a refund (its own lines), or parts that do not fit the charge: no lines", () => {
    expect(jobReceiptLines({ job: job(), cents: 5000, tipCents: 0, refundedCents: 0 })).toBeUndefined();
    expect(jobReceiptLines({ job: job({ onboarding_fee_amount: 2 }), cents: 1200, tipCents: 0, refundedCents: 10000 })).toBeUndefined();
    expect(jobReceiptLines({ job: job({ onboarding_fee_amount: 2 }), cents: 150, tipCents: 0, refundedCents: 0 })).toBeUndefined();
    expect(jobReceiptLines({ job: null, cents: 500, tipCents: 500, refundedCents: 0 })).toBeUndefined();
  });

  it("Receipts uses them, and the row's note matches the Spent row (tip, setup fee)", () => {
    const page = readFileSync(resolve(__dirname, "Receipts.tsx"), "utf8");
    expect(page).toContain("const refundLines = r.job ? jobRefundLines(r) ?? jobReceiptLines(r) : undefined;");
    expect(page).toContain("r.tipGivenCents > 0 ? ` · includes ${formatCents(r.tipGivenCents)} tip` : \"\"");
    expect(page).toContain("setupFeeReceiptNote(r.job, r.refundedCents, r.adminRefunded)");
  });
});
