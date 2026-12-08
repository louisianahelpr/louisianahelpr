// Owner 10-31 ~18:30: "people shouldnt see on my profile that the job was
// cancelled." A listing auto-expire-jobs closed with no Helpr (status
// 'cancelled' + its fixed reason) is never shown as "Cancelled" and never
// counted as a cancellation. Only its poster sees it, as "Expired", with
// Repost. Every surface that names or counts a cancellation is held here:
//   - the profile's job list chip (JobsList)
//   - the profile's posted-cancelled count (useUserProfileData)
//   - the public stats RPC (get_public_profile_stats, newest definition;
//     behaviour proven in src/test/pglite/publicStatsExpiredIsNotCancelled.pglite.mjs)
//   - the poster's own Posted card line (posterStatusLine)
// AtAGlanceCard has no cancelled tile (deleted 2026-09-19), so it shows none.

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { EXPIRED_LISTING_REASON_PREFIX, NOT_AN_EXPIRED_LISTING_ANY_STATUS, NOT_AN_EXPIRED_LISTING_FILTER, isExpiredListing } from "@/lib/expiredListing";
import { JobsList } from "@/pages/user/JobsList";
import { helperStatusLine, posterStatusLine, EXPIRED_LISTING_DETAIL } from "@/components/job-card/jobStatusLine";
import { describeCancellation } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";
import type { AppliedApp, Job } from "@/components/job-card/activityConstants";
import type { ProfileJob } from "@/pages/user/types";
// F105: the poster's refund numbers come from one Receipts read (usePosterJobRefund); these cards render without it.
vi.mock("@/hooks/usePosterJobRefund", () => ({ usePosterJobRefund: () => null }));

const ROOT = join(__dirname, "..", "..");
// The exact words auto-expire-jobs writes, read from the function itself.
const SWEEP_SRC = readFileSync(join(ROOT, "supabase/functions/auto-expire-jobs/index.ts"), "utf8");
const SWEEP_REASON = /cancellation_reason:\s*"([^"]+)"/.exec(blankComments(SWEEP_SRC))?.[1] ?? "";

const POSTER = "poster-1";
const HELPR = "helpr-1";
const row = (over: Partial<ProfileJob>): ProfileJob => ({
  id: "j1", title: "Rake the yard", status: "cancelled", category: "yard_work", budget: 40,
  created_at: "2026-10-20T12:00:00Z", customer_id: POSTER, helper_id: null, cancellation_reason: null, ...over,
});

describe("the sweep's reason is the one the rule reads", () => {
  it("auto-expire-jobs writes a reason that starts with the prefix", () => {
    expect(SWEEP_REASON.length).toBeGreaterThan(10);
    expect(SWEEP_REASON.startsWith(EXPIRED_LISTING_REASON_PREFIX)).toBe(true);
  });

  it("isExpiredListing: only cancelled, unfilled, with the sweep's reason", () => {
    expect(isExpiredListing({ status: "cancelled", helper_id: null, cancellation_reason: SWEEP_REASON })).toBe(true);
    expect(isExpiredListing({ status: "cancelled", helper_id: null, cancellation_reason: null })).toBe(false);
    expect(isExpiredListing({ status: "cancelled", helper_id: HELPR, cancellation_reason: SWEEP_REASON })).toBe(false);
    expect(isExpiredListing({ status: "cancelled", helper_id: null, cancellation_reason: "Plans changed" })).toBe(false);
    expect(isExpiredListing({ status: "open", helper_id: null, cancellation_reason: SWEEP_REASON })).toBe(false);
  });

  it("a poster who cancels and TYPES the sweep's reason is still a cancellation (cancelled_by is set)", () => {
    expect(isExpiredListing({ status: "cancelled", helper_id: null, cancelled_by: POSTER, cancellation_reason: SWEEP_REASON })).toBe(false);
    expect(isExpiredListing({ status: "cancelled", helper_id: null, cancelled_by: null, cancellation_reason: SWEEP_REASON })).toBe(true);
  });
});

describe("profile job list (JobsList)", () => {
  it("the poster sees an expired listing as Expired, with Repost, never Cancelled", () => {
    render(
      <MemoryRouter>
        <JobsList jobs={[row({ cancellation_reason: SWEEP_REASON })]} variant="posted" knownCount={1} viewerId={POSTER} isOwnProfile />
      </MemoryRouter>,
    );
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.queryByText("Cancelled")).toBeNull();
    expect(screen.getByRole("link", { name: "Repost" }).getAttribute("href")).toBe("/post-job?rebook=j1");
  });

  it("a real cancellation still says Cancelled (can fail)", () => {
    render(<JobsList jobs={[row({ cancellation_reason: "Plans changed" })]} variant="posted" knownCount={1} viewerId={POSTER} isOwnProfile />);
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.queryByText("Expired")).toBeNull();
  });

  it("a typed 'Job listing expired' reason on a poster's own cancel still says Cancelled", () => {
    render(<JobsList jobs={[row({ cancellation_reason: SWEEP_REASON, cancelled_by: POSTER })]} variant="posted" knownCount={1} viewerId={POSTER} isOwnProfile />);
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.queryByText("Expired")).toBeNull();
  });

  it("nobody else is shown the expired listing at all", () => {
    render(<JobsList jobs={[row({ cancellation_reason: SWEEP_REASON })]} variant="posted" knownCount={1} viewerId="someone-else" />);
    expect(screen.queryByText("Expired")).toBeNull();
    expect(screen.queryByText("Cancelled")).toBeNull();
    expect(screen.queryByText("Rake the yard")).toBeNull();
  });
});

describe("profile counts (useUserProfileData)", () => {
  const src = blankComments(readFileSync(join(ROOT, "src/pages/user/useUserProfileData.ts"), "utf8"));

  it("the profile sends no posted-cancelled count any more (Q946: nothing displayed it)", () => {
    // It used to leave out unfilled expired listings; on 2026-11-04 it went altogether, with the worked
    // counts, because no screen read it. Planting it back is the regression this catches.
    const q = /supabase\.from\("jobs"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("customer_id", userId!\)\.eq\("status", "cancelled"\)/.exec(src);
    expect(q).toBeNull();
    // Nor the two worked counts that went with it (worked_total, worked_cancelled).
    expect(src).not.toMatch(/\.select\("id", \{ count: "exact", head: true \}\)\.eq\("helper_id", userId!\)/);
  });

  it("the Jobs posted count leaves out unfilled expired listings too (nobody else hears it existed)", () => {
    const q = /supabase\.from\("jobs"\)\.select\("id", \{ count: "exact", head: true \}\)\.eq\("customer_id", userId!\)(\.[^\n]*)/.exec(src);
    expect(q).not.toBeNull();
    expect(q![1]).toMatch(/^\.or\(NOT_AN_EXPIRED_LISTING_ANY_STATUS\)(,|$)/);
    expect(NOT_AN_EXPIRED_LISTING_ANY_STATUS).toBe(`status.neq.cancelled,${NOT_AN_EXPIRED_LISTING_FILTER}`);
  });

  it("the job rows carry cancellation_reason so the list can tell them apart", () => {
    const selects = src.match(/select\("id, title, status, category, budget, created_at, customer_id, helper_id[^"]*"\)/g) ?? [];
    expect(selects.length).toBeGreaterThan(1);
    for (const s of selects) {
      expect(s).toContain("cancellation_reason");
      expect(s).toContain("cancelled_by");
    }
  });

  it("the filter keeps a hired job, a null reason and any other reason", () => {
    expect(NOT_AN_EXPIRED_LISTING_FILTER).toBe(
      `helper_id.not.is.null,cancelled_by.not.is.null,cancellation_reason.is.null,cancellation_reason.not.like."${EXPIRED_LISTING_REASON_PREFIX}*"`,
    );
  });
});

describe("public stats RPC (get_public_profile_stats, newest definition)", () => {
  it("cancelled_jobs leaves out an unfilled expired listing", () => {
    const defs = effectiveDefs(join(ROOT, "supabase", "migrations"));
    const key = [...defs.keys()].find((k) => k === "get_public_profile_stats" || k.startsWith("get_public_profile_stats("));
    expect(key).toBeTruthy();
    const body = blankSqlComments(defs.get(key!)!.stmt);
    const line = /COUNT\(\*\) FILTER \(WHERE j\.status = 'cancelled'([\s\S]*?)\)::integer AS cancelled_jobs/.exec(body);
    expect(line).not.toBeNull();
    expect(line![1].replace(/\s+/g, " ")).toContain(
      `AND NOT (j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE '${EXPIRED_LISTING_REASON_PREFIX}%')`,
    );
  });

  it("posted_jobs_total and jobs_total leave out an unfilled expired listing", () => {
    const defs = effectiveDefs(join(ROOT, "supabase", "migrations"));
    const key = [...defs.keys()].find((k) => k === "get_public_profile_stats" || k.startsWith("get_public_profile_stats("));
    const body = blankSqlComments(defs.get(key!)!.stmt).replace(/\s+/g, " ");
    const expired = `NOT (j.status = 'cancelled' AND j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE '${EXPIRED_LISTING_REASON_PREFIX}%')`;
    expect(body).toContain(`COUNT(*) FILTER (WHERE j.customer_id = t.user_id AND ${expired})::integer AS posted_total`);
    expect(body).toContain(`COUNT(*) FILTER (WHERE ${expired})::integer AS jobs_total`);
  });
});

describe("the poster's own Posted card line", () => {
  const job = (over: Partial<Job>) =>
    ({ id: "j1", status: "cancelled", helper_id: null, customer_id: POSTER, payment_status: "refunded", cancellation_reason: SWEEP_REASON, ...over }) as unknown as Job;

  it("an expired listing reads Expired, not Cancelled, and keeps the refund", () => {
    const line = posterStatusLine(job({}), 0);
    expect(line.eyebrow).toBe("Expired");
    expect(line.detail).toBe(EXPIRED_LISTING_DETAIL);
    const all = [line.eyebrow, line.detail, line.suffix].join(" ");
    expect(all).not.toMatch(/cancel/i);
    expect(line.suffix).toBe("Refund sent to your card");
  });

  it("a poster's own cancel with the sweep's words typed in still reads Cancelled", () => {
    const line = posterStatusLine(job({ cancelled_by: POSTER } as Partial<Job>), 0);
    expect(line.detail).toBe("Cancelled");
  });

  it("a real cancellation still reads Cancelled with its reason (can fail)", () => {
    const line = posterStatusLine(job({ cancellation_reason: "Plans changed" }), 0);
    expect(line.detail).toBe("Cancelled");
    expect(line.suffix).toContain("Plans changed");
  });
});

describe("the poster's expiry notice", () => {
  it("says the listing expired, never that it was cancelled", () => {
    const at = blankComments(SWEEP_SRC).indexOf("const autoCancelNotice = {");
    expect(at).toBeGreaterThan(0);
    const msg = /message: `([^`]*)`/.exec(blankComments(SWEEP_SRC).slice(at))?.[1] ?? "";
    expect(msg).toContain("expired");
    expect(msg).not.toMatch(/cancel/i);
  });
});

describe("an applicant to the expired listing", () => {
  const job = { id: "j1", status: "cancelled", helper_id: null, customer_id: POSTER, cancelled_by: null, payment_status: "refunded", cancellation_reason: SWEEP_REASON } as unknown as Job;

  it("the Applied card line reads Closed · No longer open, never Cancelled or Expired", () => {
    const line = helperStatusLine({ id: "a1", status: "pending", job } as unknown as AppliedApp);
    expect(line.id).toBe("cancelled");
    expect(line.eyebrow).toBe("Closed");
    expect(line.detail).toBe("No longer open");
    const all = [line.eyebrow, line.detail, line.suffix].join(" ");
    expect(all).not.toMatch(/cancel/i);
    expect(all).not.toMatch(/expire/i);
  });

  it("the closed card's who-closed-it line says No longer open, never Expired or Cancelled", () => {
    expect(describeCancellation(job, HELPR)).toBe("No longer open");
    expect(describeCancellation({ ...job, cancellation_reason: null }, HELPR)).toBe("Cancelled automatically");
  });
});

// @mutate src/components/job-card/jobStatusLine.ts |   const expired = id === "cancelled" && !!app.job && isExpiredListing(app.job); |   const expired = false;
// @mutate src/pages/jobs/appliedJobCard/appliedJobCardHelpers.ts | ? "No longer open" | ? "Expired before anyone was hired"
// @mutate src/components/job-card/jobStatusLine.ts |     eyebrow: expired ? inLang("cl.closed", APPLICANT_CLOSED_EYEBROW) : | eyebrow: expired ? "Expired" :
// @mutate supabase/functions/auto-expire-jobs/index.ts | expired: the scheduled time passed with no Helpr hired. | was automatically cancelled because the scheduled time passed.
// @mutate src/lib/expiredListing.ts |     !job.helper_id && |     true &&
// @mutate src/lib/expiredListing.ts |     !job.cancelled_by && |     true &&
// @mutate src/lib/expiredListing.ts | `helper_id.not.is.null,cancelled_by.not.is.null, | `helper_id.not.is.null,
// @mutate src/pages/user/useUserProfileData.ts | customer_id, helper_id, cancellation_reason, cancelled_by").eq("customer_id" | customer_id, helper_id, cancellation_reason").eq("customer_id"
// @mutate src/lib/expiredListing.ts |   return (\n    job.status === "cancelled" && |   return false && (\n    job.status === "cancelled" &&
// @mutate src/pages/user/JobsList.tsx |             {isExpiredListing(job) ? ( |             {false ? (
// @mutate src/pages/user/useUserProfileData.ts | .eq("customer_id", userId!).or(NOT_AN_EXPIRED_LISTING_ANY_STATUS) | .eq("customer_id", userId!)
// @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql |       COUNT(*) FILTER (WHERE j.customer_id = t.user_id\n        AND NOT |      COUNT(*) FILTER (WHERE j.customer_id = t.user_id\n        AND true OR NOT
// @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql |       COUNT(*) FILTER (WHERE NOT (j.status = 'cancelled' |      COUNT(*) FILTER (WHERE true OR NOT (j.status = 'cancelled'
// @mutate src/pages/user/JobsList.tsx |                 {job.customer_id === viewerId && ( |                 {false && (
// @mutate src/pages/user/useUserProfileData.ts |         supabase.rpc("get_user_last_active", { user_ids: [userId!] }), |         supabase.from("jobs").select("id", { count: "exact", head: true }).eq("customer_id", userId!).eq("status", "cancelled"),\n        supabase.rpc("get_user_last_active", { user_ids: [userId!] }),
// @mutate src/pages/user/useUserProfileData.ts |         supabase.rpc("get_user_last_active", { user_ids: [userId!] }), |         supabase.from("jobs").select("id", { count: "exact", head: true }).eq("helper_id", userId!),\n        supabase.rpc("get_user_last_active", { user_ids: [userId!] }),
// @mutate src/components/job-card/jobStatusLine.ts |   const expired = id === "cancelled" && isExpiredListing(job); |   const expired = false;
// @mutate src/components/job-card/jobStatusLine.ts |   const reason = isExpiredListing(job) ? null : sanitizeCancellationReason(job.cancellation_reason); |   const reason = sanitizeCancellationReason(job.cancellation_reason);
// @mutate supabase/migrations/20261208040000_declutter_reviews_badges_close_and_notify.sql |         AND NOT (j.helper_id IS NULL AND j.cancelled_by IS NULL AND COALESCE(j.cancellation_reason, '') LIKE 'Job listing expired%'))::integer AS cancelled_jobs | )::integer AS cancelled_jobs
