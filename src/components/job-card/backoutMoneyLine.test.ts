/**
 * Board 144 (copy only): a Helpr's cancel tells the poster the payment is
 * still held, and only while it really is (payment_status 'escrow'), because
 * helper_cancel_booking reopens the job without touching the payment.
 *
 * @mutate src/components/job-card/BackoutBanner.tsx | if (kind !== "helper_cancelled" \|\| !moneyHeld) return null; | if (kind !== "helper_cancelled") return null;
 * @mutate src/components/job-card/BackoutBanner.tsx |   return fullRefund\n | return false\n
 * @mutate src/components/job-card/BackoutBanner.tsx | whoever you hire next, or cancel for a refund. | whoever you hire next.
 */
import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { backoutMoneyLine } from "@/components/job-card/BackoutBanner";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";

describe("board 144: the backout banner's money line", () => {
  it("shows only for a Helpr cancel on a still-held payment", () => {
    expect(backoutMoneyLine("helper_cancelled", true)).toMatch(/stays held/);
    // FTU-0404: the other way out, in the same line.
    expect(backoutMoneyLine("helper_cancelled", true)).toMatch(/or cancel for a refund/);
    expect(backoutMoneyLine("helper_cancelled", false)).toBeNull();
    expect(backoutMoneyLine("poster_cancelled", true)).toBeNull();
    expect(backoutMoneyLine("offer_declined", true)).toBeNull();
  });

  // JOB-408 (owner Q6 A): after a Helpr walks away past the start, the job carries the no-show marker and a cancel
  // with nobody new hired refunds every cent; the banner no longer says the payment waits for "whoever you hire next".
  it("a walk-away after the start says the full refund", () => {
    expect(backoutMoneyLine("helper_cancelled", true, true)).toMatch(/every cent back, fees included/);
    expect(backoutMoneyLine("helper_cancelled", true, true)).not.toMatch(/stays held/);
  });

  it("the premise holds: helper_cancel_booking's reopen leaves payment_status alone", () => {
    const def = effectiveDefs(join(process.cwd(), "supabase/migrations")).get("helper_cancel_booking");
    const fn = blankSqlComments(def?.stmt ?? "");
    expect(fn.length).toBeGreaterThan(1000);
    const reopen = /UPDATE public\.jobs\s+SET status = 'open',[\s\S]*?WHERE id = v_job\.id;/.exec(fn)?.[0] ?? "";
    expect(reopen).toContain("helper_id = NULL");
    expect(reopen).not.toMatch(/payment_status/);
  });
});
