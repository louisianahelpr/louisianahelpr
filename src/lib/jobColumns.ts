import type { Database } from "@/integrations/supabase/types";

/**
 * The columns of `public.jobs` a signed-in client may SELECT.
 *
 * WHY THIS LIST EXISTS. `jobs.offered_to_helper_id` (who a direct offer went
 * to) is the poster's and the offered Helpr's business only (owner decision
 * 2026-09-14). RLS is row-level, so migration 20260915045110 withholds that one
 * column with a column privilege: authenticated's table-level SELECT is gone
 * and every OTHER column is granted back by `sync_jobs_select_grants()`.
 *
 * The consequence for this app: `supabase.from("jobs").select("*")` expands to
 * every column, the private one included, and is refused (42501) for the whole
 * query. So a read that wants "the whole row" selects THIS list instead, and
 * the poster / the offered Helpr get the offeree through
 * `fetchJobOfferTargets()` (src/lib/jobOfferTargets.ts).
 *
 * The list is the jobs Row of the generated types minus JOB_PRIVATE_COLUMNS;
 * src/test/offeredHelperPrivacy.test.ts fails when the two drift (a types.ts
 * regen that adds a column must add it here).
 */
export const JOB_PRIVATE_COLUMNS = ["offered_to_helper_id"] as const;

export const JOB_READABLE_COLUMN_LIST = [
  "accepted_at",
  "boost_auto_extended",
  "boost_expires_at",
  "boosted_at",
  "budget",
  "business_id",
  "cancellation_fee",
  "cancellation_fee_status",
  "cancellation_reason",
  "cancelled_at",
  "cancelled_by",
  "category",
  "chargeback_evidence_due_by",
  "client_request_id",
  "commission_tax_amount",
  "completed_at",
  "created_at",
  "credential_tier",
  "customer_fee_amount",
  "customer_id",
  "date_needed",
  "dayof_confirm_reminder_sent_at",
  "dayof_unanswered_poster_alert_sent_at",
  "department",
  "description",
  "direct_offer_expires_at",
  "direct_offer_status",
  "dispute_deadline",
  "dispute_evidence_urls",
  "dispute_helper_response",
  "dispute_reason",
  "dispute_resolved_at",
  "dispute_status",
  "disputed_at",
  "disputed_by",
  "estimated_hours",
  "expires_at",
  "expiring_notif_sent",
  "expiring_final_notif_sent",
  "flag_reasons",
  "has_active_dispute",
  "helper_arrival_verified_at",
  "helper_arrival_near_miss_at",
  "helper_arrival_near_miss_ft",
  "helper_arrived_at",
  "helper_completed_at",
  "helper_confirmed_at",
  "helper_dayof_confirmed_at",
  // The jobs flat-fee stamp (roadmap F3, 20261015023908; live since
  // 2026-10-15). In the shared list, not JOB_COLUMNS_AHEAD_OF_DB, so every
  // whole-row read that carries helper_fee_percent carries the stamp with it:
  // without it a flat job is priced on the viewer's tier (Q1839).
  "helper_fee_flat_cents",
  "helper_fee_percent",
  "helper_id",
  "helper_on_the_way_at",
  "helpers_needed",
  "id",
  "instant_booked_at",
  "instant_decline_until",
  "is_auto_created",
  "is_flexible_schedule",
  "is_group_job",
  "is_recurring",
  "is_seed",
  "is_urgent",
  "late_cancellation",
  "latitude",
  "location",
  "longitude",
  "no_show_alert_sent_at",
  "no_show_reported_at",
  "parent_job_id",
  "parish",
  "payment_confirm_notif_sent",
  "payment_status",
  "payout_scheduled_at",
  "photos",
  "platform_fee_amount",
  "platform_fee_percent",
  "poster_completed_at",
  "poster_confirmed_arrival_at",
  "poster_confirmed_at",
  "poster_confirmed_working_at",
  // The jobs poster-fee stamp (owner 2026-10-18, 20261017230824; measured
  // live on prod 2026-10-18: column present, authenticated SELECT granted).
  // Beside helper_fee_flat_cents so a whole-row read carries both stamps.
  "poster_fee_flat_cents",
  "pricing_mode",
  "proof_after_urls",
  "proof_before_urls",
  "protection_fee",
  "recurrence_days",
  "recurrence_end_date",
  "recurrence_interval",
  "recurrence_weeks",
  "recurring_helper_id",
  "release_last_chance_notif_sent_at",
  "removal_reason",
  "removed_at",
  "removed_by",
  "require_photo_proof",
  "requires_w9",
  "response_deadline",
  "review_reminder_sent",
  "revision_acceptance_deadline",
  "revision_completed_at",
  "revision_count",
  "revision_deadline",
  "revision_note",
  "revision_requested_at",
  "sales_tax_amount",
  "sales_tax_rate",
  "scope_video_url",
  "special_requirements",
  "start_reminder_sent_at",
  "start_time",
  "status",
  "stripe_payment_intent_id",
  "stripe_session_id",
  "title",
  "updated_at",
  "urgent_fee",
  "zip_code",
] as const;

/**
 * Readable jobs columns that are NOT in JOB_READABLE_COLUMN_LIST on purpose:
 * the recurring-series state, read by `fetchJobSeriesState()`
 * (src/lib/jobSeriesState.ts) as a separate, non-fatal enrichment.
 *
 * WHY SEPARATE (deploy order, money/authz review 2026-09-25). A push to main
 * ships the web app (prod-deploy) and the migrations (db-deploy) in parallel.
 * A column in JOB_READABLE_COLUMN_LIST that the web app selects before
 * db-deploy has added it 42703s EVERY read that uses the list (Activity,
 * profile tabs, admin, data export), not just the series cards. Read on its
 * own, a missing column degrades to "no series state" for a few minutes.
 * src/test/offeredHelperPrivacy.test.ts counts these as covered.
 */
export const JOB_SERIES_STATE_COLUMNS = ["series_ended_on", "series_split_ok", "series_ban_cancelled_at"] as const;

/**
 * Readable jobs columns a NEWER migration adds (Q1461: the poster's
 * "Materials I'll provide" note, 20261006204113). Same deploy-order hazard as
 * JOB_SERIES_STATE_COLUMNS: they are NOT in JOB_READABLE_COLUMN_LIST, and a
 * read that wants one names it explicitly and goes through
 * `readJobsAheadOfDb`, which retries once without them on 42703 / PGRST204.
 * Read that way, the note is simply absent until db-deploy lands.
 * src/test/offeredHelperPrivacy.test.ts counts these as covered.
 */
// onboarding_fee_amount: the setup fee a first job kept (Q1346, 20261012171259).
// helper_fee_flat_cents moved into JOB_READABLE_COLUMN_LIST once it was live
// (Q1839, measured on prod 2026-10-17).
// poster_fee_flat_cents moved into JOB_READABLE_COLUMN_LIST once it was live
// (owner 2026-10-18; measured on prod 2026-10-18).
// last_edit_notice_at: server-owned hour of the last open-job edit notice (board 66/172 s4, 20261021111723).
// Listed for coverage only; no client reads it.
// tax_kind: the poster's taxed-kind answer (Q2083, owner Option 1, 20261102152453). Written at
// posting; read by the server (create-payment, the recurring charge). Listed for coverage.
// poster_marked_done_at: a cancelled job filed under the poster's Done list (owner 2026-10-25, 20261025211357).
// date_window_end: the last day of an "Any time this week" window (Q2408, 20261104073000). Moves into
// JOB_READABLE_COLUMN_LIST once it is live on prod.
// quote_unhireable_cancelled_at: server-owned stamp on a paid quote job cancelled because its quoter can never be
// hired (20261209211846); void-cancelled-payments reads it to refund in full. Listed for coverage only; no client reads
// it, and naming it in a client select before db-deploy adds it would fail the whole read (42703).
// job_photos_ok_at: when the customer said this job's photos may show (PRO-01, 20261228061016). Read through
// my_job_photo_choice only; no client select names it.
// card_charged_at: when the payment was taken (PRO-07, 20261228095620). usePosterSpendData reads it on its own.
export const JOB_COLUMNS_AHEAD_OF_DB = ["card_charged_at", "job_photos_ok_at", "materials_note", "onboarding_fee_amount", "last_edit_notice_at", "poster_marked_done_at", "quote_unhireable_cancelled_at", "tax_kind", "date_window_end"] as const;

/**
 * Columns the BROWSE VIEW (open_jobs_browse) gains in a newer migration though
 * jobs already has them (so they are not JOB_COLUMNS_AHEAD_OF_DB): a browse
 * read names them and goes through readJobsAheadOfDb, which drops them on
 * 42703 until db-deploy lands. helper_fee_percent: Q2400, 20261025235701.
 * scope_video_url: A2-B6, 20261029194021 (the poster's scope video).
 * date_window_end: Q2408, 20261104074500 (also in JOB_COLUMNS_AHEAD_OF_DB: jobs gains it in 20261104073000).
 */
export const BROWSE_VIEW_COLUMNS_AHEAD_OF_DB = ["helper_fee_percent", "scope_video_url", "date_window_end"] as const;

/**
 * `select` with every JOB_COLUMNS_AHEAD_OF_DB column taken out, and on a browse-view read
 * (`browseView`) every BROWSE_VIEW_COLUMNS_AHEAD_OF_DB column too. Only there: a jobs-table read
 * of helper_fee_percent must never lose it on a retry, or a 5% job is priced at 10% (lh-money-escrow
 * review of Q2400, #1).
 */
function withoutJobColumnsAheadOfDb(select: string, browseView = false): string {
  const ahead = [...JOB_COLUMNS_AHEAD_OF_DB, ...(browseView ? BROWSE_VIEW_COLUMNS_AHEAD_OF_DB : [])] as readonly string[];
  return select
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c !== "" && !ahead.includes(c))
    .join(", ");
}

/**
 * Run a jobs / open_jobs_browse read whose column list names a
 * JOB_COLUMNS_AHEAD_OF_DB column. `run` builds the query from the list it is
 * handed (the readApplicationRows pattern). A database without the column
 * answers 42703 (PostgREST: PGRST204); the read is then made once more
 * without it. Any other error, and any second error, comes back unchanged.
 */
export async function readJobsAheadOfDb<R extends { error: { code?: string | null } | null }>(
  select: string,
  run: (columns: string) => PromiseLike<R>,
  opts: { browseView?: boolean } = {},
): Promise<R> {
  const first = await run(select);
  const code = String(first.error?.code ?? "");
  if (code === "42703" || code === "PGRST204") {
    const behind = withoutJobColumnsAheadOfDb(select, opts.browseView === true);
    if (behind !== select) return run(behind);
  }
  return first;
}

/**
 * Comma-joined, ready for `.select(JOB_READABLE_COLUMNS)`.
 *
 * TYPING THE RESULT: cast the rows (`(data ?? []) as Job[]`), do NOT call
 * `PostgrestBuilder.overrideTypes()`. `overrideTypes` is a real method on the
 * live builder, so a source that calls it throws "overrideTypes is not a
 * function" in every spec that hand-rolls a `from().select().eq().order()`
 * mock — and this repo has no single shared mock to teach it to (four suites
 * went red on exactly that). The cast buys the same type and breaks nothing.
 */
export const JOB_READABLE_COLUMNS: string = JOB_READABLE_COLUMN_LIST.join(", ");

type JobRow = Database["public"]["Tables"]["jobs"]["Row"];

/** A jobs row as a signed-in client can read it directly. */
export type ReadableJobRow = Omit<JobRow, (typeof JOB_PRIVATE_COLUMNS)[number]>;

/**
 * The rows of a `.select(JOB_READABLE_COLUMNS)` read, typed.
 *
 * supabase-js can only infer a row type from a select whose column list is a
 * LITERAL; ours is a runtime string, so it infers `GenericStringError[]`. This
 * is the one place that conversion is spelled out, rather than an
 * `as unknown as Job[]` at ten call sites.
 */
export const readableJobRows = <T = ReadableJobRow>(data: unknown): T[] => (data ?? []) as T[];

/** The same for a `.single()` / `.maybeSingle()` read. */
export const readableJobRow = <T = ReadableJobRow>(data: unknown): T => data as T;
