/**
 * The data behind the signed-in job page (/jobs/:id, boards 15, 42, 168, 169).
 *
 * TWO READS, IN ORDER, NO NEW DATA MODEL:
 *   1. `jobs` itself. RLS hands a member the row only when they are a party
 *      (their own post, the hired Helpr, a direct-offer target, an admin), so
 *      a row here means "you are on this job" and it carries every status:
 *      accepted, in progress, done, cancelled.
 *   2. `open_jobs_browse` otherwise: the same authority the feed and the guest
 *      preview read, so a job a Helpr can browse resolves here too. It only
 *      holds open, paid jobs, which is exactly what a non-party may see.
 * Neither read selects the street address for display: the page prints the
 * city only (no address before a hire, spec §1.6).
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { subscribeJobRealtime } from "@/lib/jobRealtimeBus";
import { subscribeUserRealtime } from "@/lib/userRealtimeBus";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { readJobsAheadOfDb } from "@/lib/jobColumns";
import { takeJobPagePrefetch } from "@/lib/jobPageTake";
import { getCityState } from "@/lib/locationUtils";
import { queryKeys } from "@/lib/queryKeys";
import { reviewWindowOpen } from "@/lib/reviewWindow";
import { fetchClosedJobLabels, type ClosedJobLabel } from "@/lib/closedJobLabels";
import { withConfirmDue } from "@/hooks/useConfirmDeadlines";
import { closedCardLabel } from "@/pages/jobs/appliedJobCard/appliedJobCardHelpers";

export interface JobPageRow {
  id: string;
  title: string;
  description: string | null;
  category: string;
  budget: number;
  date_needed: string | null;
  start_time: string | null;
  is_flexible_schedule: boolean | null;
  /** Q2408: last day of an "Any time this week" window. */
  date_window_end?: string | null;
  location: string | null;
  customer_id: string | null;
  helper_id: string | null;
  status: string | null;
  payment_status: string | null;
  urgent_fee: number | null;
  helpers_needed: number | null;
  is_group_job: boolean | null;
  /** JOB-134: free crew spots (open_jobs_browse); a crew job underway with one takes applications. */
  crew_spots_open?: number | null;
  /** FTU-0359: the browse row's listing close, credential gate and urgent flag (the page's extra facts). */
  expires_at?: string | null;
  credential_tier?: number | null;
  is_urgent?: boolean | null;
  photos: string[] | null;
  /** The poster's scope video (A2-B6): a public job-photos URL, or null. */
  scope_video_url?: string | null;
  helper_fee_flat_cents: number | null;
  helper_fee_percent: number | null;
  poster_fee_flat_cents: number | null;
  /** The parties' lifecycle stamps, for the one tracker (jobProgress); absent on the public browse read. */
  helper_confirmed_at?: string | null;
  helper_dayof_confirmed_at?: string | null;
  poster_confirmed_at?: string | null;
  helper_on_the_way_at?: string | null;
  /** The job's point (party read only): the poster's on-the-way map's destination (OnTheWayNow). */
  latitude?: number | null;
  longitude?: number | null;
  helper_arrived_at?: string | null;
  helper_arrival_verified_at?: string | null;
  poster_confirmed_arrival_at?: string | null;
  poster_confirmed_working_at?: string | null;
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
  /** When the job was done (stamped by the server); the Helpr Guarantee's 48-hour window starts here. */
  completed_at?: string | null;
  has_active_dispute?: boolean | null;
  dispute_deadline?: string | null;
  dispute_status?: string | null;
  /** Why and by whom it was cancelled, and the late-cancel fee (party read only): an auto-expired listing is never
   *  shown as cancelled (JA-23, isExpiredListing), and a cancelled job's Helpr is never told "You take home" (JA-24). */
  cancellation_reason?: string | null;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  cancellation_fee?: number | null;
  /** The poster's fix note and its deadline (party read only): the page says what to fix and by when (JA-31). */
  revision_note?: string | null;
  revision_deadline?: string | null;
  /** Q2668: when the fix was asked, when the Helpr marked it done (resolve_revision) and the poster's check-by time. */
  revision_requested_at?: string | null;
  revision_completed_at?: string | null;
  revision_acceptance_deadline?: string | null;
  /** Stamped by report_helper_no_show (Area 11 H3): the poster's cancelled line names the no-show. */
  no_show_reported_at?: string | null;
  /** The photo rule and the photos taken (party read only): the hired Helpr's line and button hang on them, as on
   *  the Working card (audit 2026-10-28 F1/F26: without them every arrived job read "Take the before photo"). */
  require_photo_proof?: boolean | null;
  proof_before_urls?: string[] | null;
  proof_after_urls?: string[] | null;
  /** When a released job's pay goes out (party read only): the poster's page says so (F32). */
  payout_scheduled_at?: string | null;
  /** A Repeats job's terms and its standing Helpr (party read only), for HiredSeriesSection (A2-C42). */
  parent_job_id?: string | null;
  recurrence_days?: number[] | null;
  recurrence_weeks?: number | null;
  recurrence_interval?: string | null;
  recurrence_end_date?: string | null;
  recurring_helper_id?: string | null;
  /** FTU-0398: the first visit's stamped fee and tax and the poster-fee percent (party read only), for one series
   *  visit's total: $300+ visits are paid by hand (seriesVisitTotal). */
  customer_fee_amount?: number | null;
  sales_tax_amount?: number | null;
  platform_fee_percent?: number | null;
  /** A pending direct offer on this job (party read only); whether it is to the viewer is useOfferedToMe's answer. */
  direct_offer_status?: string | null;
  /** When a pending direct offer runs out (party read only): the poster's line says until when (JA-49). */
  direct_offer_expires_at?: string | null;
  /** A Hire's offer: until when the Helpr may accept (Q2604, the poster's offer-out line). */
  response_deadline?: string | null;
  /** FTU-0381 (party read only): the stalled sweep's end for a job past midnight (posterFinishStuck). */
  estimated_hours?: number | null;
  /** FTU-1728 (party read only): when the Helpr was hired; a late hire gets an hour to confirm. */
  accepted_at?: string | null;
  /** JWO-03: the server's own confirm deadline (useConfirmDeadlines), once read. */
  confirm_due_at?: string | null;
  /** JOB-508 (party read only): when it was posted; the 24-hour crew approval covers only later posts. */
  created_at?: string | null;
}

const BASE_COLUMNS =
  "id, title, description, scope_video_url, category, budget, date_needed, start_time, is_flexible_schedule, date_window_end, location, customer_id, status, payment_status, urgent_fee, helpers_needed, is_group_job, photos, helper_fee_flat_cents, helper_fee_percent, recurrence_days, recurrence_weeks, recurrence_interval, recurrence_end_date, crew_spots_open, credential_tier, is_urgent";
const PARTY_COLUMNS =
  "id, title, description, scope_video_url, category, budget, date_needed, start_time, is_flexible_schedule, date_window_end, location, customer_id, status, payment_status, urgent_fee, helpers_needed, is_group_job, photos, helper_fee_flat_cents, helper_fee_percent, helper_id, poster_fee_flat_cents, helper_confirmed_at, helper_dayof_confirmed_at, poster_confirmed_at, helper_on_the_way_at, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, poster_confirmed_working_at, helper_completed_at, poster_completed_at, created_at, completed_at, direct_offer_expires_at, response_deadline, has_active_dispute, dispute_deadline, dispute_status, cancellation_reason, cancelled_by, cancelled_at, cancellation_fee, revision_note, revision_deadline, require_photo_proof, proof_before_urls, proof_after_urls, payout_scheduled_at, parent_job_id, recurrence_days, recurrence_weeks, recurrence_interval, recurrence_end_date, recurring_helper_id, customer_fee_amount, sales_tax_amount, platform_fee_percent, direct_offer_status, latitude, longitude, revision_requested_at, revision_completed_at, revision_acceptance_deadline, no_show_reported_at, estimated_hours, accepted_at";

function toRow(raw: Record<string, unknown>): JobPageRow {
  return {
    helper_id: null,
    helper_fee_percent: null,
    poster_fee_flat_cents: null,
    ...(raw as Partial<JobPageRow>),
    budget: Number(raw.budget ?? 0),
    urgent_fee: raw.urgent_fee == null ? null : Number(raw.urgent_fee),
  } as JobPageRow;
}

/** Postgres refusing the id as a uuid (`/jobs/abc`): no job can have that id. */
export const isNoSuchJobId = (e: unknown): boolean => (e as { code?: string } | null)?.code === "22P02";

/**
 * FTU-0327: the town of a job reached through get_jobs_for_my_applications (an application offer not yet accepted,
 * or a job that left Browse). The RPC already masks the address (mask_job_location); this keeps only "City, ST" on
 * top of that, so the page can say Where without ever holding a street. Nothing usable: null.
 */
export function appliedTown(location: unknown): string | null {
  if (typeof location !== "string" || !location.trim()) return null;
  const town = getCityState(location);
  return /\d/.test(town.split(",")[0] ?? "") ? null : town;
}

export async function fetchJobPage(id: string, userId?: string): Promise<{ job: JobPageRow; party: boolean } | null> {
  // SPQ-03: on a cold link the entry already asked both reads below, beside the page's code (src/boot/jobPagePrefetch.ts).
  const early = await takeJobPagePrefetch(id, userId);
  // Audit 11-10 W2 F270a: a non-uuid id made Postgres reject the `eq` (22P02), so the page said "couldn't load this
  // job, check your connection" with a Retry that can never work. No such job exists: the page says it isn't available.
  // The check reads the database's own verdict rather than a client-side uuid regex, so a test double (or any backend
  // that accepts the id) answers with the row.
  // JOB-146: the party read and the browse read run together, not one after the other. A stranger from a shared link
  // always misses the jobs read, so waiting for it before asking open_jobs_browse cost a whole round trip before the
  // Apply bar could show. The party row still wins when both answer; a browse failure only counts when no party row came.
  const [ownRes, browseRes] = await Promise.allSettled(early ? [
    Promise.resolve({ data: early.own, error: null }),
    Promise.resolve({ data: early.browse, error: null }),
  ] as const : [
    // Q2408: readJobsAheadOfDb, because PARTY_COLUMNS names date_window_end (20261104073000).
    readJobsAheadOfDb(PARTY_COLUMNS, (columns) => supabase.from("jobs").select(columns).eq("id", id).maybeSingle<Record<string, unknown>>()),
    // readJobsAheadOfDb: BASE_COLUMNS names helper_fee_percent, which the view gains in 20261025235701 (Q2400).
    // direct_offer_status (owner 11-20 review): the view admits a pending offeree, so the page must see "pending" here to
    // offer Accept / Decline; the fallback below is not reached for a funded offer.
    readJobsAheadOfDb(`${BASE_COLUMNS}, expires_at, direct_offer_status`, (columns) => supabase.from("open_jobs_browse").select(columns).eq("id", id).maybeSingle<Record<string, unknown>>(), { browseView: true }),
  ]);
  let own: Record<string, unknown> | null;
  try {
    if (ownRes.status === "rejected") throw ownRes.reason;
    own = unwrap<Record<string, unknown> | null>(ownRes.value);
  } catch (e) {
    if (isNoSuchJobId(e)) return null;
    throw e;
  }
  if (own) return { job: await withConfirmDue(toRow(own)), party: true };
  if (browseRes.status === "rejected") throw browseRes.reason;
  const browse = unwrap<Record<string, unknown> | null>(browseRes.value);
  if (browse && !(typeof browse.expires_at === "string" && new Date(browse.expires_at) <= new Date())) {
    return { job: toRow(browse), party: false };
  }
  // An APPLICANT whose job left Browse (filled, closed, expired, cancelled): their own application still
  // reaches it (audit 2026-10-21 #4: a Working card opened "This job isn't available"). The definer RPC hands
  // back only jobs the caller applied to; the page shows them as no longer available, never the address.
  const mine = unwrap(await supabase.rpc("get_jobs_for_my_applications")) as Record<string, unknown>[] | null;
  const applied = (mine ?? []).find((r) => r.id === id);
  if (applied) {
    // Only the browse-safe columns: never the street address or coordinates.
    const safe = Object.fromEntries(BASE_COLUMNS.split(",").map((c) => c.trim()).filter((c) => c !== "location").map((c) => [c, applied[c]]));
    // Q2595: the two columns that tell an expired listing from a cancelled one (isExpiredListing), already in the RPC's
    // row: an applicant of a listing that expired reads "expired before anyone was hired", never "cancelled".
    return { job: toRow({ ...safe, helper_id: applied.helper_id ?? null, helper_confirmed_at: applied.helper_confirmed_at ?? null, cancelled_by: applied.cancelled_by ?? null, cancellation_reason: applied.cancellation_reason ?? null, location: appliedTown(applied.location) }), party: false };
  }
  // A Helpr with a PENDING direct offer (owner 2026-11-20, 20261120205350): jobs no longer hands them the row (the street
  // address waits until they accept), so the page reads the masked offer, as the Working card does: the town, never the
  // street. direct_offer_status stays 'pending' so the page offers Accept / Decline (useOfferedToMe).
  const offers = unwrap(await supabase.rpc("get_my_pending_direct_offers").eq("id", id)) as Record<string, unknown>[] | null;
  const offered = (offers ?? []).find((r) => r.id === id);
  if (offered) {
    const safe = Object.fromEntries(BASE_COLUMNS.split(",").map((c) => c.trim()).filter((c) => c !== "location").map((c) => [c, offered[c]]));
    return { job: toRow({ ...safe, direct_offer_status: "pending", helper_id: null, helper_confirmed_at: null, location: typeof offered.location === "string" ? offered.location : null }), party: false };
  }
  return null;
}

/** The viewer's own application on this job (Helpr side), or null. */
export interface MyApplication {
  status: string;
  closed_reason: string | null;
  /** When it last changed: a cancel's time (Q2673). */
  updated_at?: string | null;
}
async function fetchMyApplication(jobId: string, userId: string): Promise<MyApplication | null> {
  const row = unwrap(
    await supabase.from("applications").select("status, closed_reason, updated_at").eq("job_id", jobId).eq("helper_id", userId).maybeSingle(),
  ) as MyApplication | null;
  return row ?? null;
}

/**
 * #33 (deep audit 11-22): a job the Helpr applied to but can no longer read (the poster cancelled it, it was filled).
 * jobs RLS and get_jobs_for_my_applications both hide it, so fetchJobPage answers null, while the Working card still
 * names it (get_closed_application_job_labels) and says why (closedCardLabel). The page reads the SAME two sources, so
 * the row and the page it opens say the same thing, never the generic "may have been filled, expired or taken down".
 */
export interface ClosedForMe { label: ClosedJobLabel | null; status: string }
async function fetchClosedForMe(jobId: string, userId: string): Promise<ClosedForMe | null> {
  const app = await fetchMyApplication(jobId, userId);
  if (!app) return null;
  const labels = await fetchClosedJobLabels(true);
  return { label: labels.get(jobId) ?? null, status: closedCardLabel(app) };
}

/** FTU-1757: the job can't be read because its poster has not paid yet, so it is not open, never "filled or taken down". */
async function fetchNotOpenYet(jobId: string): Promise<boolean> {
  const res = await supabase.rpc("job_not_open_yet", { p_job_id: jobId });
  if (isMissingRpcNamed(res.error, "job_not_open_yet")) return false;
  return unwrap(res) === true;
}

/**
 * Whether the viewer is on this crew job's roster (group_job_helpers). A crew job has no one `helper_id` (null), so
 * "hired" cannot be read from it: a member's own job page said "This job is no longer available" and printed the
 * city only (audit 2026-10-28 A2-B8). The member's own roster row is readable to them (RLS "Admins and job
 * participants can view group helpers"), and user_may_see_job_address already gives them the street.
 */
async function fetchOnCrew(jobId: string, userId: string): Promise<{ on: boolean; confirmed: boolean }> {
  // helper_confirmed_at: the member confirmed their spot, so their tracker never says "offered you this job" (JA-33).
  const row = unwrap(
    await supabase.from("group_job_helpers").select("id, helper_confirmed_at").eq("job_id", jobId).eq("helper_id", userId).maybeSingle(),
  ) as { id: string; helper_confirmed_at: string | null } | null;
  return { on: !!row, confirmed: !!row?.helper_confirmed_at };
}

/** Applicants on the poster's own job: everyone who applied, and those still waiting on a decision. */
/**
 * JA-27: a no-show report closes that Helpr's application (closed_reason 'no_show', report_helper_no_show) and puts
 * the job back up; that row is no applicant any more, and its close time is when the job was reposted.
 */
type ApplicantRow = { status: string; closed_reason?: string | null; updated_at?: string | null; helper_id?: string | null };
export type ApplicantCounts = { total: number; pending: number; noShowAt: string | null; noShowHelperId?: string | null; helprCancelled: { at: string; helperId: string | null } | null };

/**
 * Q2693 (audit 1102e row 2): the hired Helpr's cancel (helper_cancel_booking) closes their application (status
 * 'rejected', closed_reason 'helper_cancelled') and puts the job back up. That row is no applicant ("1 applicant" was the
 * Helpr who cancelled), and the latest one says who cancelled and when, for the poster's line.
 */
export function applicantCounts(rows: ApplicantRow[]): ApplicantCounts {
  const noShows = rows.filter((r) => r.closed_reason === "no_show");
  const noShowAt = noShows.map((r) => r.updated_at ?? "").filter(Boolean).sort().pop() ?? (noShows.length ? "" : null);
  const cancels = rows.filter((r) => r.closed_reason === "helper_cancelled" && r.status !== "pending");
  const last = [...cancels].sort((a, b) => (a.updated_at ?? "").localeCompare(b.updated_at ?? "")).pop() ?? null;
  const live = rows.filter((r) => r.closed_reason !== "no_show" && !cancels.includes(r));
  return {
    total: live.length,
    pending: live.filter((r) => r.status === "pending").length,
    noShowAt,
    // Area 11 H3: who didn't show (the latest no-show row), so the poster's cancelled line names them.
    noShowHelperId: [...noShows].sort((a, b) => (a.updated_at ?? "").localeCompare(b.updated_at ?? "")).pop()?.helper_id ?? null,
    helprCancelled: last ? { at: last.updated_at ?? "", helperId: last.helper_id ?? null } : null,
  };
}

async function fetchApplicantCounts(jobId: string): Promise<ApplicantCounts> {
  const rows = (unwrap(await supabase.from("applications").select("status, closed_reason, updated_at, helper_id").eq("job_id", jobId)) ?? []) as ApplicantRow[];
  return applicantCounts(rows);
}

/** The job's latest tracking status (Start working lives there, not on the jobs row), or null. RLS: the parties. */
async function fetchTrackingStatus(jobId: string): Promise<string | null> {
  const row = unwrap(
    await supabase.from("job_tracking").select("status").eq("job_id", jobId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ) as { status: string | null } | null;
  return row?.status ?? null;
}

/**
 * JOBS-18: this direct offer is to the viewer. offered_to_helper_id is not readable by a client, and a row can reach
 * the party read for other reasons, so the viewer's own offers list answers. Asked only when an offer is pending.
 * The same row carries instant_decline_until (CMP-4): an instant booking is a direct offer with a 2-hour decline window.
 * One read, one query key, for both hooks below.
 */
function myPendingOfferQuery(jobId: string | undefined, enabled: boolean) {
  return {
    queryKey: [...queryKeys.jobs.all, "page-offered-to-me", jobId ?? ""],
    queryFn: async () => {
      const rows = unwrap<Array<{ id: string; instant_decline_until: string | null }> | null>(
        await supabase.rpc("get_my_pending_direct_offers").eq("id", jobId!).select("id, instant_decline_until"),
      );
      return (rows ?? [])[0] ?? null;
    },
    enabled: enabled && !!jobId,
    staleTime: 30 * 1000,
  };
}

/**
 * JA-22 (Jobs audit 11-01): the hired Helpr owes a review of the poster on a finished, paid job (the Working card's own
 * owesReview: paid or paying out, a poster to review, the review window open, no review of theirs on this job yet).
 */
export function useOwesReview(job: JobPageRow | undefined, userId: string, enabled: boolean): { owes: boolean; refetch: () => void } {
  const may = enabled && !!job && job.helper_id === userId && !job.is_group_job && !!job.customer_id && job.status === "completed"
    && (job.payment_status === "released" || job.payment_status === "payout_pending") && reviewWindowOpen(job);
  const q = useQuery({
    queryKey: ["job-page", "my-review", job?.id, userId],
    queryFn: async () => unwrap(await supabase.from("reviews").select("job_id").eq("job_id", job!.id).eq("reviewer_id", userId).limit(1)),
    enabled: may,
  });
  return { owes: may && q.isSuccess && (q.data ?? []).length === 0, refetch: () => void q.refetch() };
}

export function useOfferedToMe(jobId: string | undefined, enabled: boolean): boolean {
  const q = useQuery(myPendingOfferQuery(jobId, enabled));
  return !!q.data;
}

/**
 * CMP-4: the viewer's instant booking on this job, or null. Once seen it is kept for this job while the page is open,
 * so the card's answer ("You're booked", "Booking declined") stays on screen after the offer row goes away.
 */
export function useMyInstantBooking(jobId: string | undefined, enabled: boolean): string | null {
  const q = useQuery(myPendingOfferQuery(jobId, enabled));
  const live = q.data?.instant_decline_until ?? null;
  const [seen, setSeen] = useState<{ jobId: string; until: string } | null>(null);
  useEffect(() => {
    if (live && jobId && (seen?.jobId !== jobId || seen.until !== live)) setSeen({ jobId, until: live });
  }, [live, jobId, seen]);
  return live ?? (seen && seen.jobId === jobId ? seen.until : null);
}

/**
 * JOB-008 (12-03): /jobs/:id is where share links, push taps and My Jobs land, so it counts a view too (the Browse
 * sheet's useJobDetailData does the same). Once per job and viewer, never the poster, fire-and-forget; the RPC is
 * idempotent (ON CONFLICT DO NOTHING).
 */
export function useRecordJobPageView(jobId: string | null, posterId: string | null, userId: string | undefined): void {
  useEffect(() => {
    if (!jobId || !userId || userId === posterId) return;
    void Promise.resolve(supabase.rpc("record_job_view", { p_job_id: jobId })).catch(() => {
      // Non-critical: a missed view count is not worth a message to the reader.
    });
  }, [jobId, posterId, userId]);
}

/** The page's own reads of this job (useJobPage's keys): what a live change refetches. */
const JOB_PAGE_LIVE_KEYS = ["page", "page-applicants", "page-my-application", "page-tracking", "page-on-crew"] as const;

/**
 * JOB-208 (audit 12-03): the page follows the job live, as the lists do. The job row and its tracking come on the
 * job's shared channel (jobRealtimeBus, the one JobTracking already opens), and a poster's notices (a new applicant)
 * on the member's own channel; each refetches the page's reads of this job. The 30 s poll stays as the fallback.
 *
 * @public (useJobPage.liveInputs.test.tsx and the live-refresh tests call it directly)
 */
export function useJobPageLive(id: string | undefined, userId: string | undefined, loaded: boolean, isPoster: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!id || !userId || !loaded) return;
    const refetch = () => {
      void queryClient.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey;
          return k[0] === queryKeys.jobs.all[0] && (JOB_PAGE_LIVE_KEYS as readonly unknown[]).includes(k[1]) && k[2] === id;
        },
      });
    };
    const unsubs = [
      subscribeJobRealtime(id, "job", refetch, { onRecovered: refetch }),
      subscribeJobRealtime(id, "tracking", refetch, { onRecovered: refetch }),
      ...(isPoster ? [subscribeUserRealtime(userId, "notifications:insert", refetch, { onRecovered: refetch })] : []),
    ];
    return () => {
      for (const u of unsubs) u();
    };
  }, [id, userId, loaded, isPoster, queryClient]);
}

export function useJobPage(id: string | undefined, userId: string | undefined) {
  const job = useQuery({
    queryKey: [...queryKeys.jobs.all, "page", id ?? "", userId ?? ""],
    queryFn: () => fetchJobPage(id!, userId),
    enabled: !!id && !!userId,
    staleTime: 30 * 1000,
    // A job under way moves while its page is open (the Helpr's photos, Tester 6 10-30); this page has no live channel.
    refetchInterval: (query) => (query.state.data?.party && ["accepted", "in_progress", "revision_requested"].includes(query.state.data.job.status ?? "") ? 30_000 : false),
  });
  const isPoster = !!job.data && !!userId && job.data.job.customer_id === userId;
  const applicants = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-applicants", id ?? ""],
    queryFn: () => fetchApplicantCounts(id!),
    enabled: isPoster,
    staleTime: 30 * 1000,
  });
  const myApplication = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-my-application", id ?? "", userId ?? ""],
    queryFn: () => fetchMyApplication(id!, userId!),
    // JOB-146: alongside the job read, not after it (a poster's own job answers no application; isPoster turns it off
    // once the job is known), so the Apply bar does not wait a further round trip.
    enabled: !!id && !isPoster && !!userId,
    staleTime: 30 * 1000,
  });
  // The tracking row, for a job someone is hired on (the Working card's own progress input, helperProgress).
  const tracking = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-tracking", id ?? ""],
    queryFn: () => fetchTrackingStatus(id!),
    enabled: !!job.data?.party && !!job.data.job.helper_id,
    staleTime: 30 * 1000,
  });
  const onCrew = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-on-crew", id ?? "", userId ?? ""],
    queryFn: () => fetchOnCrew(id!, userId!),
    enabled: !!job.data && !isPoster && !!userId && job.data.job.is_group_job === true,
    staleTime: 30 * 1000,
  });
  const closedForMe = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-closed-for-me", id ?? "", userId ?? ""],
    queryFn: () => fetchClosedForMe(id!, userId!),
    enabled: job.data === null && !!id && !!userId,
    staleTime: 30 * 1000,
  });
  const notOpenYet = useQuery({
    queryKey: [...queryKeys.jobs.all, "page-not-open-yet", id ?? "", userId ?? ""],
    queryFn: () => fetchNotOpenYet(id!),
    enabled: job.data === null && !!id && !!userId,
    staleTime: 30 * 1000,
  });
  useRecordJobPageView(job.data?.job.id ?? null, job.data?.job.customer_id ?? null, userId);
  useJobPageLive(id, userId, !!job.data, isPoster);
  return { job, applicants, isPoster, myApplication, tracking, onCrew: onCrew.data?.on === true, crewConfirmed: onCrew.data?.confirmed === true, closedForMe, notOpenYet };
}
