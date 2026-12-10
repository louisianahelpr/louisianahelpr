// @mutate src/components/postjob/CheckoutStep.tsx | <CheckoutSummaryRow label={tr("postJob.co.jobBudget")} amount={formatPriceExact(budgetNum)} /> | <CheckoutSummaryRow label={tr("postJob.co.jobBudget")} amount={formatPriceExact(budgetNum)} />{"Your Helpr receives $1 of this"}
/**
 * Owner, 2026-09-24: "On payment break down remove your helpr earns… from this."
 * The poster's Payment breakdown lists what THEY pay (budget, fee, tax, total).
 * It no longer states what the Helpr receives, in any wording.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "../components/postjob/CheckoutStep.tsx"), "utf8");

describe("checkout Payment breakdown has no Helpr-pay line", () => {
  it("reads the real breakdown", () => {
    expect(src.length).toBeGreaterThan(10_000);
    // JOB-107 (Q4-68): the row's words come from the dictionary now ("Job budget" in English).
    expect(src).toContain('label={tr("postJob.co.jobBudget")}');
  });
  it("never says what the Helpr receives or earns", () => {
    expect(src.match(/Helprs? (receives?|earns?)\b[^\n]*\$/g) ?? []).toEqual([]);
    expect(src).not.toMatch(/helperTakeHomeDollars/);
  });
});
