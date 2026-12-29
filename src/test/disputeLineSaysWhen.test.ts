/**
 * JA-30 (Jobs audit 2026-11-01): during a dispute the tracker line read "A real person at Helpr is looking at the
 * problem. The money stays held": no when, and the brand cut to "Helpr". It now says when they hear back (the
 * dispute's own deadline, after which Helpr support decides) and names the reviewer as "Helpr support" (#37, deep
 * audit 11-22: one name on every dispute surface), on both sides.
 *
 * W-NOWITHDRAW (walk 12-29): that deadline is the two people's own to settle it; the page said "an answer by" it while the
 * dispute sheet said our team only starts deciding then. Both say the same now.
 *
 * Q2600: the sentence is now the line's body (the title is "We're looking into it").
 *
 * @mutate src/components/tracker/jobProgressState.ts | const by = !Number.isNaN(decideMs) && decideMs > now ? whenDated(decideMs) : null; | const by = null;
 */
import { describe, expect, it } from "vitest";
import { jobProgress } from "@/components/tracker/jobProgressState";

const NOW = new Date("2032-10-20T15:00:00Z");
const job = {
  status: "disputed", helper_id: "h1", payment_status: "escrow", has_active_dispute: true,
  helper_completed_at: "2032-10-20T12:00:00Z", dispute_deadline: "2032-10-23T15:00:00Z",
};

describe("JA-30: the dispute line says when they hear back", () => {
  for (const viewer of ["poster", "helpr"] as const) {
    it(`${viewer}: the day and time they have to settle it, and who decides after`, () => {
      const p = jobProgress(job as never, { viewer, otherFirst: "Dana", now: NOW });
      expect(p.label).toBe("Dispute");
      // 2032-10-23 15:00Z is Sat 10:00 AM in Louisiana.
      expect(p.body).toMatch(/You both have until Sat, Oct 23 at 10:00 AM to settle it\. After that, our team decides\. The money stays held/);
    });
  }
  it("past the deadline it promises no time it can no longer keep", () => {
    const p = jobProgress({ ...job, dispute_deadline: "2032-10-19T15:00:00Z" } as never, { viewer: "poster", otherFirst: "Yusef", now: NOW });
    expect(p.body).not.toMatch(/until/);
    // #37 (deep audit 11-22): the reviewer has ONE name on every dispute surface, "Helpr support" (src/test/disputeNamesOneReviewer1122.test.ts).
    expect(p.body).toMatch(/Helpr support/);
  });
});
