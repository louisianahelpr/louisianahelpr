import { jobLocalDateISO } from "@/test/helpers/jobLocalDate";
import { describe, it, expect } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  useActivityFilters,
  APPLIED_STATUS_FILTERS,
  POSTED_STATUS_FILTERS,
  appliedActivityBucket,
  postedActivityBucket,
  workingChip,
} from "./activityFilters";
import { defaultStatusFilterFor } from "@/components/job-card/activityConstants";
import type { AppliedApp } from "@/components/job-card/activityConstants";

/**
 * Covers the "Active" bucket on the applied (My Jobs) tab.
 *
 * My Jobs used to default to "pending" — a single status — so a helper whose
 * applications had all been answered landed on an empty screen with their
 * whole history hidden behind a filter menu. Both tabs now default to the
 * "active" BUCKET instead, which is the distinction worth protecting: a bucket
 * spans several statuses, so it degrades gracefully as items settle.
 *
 * These are written against the real hook rather than the bucket helper alone,
 * because the bug that started all this was in the wiring (which filter the
 * page opens on and what it counts), not in the classification.
 */

const HELPER = "helper-1";

function app(over: Partial<AppliedApp> & { status: string; jobStatus?: string }): AppliedApp {
  const { jobStatus = "open", ...rest } = over;
  return {
    id: `app-${Math.abs(jobStatus.length * 7 + rest.status.length)}-${rest.status}-${jobStatus}`,
    job_id: `job-${rest.status}-${jobStatus}`,
    helper_id: HELPER,
    created_at: "2026-08-01T00:00:00Z",
    ...rest,
    job: {
      id: `job-${rest.status}-${jobStatus}`,
      title: "Mow the lawn",
      description: "Front and back",
      location: "Lafayette, LA",
      status: jobStatus,
      helper_confirmed_at: null,
      offered_to_helper_id: null,
      direct_offer_status: null,
    },
  } as unknown as AppliedApp;
}

function run(apps: AppliedApp[], statusFilter: string) {
  return renderHook(() =>
    useActivityFilters({
      postedJobs: [],
      appliedApps: apps,
      statusFilter,
      searchQuery: "",
      userId: HELPER,
    }),
  ).result.current;
}

describe("Activity — the Active bucket", () => {
  it("both tabs open on the same filter", () => {
    // My Jobs and My Posts lead with the same word. That word is now
    // "Needs you" rather than "Active" — see defaultStatusFilterFor — but the
    // invariant this guards is unchanged: the two tabs must not disagree.
    expect(defaultStatusFilterFor("applied")).toBe(defaultStatusFilterFor("posted"));
  });

  it("offers the default on both tabs' filter menus", () => {
    // A default that isn't in the menu would leave the user unable to get back
    // to it after changing the filter. Asserted against the default itself
    // rather than a hardcoded key, so renaming the buckets can never silently
    // strand the one the page opens on.
    const fallback = defaultStatusFilterFor("applied");
    expect(APPLIED_STATUS_FILTERS.map((f) => f.key)).toContain(fallback);
    expect(POSTED_STATUS_FILTERS.map((f) => f.key)).toContain(fallback);
  });

  // F107 (owner 11-09): Working's chips. Applied = not hired yet; Active = hired, not finished, not my move;
  // Completed = done; Needs you = the bucket; not picked = All only. Each row in exactly one chip, or none.
  it("F107: Applied, Active and Completed each hold their own rows, and not-picked ones are in none", () => {
    // Booked: hired, confirmed, the day still ahead.
    const booked = app({ status: "accepted", jobStatus: "accepted" });
    Object.assign(booked.job as object, { helper_confirmed_at: "2026-08-01T00:00:00Z", date_needed: "2099-01-01", helper_id: HELPER });
    const apps = [
      app({ status: "pending", jobStatus: "open" }),        // applied, awaiting
      booked,
      app({ status: "rejected", jobStatus: "open" }),        // not selected
      app({ status: "accepted", jobStatus: "completed" }),   // done
      app({ status: "pending", jobStatus: "cancelled" }),    // job pulled
    ];
    expect(run(apps, "applied").filteredAppliedApps.map((a) => a.status)).toEqual(["pending"]);
    expect(run(apps, "active").filteredAppliedApps.map((a) => a.job?.status)).toEqual(["accepted"]);
    expect(run(apps, "completed").filteredAppliedApps.map((a) => a.job?.status)).toEqual(["completed"]);
    const chips = apps.map(workingChip);
    expect(chips).toEqual(["applied", "active", null, "completed", null]);
    const { appliedCounts } = run(apps, "all");
    expect([appliedCounts.applied, appliedCounts.active, appliedCounts.completed]).toEqual([1, 1, 1]);
    expect(apps.length).toBeGreaterThan(4);
  });

  it("counts Active without stealing rows from the single-status counters", () => {
    // `active` overlaps pending/accepted/in_progress, so it is counted on its
    // own line rather than inside the else-if chain. If it ever joins that
    // chain, these single-status counts silently drop to zero.
    const apps = [
      app({ status: "pending", jobStatus: "open" }),
      app({ status: "accepted", jobStatus: "in_progress" }),
      app({ status: "rejected", jobStatus: "open" }),
    ];
    const { appliedCounts } = run(apps, "active");
    // F107: Active is the hired-and-not-finished chip now; the pending application is Applied, the job under way
    // today is Needs you.
    expect(appliedCounts.active).toBe(0);
    expect(appliedCounts.applied).toBe(1);
    expect(appliedCounts.pending).toBe(1);
    expect(appliedCounts.in_progress).toBe(1);
    expect(appliedCounts.not_selected).toBe(1);
    // "All" holds every row again (JOB-202 / FTU-0316, 12-03): no chip holds a
    // not-picked one, so leaving it out of All too (b7576a36) made it vanish.
    // It sits in All's collapsed foot row. So 3 applications, 3 in All.
    expect(appliedCounts.all).toBe(3);
  });

  it("goes empty when every application has settled — with the others still counted", () => {
    // Exactly the reported account: four applications, every underlying job
    // cancelled. Active is legitimately empty; there is deliberately no
    // fallback, so the empty state has to be the thing that points onward —
    // it reads the non-zero counts below.
    const apps = [
      app({ status: "pending", jobStatus: "cancelled" }),
      app({ status: "pending", jobStatus: "cancelled" }),
      app({ status: "accepted", jobStatus: "cancelled" }),
      app({ status: "rejected", jobStatus: "cancelled" }),
    ];
    const { filteredAppliedApps, appliedCounts } = run(apps, "active");
    expect(filteredAppliedApps).toHaveLength(0);
    expect(appliedCounts.active).toBe(0);
    expect(appliedCounts.not_selected).toBe(4);
  });

  // F260 (audit 11-10): the Working chip read "Needs you · 30" while All's NEEDS YOU header read 13. Every row the
  // Needs you chip counts is in the All list, so the header (All grouped by the same bucket) says the same number.
  // @mutate src/components/job-card/activityFilters.ts | (F260: what Needs you counts, All shows; it still does.)\n      else if (statusFilter === "all") statusMatch = true; | (F260)\n      else if (statusFilter === "all") statusMatch = bucketAppliedApp(a) !== "cancelled";
  // @mutate src/components/job-card/activityFilters.ts |       counts.all++; |       if (bucketAppliedApp(a) !== "cancelled") counts.all++;
  it("F260: what the Needs you chip counts, the All view shows (a back-out notice on a cancelled job)", () => {
    const backedOut = { ...app({ status: "accepted", jobStatus: "cancelled" }), id: "app-backout" } as AppliedApp;
    (backedOut.job as unknown as Record<string, unknown>).backout_notice = { at: "2026-11-09T12:00:00Z" };
    const apps = [backedOut, app({ status: "accepted", jobStatus: "in_progress" }), app({ status: "rejected", jobStatus: "cancelled" })];
    expect(appliedActivityBucket(backedOut)).toBe("needs_you");
    const { filteredAppliedApps, appliedCounts } = run(apps, "all");
    const inAll = filteredAppliedApps.filter((a) => appliedActivityBucket(a) === "needs_you").length;
    expect(inAll).toBe(appliedCounts.needs_you);
    expect(filteredAppliedApps.map((a) => a.id)).toContain("app-backout");
    expect(appliedCounts.all).toBe(filteredAppliedApps.length);
  });
});

describe("Activity — whose move is it", () => {
  // The four buckets have to be EXHAUSTIVE and MUTUALLY EXCLUSIVE — that is
  // what let the old catch-all "All" chip and the per-card status band both
  // come off. A state that lands in none of them is a job the user can no
  // longer find; a state that lands in two is a count that lies.
  it("puts an offer held for the helpr in Needs you", () => {
    expect(appliedActivityBucket(app({ status: "accepted", jobStatus: "accepted" }))).toBe("needs_you");
  });

  it("puts an application awaiting a decision in Waiting", () => {
    expect(appliedActivityBucket(app({ status: "pending", jobStatus: "open" }))).toBe("waiting");
  });

  // Owner, 2026-10-08 (Q1574): once the job starts it is back in Needs You.
  it("puts work underway in Needs you", () => {
    expect(appliedActivityBucket(app({ status: "accepted", jobStatus: "in_progress" }))).toBe("needs_you");
  });

  it("puts a dispute in Needs you — the card carries Respond to dispute", () => {
    expect(appliedActivityBucket(app({ status: "accepted", jobStatus: "disputed" }))).toBe("needs_you");
  });

  it("puts submitted-but-unapproved work in Waiting — the ball is with the poster", () => {
    const a = app({ status: "accepted", jobStatus: "in_progress" });
    (a.job as { helper_completed_at?: string | null }).helper_completed_at = "2026-08-01T00:00:00Z";
    (a.job as { poster_completed_at?: string | null }).poster_completed_at = null;
    expect(appliedActivityBucket(a)).toBe("waiting");
  });

  it("puts a completed job in Done and a rejection in its own Cancelled bucket", () => {
    // Cancelled is a separate terminal bucket from Done (product direction,
    // 2026-08-30) — a rejection/cancellation did not "finish" the way a
    // completed job did, so it no longer folds into the same tab.
    expect(appliedActivityBucket(app({ status: "rejected", jobStatus: "open" }))).toBe("cancelled");
    expect(appliedActivityBucket(app({ status: "accepted", jobStatus: "completed" }))).toBe("done");
  });

  it("puts an application whose job row never arrived in Cancelled, not Waiting", () => {
    // REGRESSION (found 2026-09-05, live in prod: 15 rows across 10 helpers).
    // `get_jobs_for_my_applications` hands a helper a job only when
    // customer_id = me, helper_id = me, status = 'open', or they are on the
    // group roster. A job CANCELLED BEFORE ANYONE WAS HIRED matches none of
    // them, so `app.job` is null — and a null job used to fall through every
    // branch to the "Applied, awaiting their decision" default and sit in
    // Waiting forever, inflating that tab's count with rows the card itself
    // was already rendering as "Job no longer available".
    //
    // `status: "pending"` is the point: the application really is still
    // pending in the database, and deliberately stays that way. The bucket,
    // not the row, is what had to learn that a vanished job is a dead end.
    const orphaned = app({ status: "pending", jobStatus: "open" });
    (orphaned as { job?: unknown }).job = null;
    expect(appliedActivityBucket(orphaned)).toBe("cancelled");

    const undef = app({ status: "pending", jobStatus: "open" });
    (undef as { job?: unknown }).job = undefined;
    expect(appliedActivityBucket(undef)).toBe("cancelled");
  });

  it("separates an open job WITH applicants from one without", () => {
    // The distinction the whole `applicantCount` argument exists for: a queue
    // of people waiting on a reply is the poster's move, an empty one is not.
    expect(postedActivityBucket({ status: "open" }, 3)).toBe("needs_you");
    expect(postedActivityBucket({ status: "open" }, 0)).toBe("waiting");
  });

  it("moves an open listing out of Waiting the instant expires_at passes, not at midnight", () => {
    // OPEN.md "An expired listing sits under Waiting until midnight".
    const now = new Date("2026-09-12T15:00:00Z");
    const iso = (s: number) => new Date(now.getTime() + s * 1000).toISOString();
    const today = "2099-01-01"; // day not gone: isolates the expiry rule
    expect(postedActivityBucket({ status: "open", date_needed: today, expires_at: iso(1) }, 0, now)).toBe("waiting");
    expect(postedActivityBucket({ status: "open", date_needed: today, expires_at: iso(0) }, 0, now)).toBe("needs_you");
    expect(postedActivityBucket({ status: "open", date_needed: today, expires_at: iso(-1) }, 0, now)).toBe("needs_you");
    expect(postedActivityBucket({ status: "open", date_needed: today, expires_at: null }, 0, now)).toBe("waiting");
  });

  it("puts submitted-but-unapproved work in Needs you, not Scheduled", () => {
    // The exact case the owner reported: the helpr finished, the job still
    // reads `in_progress`-ish, and the poster has a decision in front of them.
    expect(
      postedActivityBucket({
        status: "in_progress",
        helper_completed_at: "2026-08-01T00:00:00Z",
        poster_completed_at: null,
      }),
    ).toBe("needs_you");
  });

  it("never leaves a past-due job in Scheduled", () => {
    // THE OWNER'S REPORT (2026-08-31): "These jobs were posted for Aug 27 still
    // marked under scheduled?" Twelve prod jobs were `in_progress` with
    // date_needed 1-4 days in the past and all twelve sat under Scheduled —
    // the one bucket that means "agreed and upcoming".
    //
    // Dates are built in the PLATFORM's zone, the same way jobDate.test.ts
    // does it, so the assertion does not flip with the runner's timezone.
    // Calendar days in Central (jobLocalDateISO), never now + n x 24 h: that is the same day for the first hour of
    // the fall-back Sunday (2026-11-01, red on CI at 00:15 CDT).
    const fmt = (offsetDays: number) => jobLocalDateISO(offsetDays);

    // Underway, day gone, nobody finished it — the poster's move.
    expect(postedActivityBucket({ status: "in_progress", date_needed: fmt(-4) })).toBe("needs_you");
    // Booked and confirmed but the day passed without it ever starting.
    expect(
      postedActivityBucket({ status: "accepted", helper_confirmed_at: "2026-08-01T00:00:00Z", date_needed: fmt(-1) }),
    ).toBe("needs_you");
    // Still open, day gone, nobody applied — also the poster's move, where it
    // used to read as "waiting" for applicants who can no longer come.
    expect(postedActivityBucket({ status: "open", date_needed: fmt(-2) }, 0)).toBe("needs_you");

    // DAY granularity, not minute: today is never OVERDUE, however late it is.
    // But it is LIVE — and since the owner's 2026-09-19 reorder put Scheduled
    // below Waiting, a job happening today cannot sit in the calmer of the two
    // buckets. Today lands in Needs You (see `jobIsLive`); Scheduled now means
    // strictly "agreed, and still ahead of you". This assertion read
    // "scheduled" until that reorder.
    expect(postedActivityBucket({ status: "in_progress", date_needed: fmt(0) })).toBe("needs_you");
    // Started is never Scheduled (Q1574). Whose move it is follows the card (lead 10-31): a job started early by
    // the clock with its start still ahead and nobody checked in owes the poster nothing yet, so it is Waiting.
    expect(postedActivityBucket({ status: "in_progress", date_needed: fmt(1) })).toBe("waiting");

    // Terminal states are unaffected — there is nothing left to chase.
    expect(postedActivityBucket({ status: "completed", date_needed: fmt(-9) })).toBe("done");
    expect(postedActivityBucket({ status: "cancelled", date_needed: fmt(-9) })).toBe("cancelled");

    // And the helper side agrees, so one job never reads Scheduled to one
    // party and overdue to the other...
    expect(
      appliedActivityBucket({
        status: "accepted",
        job: { status: "in_progress", date_needed: fmt(-3) },
      } as never),
    ).toBe("needs_you");
    // ...except where the helpr has already submitted: that is the poster's
    // move, and asking the helpr for a second thing they cannot give is wrong.
    expect(
      appliedActivityBucket({
        status: "accepted",
        job: {
          status: "in_progress",
          date_needed: fmt(-3),
          helper_completed_at: "2026-08-01T00:00:00Z",
          poster_completed_at: null,
        },
      } as never),
    ).toBe("waiting");
  });

  it("puts a booking the helpr hasn't confirmed in Waiting", () => {
    expect(postedActivityBucket({ status: "accepted", helper_confirmed_at: null })).toBe("waiting");
    expect(postedActivityBucket({ status: "accepted", helper_confirmed_at: "2026-08-01T00:00:00Z" })).toBe("scheduled");
  });

  it("puts Completed in Done and Cancelled in its own bucket", () => {
    expect(postedActivityBucket({ status: "completed" })).toBe("done");
    expect(postedActivityBucket({ status: "cancelled" })).toBe("cancelled");
  });

  it("releases a job from Needs you once a revision sends the work back", () => {
    // THE BUCKET-JUMPING BUG (owner, 2026-08-28: "My post jumps a lot between
    // needs you and scheduled").
    //
    // `helper_completed_at` is deliberately NOT cleared when the poster asks
    // for changes — it is a record of what happened, and JobTracking makes the
    // same allowance in the progress tracker. But the bucket read the bare
    // stamp as "a submission is waiting on me", so once a revision round-trip
    // finished the job was pinned to Needs you forever, and any write that
    // arrived without the field flipped it to Scheduled and back.
    const submitted = "2026-08-01T00:00:00Z";
    const sentBack = "2026-08-02T00:00:00Z";
    const resubmitted = "2026-08-03T00:00:00Z";

    // Work is back with the helpr: nothing is on the poster's desk.
    expect(
      postedActivityBucket({
        status: "in_progress",
        helper_completed_at: submitted,
        revision_requested_at: sentBack,
        poster_completed_at: null,
      }),
    ).toBe("scheduled");

    // Re-submitted AFTER the revision — the poster owes a decision again.
    expect(
      postedActivityBucket({
        status: "in_progress",
        helper_completed_at: resubmitted,
        revision_requested_at: sentBack,
        poster_completed_at: null,
      }),
    ).toBe("needs_you");

    // While the Helpr is making the fix it is theirs, as the card's line says (W-FIXNEEDS); once sent, the poster's.
    expect(
      postedActivityBucket({
        status: "revision_requested",
        helper_completed_at: submitted,
        revision_requested_at: sentBack,
      }),
    ).toBe("waiting");
    expect(
      postedActivityBucket({
        status: "revision_requested",
        helper_completed_at: submitted,
        revision_requested_at: sentBack,
        revision_completed_at: resubmitted,
      } as Parameters<typeof postedActivityBucket>[0]),
    ).toBe("needs_you");

    // A job that never had a revision is unchanged by any of this.
    expect(
      postedActivityBucket({
        status: "in_progress",
        helper_completed_at: submitted,
        poster_completed_at: null,
      }),
    ).toBe("needs_you");

    // An unparseable stamp falls through to the old behaviour — ask for a
    // look rather than silently hide submitted work.
    expect(
      postedActivityBucket({
        status: "in_progress",
        helper_completed_at: submitted,
        revision_requested_at: "not a date",
        poster_completed_at: null,
      }),
    ).toBe("needs_you");
  });

  it("counts only applications still awaiting a decision", () => {
    // The second half of the jumping report. The count fed here used to be
    // EVERY application ever filed, so an open job whose applicants had all
    // been declined kept insisting it needed the poster — a decision they had
    // already made. The caller now passes the pending-only count; this pins
    // the contract that the argument means "awaiting me", not "ever applied".
    expect(postedActivityBucket({ status: "open" }, 2)).toBe("needs_you");
    expect(postedActivityBucket({ status: "open" }, 0)).toBe("waiting");
  });
});

// ── VACUITY ─────────────────────────────────────────────────────────────────
// PROVEN RED 2026-09-21. Making `jobIsOverdue` answer false unconditionally —
// the state the owner reported on 2026-08-31, twelve prod jobs dated Aug 27
// still filed under "Scheduled" — turns "never leaves a past-due job in
// Scheduled" red. It is the predicate that decides whose move an abandoned job
// is, on both the poster and the helper side.
// BLIND TO: the chip row and the counts as RENDERED. These drive the pure
// bucketers and the hook's memos, never the Activity page.
// @mutate src/components/job-card/activityFilters.ts |   if (!isPastDue(j.date_needed)) return false; |   return false;
