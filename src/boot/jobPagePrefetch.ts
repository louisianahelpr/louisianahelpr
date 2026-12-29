/**
 * Start a member's job page read from the ENTRY (SPQ-03, audit 2026-12-28; the idea of declutterItemPrefetch.ts).
 *
 * /jobs/:id is where every job email and alert lands. Its row was asked for only once the page's code had downloaded and
 * run (loading H to 11 s on Slow 4G with a 4x slower processor, the job's words at 11.5 to 12 s). The entry asks the
 * SAME two reads fetchJobPage makes, with plain fetch, beside the download, and fetchJobPage takes the answer ONCE, for
 * this job and member, while fresh (src/lib/jobPageTake.ts). No usable session, any failure or an odd answer: nothing
 * is handed over and the page reads as before.
 *
 * NOTHING outside the entry's own chunks may import this file (see guestJobsPrefetch.ts), so the column lists are
 * COPIES; src/boot/jobPagePrefetch.test.ts holds them equal to useJobPage.ts.
 */
import { storedSession } from "./storedSession";

export const JOB_PAGE_PREFETCH_KEY = "__lhJobPagePrefetch";

const SHARED =
  "id, title, description, scope_video_url, category, budget, date_needed, start_time, is_flexible_schedule, date_window_end, location, customer_id, status, payment_status, urgent_fee, helpers_needed, is_group_job, photos, helper_fee_flat_cents, helper_fee_percent";
const REPEATS = "recurrence_days, recurrence_weeks, recurrence_interval, recurrence_end_date";
/** Copy of PARTY_COLUMNS (useJobPage.ts). */
export const PARTY_SELECT =
  `${SHARED}, helper_id, poster_fee_flat_cents, helper_confirmed_at, helper_dayof_confirmed_at, poster_confirmed_at, helper_on_the_way_at, helper_arrived_at, helper_arrival_verified_at, poster_confirmed_arrival_at, poster_confirmed_working_at, helper_completed_at, poster_completed_at, created_at, completed_at, direct_offer_expires_at, response_deadline, has_active_dispute, dispute_deadline, dispute_status, cancellation_reason, cancelled_by, cancelled_at, cancellation_fee, revision_note, revision_deadline, require_photo_proof, proof_before_urls, proof_after_urls, payout_scheduled_at, parent_job_id, ${REPEATS}, recurring_helper_id, customer_fee_amount, sales_tax_amount, platform_fee_percent, direct_offer_status, latitude, longitude, revision_requested_at, revision_completed_at, revision_acceptance_deadline, no_show_reported_at, estimated_hours, accepted_at`;
/** Copy of the browse read's columns (useJobPage.ts: BASE_COLUMNS, expires_at, direct_offer_status). */
export const BROWSE_SELECT = `${SHARED}, ${REPEATS}, crew_spots_open, credential_tier, is_urgent, expires_at, direct_offer_status`;

const JOB_PATH = /^\/jobs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;

/** The REST URLs supabase-js sends for fetchJobPage's two first reads (see the test). */
export function jobPageUrls(supabaseUrl: string, jobId: string): { own: string; browse: string } {
  const url = (table: string, select: string) => {
    const u = new URL(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/${table}`);
    u.searchParams.set("select", select.replace(/\s/g, ""));
    u.searchParams.set("id", `eq.${jobId}`);
    return u.toString();
  };
  return { own: url("jobs", PARTY_SELECT), browse: url("open_jobs_browse", BROWSE_SELECT) };
}

/** Called by the entry (through signedInPrefetch.ts). No-op unless this is a cold load of a job page by a member. */
export function startJobPagePrefetch(pathname: string): void {
  const jobId = JOB_PATH.exec(pathname)?.[1];
  if (!jobId || typeof fetch !== "function") return;
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
  const session = storedSession(Date.now() / 1000);
  if (!base || !key || !session) return;
  const headers = { apikey: key, Authorization: `Bearer ${session.token}`, Accept: "application/json" };
  // A failed prefetch is not an error: the page runs today's reads.
  const read = (url: string): Promise<unknown> => fetch(url, { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const urls = jobPageUrls(base, jobId);
  (window as unknown as Record<string, unknown>)[JOB_PAGE_PREFETCH_KEY] = {
    at: Date.now(), userId: session.userId, jobId, rows: Promise.all([read(urls.own), read(urls.browse)]),
  };
}
