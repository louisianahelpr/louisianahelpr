/**
 * JOB-594: the approval escalation rows printed raw keys ("payment escrow · job in_progress") and both stuck queues
 * said "Awaiting a human". They now use the shared labels and say "Needs you" / "Including reviewed".
 *
 * @mutate src/components/admin/AdminApprovalEscalations.tsx | {adminPaymentLabel(row.payment_status) \|\| "Payment unknown"} | payment {row.payment_status}
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const read = (f: string) => blankComments(readFileSync(f, "utf8"));
const FILES = ["src/components/admin/AdminStalledJobs.tsx", "src/components/admin/AdminApprovalEscalations.tsx"];

describe("JOB-594: stuck job rows in plain words", () => {
  it("no row prints the raw payment or job status key", () => {
    for (const f of FILES) {
      const src = read(f);
      expect(src.length, f).toBeGreaterThan(10000);
      expect(src, f).not.toMatch(/payment \{row\.payment_status/);
      expect(src, f).not.toMatch(/job \{row\.status/);
      expect(src, f).toMatch(/adminPaymentLabel\(row\.payment_status\)/);
      expect(src, f).toMatch(/jobStatusLabel\(row\.status\)/);
    }
  });
  it("the badge and pill say Needs you, never Awaiting a human", () => {
    for (const f of FILES) {
      const src = read(f);
      expect(src.length, f).toBeGreaterThan(10000);
      expect(src, f).not.toMatch(/Awaiting a human|Including resolved/);
      expect(src, f).toMatch(/pillLabel\("Needs you"/);
      expect(src, f).toMatch(/pillLabel\("Including reviewed"/);
    }
  });
});
