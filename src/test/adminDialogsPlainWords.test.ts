/**
 * JOB-591: admin confirm dialogs named the internal table ("Logged to admin_audit_log") and Quick Release said it
 * released the whole escrowed budget "to <Helpr>", when the Helpr receives it less the Helpr fee.
 * @mutate src/components/admin/adminDisputes/quickReleaseCopy.ts | receives ${usd(takeHome)} after | receives ${usd(budget)} after
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { quickReleaseDescription } from "@/components/admin/adminDisputes/quickReleaseCopy";
import { helperTakeHomeDollars } from "@/lib/helperEarnings";
import { helperFeePercentOrLegacy } from "@/lib/legacyFeeFallback";
import { formatPriceExact } from "@/lib/format";
import type { DisputedJob } from "@/components/admin/adminDisputes/types";
import { blankComments } from "./helpers/blankNonCode";

const job = (over: Partial<DisputedJob> = {}): DisputedJob => ({
  id: "j1", title: "Fence", budget: 100, status: "disputed", dispute_reason: null, dispute_evidence_urls: [],
  disputed_at: null, disputed_by: null, customer_id: "p", helper_id: "h", stripe_payment_intent_id: "pi_1",
  helper_fee_percent: 10, ...over,
});
const usd = (n: number) => "$" + formatPriceExact(n);

describe("JOB-591: admin dialogs in plain words", () => {
  it("Quick Release states the Helpr's take-home and the fee (the same figure as helperTakeHomeDollars)", () => {
    const j = job();
    const takeHome = helperTakeHomeDollars(j, helperFeePercentOrLegacy(j.helper_fee_percent));
    expect(takeHome).toBeLessThan(100);
    const text = quickReleaseDescription(j, "Hal H.");
    expect(text).toContain("Hal H. receives " + usd(takeHome));
    expect(text).toContain(usd(100 - takeHome) + " Helpr fee");
    expect(text).not.toContain(usd(100) + " to Hal");
  });

  it("a crew job keeps the plain sentence (its money is split per member)", () => {
    const text = quickReleaseDescription(job({ is_group_job: true, helpers_needed: 3 }), "the crew");
    expect(text.startsWith("This releases the escrowed " + usd(100) + " to the crew and closes")).toBe(true);
  });

  it("no admin confirm dialog shows the table name admin_audit_log", () => {
    for (const f of ["src/components/admin/AdminPayoutBatches.tsx", "src/components/admin/adminPayoutBatches/DenyPayoutDialog.tsx", "src/components/admin/adminJobs/StatusOverrideDialog.tsx", "src/components/admin/adminJobs/RefundJobDialog.tsx"]) {
      expect(blankComments(readFileSync(f, "utf8")), f).not.toContain("admin_audit_log");
    }
  });
});
