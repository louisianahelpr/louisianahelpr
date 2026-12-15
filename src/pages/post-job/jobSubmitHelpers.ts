import type { Database } from "@/integrations/supabase/types";

import { GROUP_JOBS_ENABLED, clampCrewSize } from "@/lib/groupJobs";
import { computeJobExpiresAt } from "@/lib/jobExpiry";
import { DEFAULT_OFFER_RESPONSE_HOURS } from "@/lib/offerResponseWindow";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { isLaborTaxable, salesTaxCents, taxKindFor } from "@/lib/salesTax";
import { POSTER_SERVICE_FEE_PERCENT } from "@/lib/posterFees";
import { composeLocationString } from "./postJobFormHelpers";
import { jobLastDay, weekWindowEnd } from "@/lib/jobDateWindow";

/**
 * Pure helpers for the Post-a-Task submit flow.
 *
 * Everything here is side-effect-free and independently unit-testable —
 * no React state, no Supabase calls. The orchestration (and anything
 * that needs hook closures) stays in usePostJobForm.ts.
 */

/** Row shape inserted into the `jobs` table. */
export type JobInsertPayload = Database["public"]["Tables"]["jobs"]["Insert"];

/** Inputs needed to build a job INSERT payload — all already-resolved values. */
export interface BuildJobInsertPayloadInput {
  userId: string;
  businessId: string | null;
  title: string;
  description: string;
  category: string;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  parish: string | null;
  dateNeeded: string;
  startTime: string;
  isFlexibleSchedule: boolean;
  /** Q2408: last day of an "Any time this week" window (dateNeeded is the first), or null. */
  dateWindowEnd?: string | null;
  estimatedHours: string;
  budget: string;
  /**
   * Q1461: the poster's "Materials I'll provide" note, already trimmed (null
   * when the toggle is off or the note is blank). Public, so it rides on the
   * job row; the Access & Parking notes are NOT on this payload: they are
   * private to the booked Helpr and go to job_access_notes after the insert
   * (useJobSubmit). jobs.special_requirements is no longer written at all.
   */
  materialsNote?: string | null;
  /** The poster's answer: the job fixes a movable item / cleans carpet, rugs or
   *  furniture / cleans clothes / alters clothes (jobs.tax_kind, Q2083 owner
   *  Option 1); null = none. Taxes the labor (La. R.S. 47:301.3 items 5, 7). */
  taxKind?: "item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations" | null;
  isRecurring: boolean;
  recurrenceInterval: string;
  recurrenceEndDate: string;
  /** Weekdays the series runs, 0=Sun..6=Sat. Empty for a one-time job. */
  recurrenceDays?: number[];
  /** How many weeks the series runs. */
  recurrenceWeeks?: number;
  /** Q407 (4): OK to split the days between Helprs (jobs.series_split_ok). */
  seriesSplitOk?: boolean;
  isGroupJob: boolean;
  helpersNeeded: string;
  isUrgent: boolean;
  urgentFee: string;
  salesTaxRate: number;
  offerToHelperId: string | null;
  /** How long a direct offer is held for the targeted helpr, in hours.
   *  Poster-chosen (DirectOfferBanner); defaults to 24 for older drafts. */
  offerResponseHours?: number;
  /** Cost-center / department label. Persisted to jobs.department (migration
      20260609170000) and still exported by AdminExport, but no caller passes a
      non-null value today: it was a business-account field and business
      accounts were removed in 20260828011811. Kept because the column is live;
      wire a source to it before assuming it does anything. */
  department?: string | null;
  /** Minimum credential tier to apply. 0 = open (DB default).
   *  Only included in the INSERT when > 0 so a pre-push prod still accepts
   *  the payload (migration 20260612150000). */
  credentialTier?: number;
  /** Does the helper have to upload before AND after photos before they can
   *  mark this job complete? Poster-chosen per job, pre-set from the category.
   *  Only included in the INSERT when FALSE, because true is the column's own
   *  DEFAULT — so a prod that predates migration 20260912021641 still accepts
   *  the payload for every job that keeps the historic requirement. Read
   *  server-side by enforce_helper_completion_gates(). */
  requirePhotoProof?: boolean;
}

/**
 * Builds the `jobs` INSERT payload — pure, no side effects.
 *
 * Locks the platform fee and sales tax at creation time so later
 * settings changes never retroactively re-price an existing job.
 */
/**
 * Q1486: a parish sales-tax PERCENT (10.45) as the fraction jobs.sales_tax_rate
 * holds (0.1045). The column's CHECK admits only 0..1, so this clamps there;
 * rounded to 6 places so float noise never reaches the row.
 */
export function salesTaxRateFraction(percent: number): number {
  const f = Math.min(1, Math.max(0, percent / 100));
  return Math.round(f * 1e6) / 1e6;
}

export function buildJobInsertPayload(input: BuildJobInsertPayloadInput): JobInsertPayload {
  const credentialTier = input.credentialTier ?? 0;
  const requirePhotoProof = input.requirePhotoProof ?? true;
  const {
    userId,
    businessId,
    title,
    description,
    category,
    streetAddress,
    city,
    addrState,
    zipCode,
    parish,
    dateNeeded,
    startTime,
    isFlexibleSchedule,
    dateWindowEnd,
    estimatedHours,
    budget,
    materialsNote,
    taxKind: taxKindAnswer,
    isRecurring,
    recurrenceInterval,
    recurrenceEndDate,
    recurrenceDays,
    recurrenceWeeks,
    seriesSplitOk,
    isGroupJob,
    helpersNeeded,
    isUrgent,
    urgentFee,
    salesTaxRate,
    offerToHelperId,
    department,
  } = input;
  const offerResponseHours = input.offerResponseHours ?? DEFAULT_OFFER_RESPONSE_HOURS;

  // The recurring series, expanded from the SAME module the charge cron reads,
  // so the end date written here and the dates that actually get billed can
  // never disagree.
  const seriesDays = isRecurring ? (recurrenceDays ?? []) : [];
  const seriesWeeks = isRecurring ? (recurrenceWeeks ?? 0) : 0;
  const seriesDates = recurringVisitDates(dateNeeded, seriesDays, seriesWeeks);

  // A series' first job is its FIRST VISIT, not the start date the poster
  // typed (owner, 2026-10-01). The start can be a weekday they did not pick —
  // Fri 2 Oct for a Mon+Thu series — and this job is the one charged at
  // checkout, so saving it on the start date billed a visit on an unpicked day
  // on top of the ones the cron bills later. The cron and the SQL re-expand
  // the series from this date, and the schedule is unchanged when re-anchored
  // on its own first visit (recurringSummaryMatchesCharges.test.ts).
  const firstVisit = seriesDates[0] ?? dateNeeded;

  // Expire the listing at the job's start (or end of day when there's no start
  // time), FLOORED so it is always in the future — the job INSERT happens
  // before create-payment, and an expiry in the past would take the poster's
  // money for a listing `expires_at > NOW()` hides from every helper. Same
  // rule is enforced server-side by trg_job_expiry_floor (20260831201631).
  // Q2408: a window job's listing runs to the start on the window's LAST day (trg_jobs_short_notice raises it there
  // too), so auto-expire-jobs does not cancel it on day 1. The window is sent only for a single job (never a series
  // or a crew: jobs_date_window_single_job_only) and only a real window inside a week of the first visit (the
  // jobs_date_window_end_in_a_week CHECK refuses anything else).
  const windowEnd =
    dateWindowEnd && !isRecurring && !(GROUP_JOBS_ENABLED && isGroupJob) && firstVisit && dateWindowEnd > firstVisit && dateWindowEnd <= weekWindowEnd(firstVisit)
      ? dateWindowEnd
      : null;
  const expiresAt = computeJobExpiresAt(jobLastDay({ date_needed: firstVisit, date_window_end: windowEnd }) ?? firstVisit, startTime);

  // The poster-side fee percent is a constant now: posters pay no platform
  // percentage, only Stripe's card cost (owner, 2026-10-11). create-payment
  // stamps the same 0 at escrow, together with platform_fee_amount (the
  // Helpr commission), which this insert deliberately leaves unset: a $0
  // stamp would read as a comped commission on every helper earnings surface
  // (helperEarnings.ts trusts a stamped 0) until escrow overwrote it.
  const lockedFeePercent = POSTER_SERVICE_FEE_PERCENT;
  // Sales tax is locked the same way — but it applies ONLY to the labor line
  // of a taxable category (assembly today; see lib/salesTax.ts, mirrored from
  // the edge module create-payment actually charges from). This used to be a
  // flat `budget * salesTaxRate/100` on every job, with salesTaxRate hardcoded
  // to 10, so an exempt job persisted ~10% of its budget as tax that Stripe
  // never collected and the admin revenue rollups then summed. Store the
  // EFFECTIVE rate (0 when the category is exempt) so rate x budget always
  // reconciles with the amount.
  // Owner 2026-11-06: a category that does not ask the taxed-kind question has no answer (tax_kind NULL), whatever
  // the form held, so neither the stored tax nor the row can carry a stale one.
  // Audit 11-21 (S32): nor an answer that category does not offer.
  const taxKind = taxKindFor(category, taxKindAnswer);
  const lockedSalesTaxRate = isLaborTaxable(category, taxKind) ? salesTaxRate : 0;
  // The urgent bonus is taxed like the labor (owner 2026-10-21, Q1843), so the
  // taxed base is budget + bonus; an exempt category taxes neither.
  const urgentBonusCents = isUrgent ? Math.round((parseFloat(urgentFee) || 0) * 100) : 0;
  const lockedSalesTaxAmount =
    salesTaxCents(Math.round(parseFloat(budget) * 100) + urgentBonusCents, category, salesTaxRate, taxKind) / 100;

  return {
    customer_id: userId,
    business_id: businessId,
    title: title.trim(),
    description: description.trim(),
    // category state is a plain string; the jobs column is the
    // job_category enum — cast at the boundary.
    category: category as Database["public"]["Enums"]["job_category"],
    // Normalize the zip inside the human-readable location too — the raw
    // field allows ZIP+4 length, so pasting/typing extra digits produced
    // "LA 7050170501" on every card that renders `location`.
    location: composeLocationString({ streetAddress, city, addrState, zipCode }),
    zip_code: zipCode.replace(/\D/g, "").slice(0, 5) || null,
    parish: parish,
    date_needed: firstVisit,
    start_time: startTime || null,
    is_flexible_schedule: isFlexibleSchedule,
    // Q2408: sent ONLY for a window (a key the database does not have yet would fail the whole post in the minutes
    // between the web deploy and db-deploy; the materials_note pattern below). windowEnd above says when.
    ...(windowEnd ? { date_window_end: windowEnd } : {}),
    estimated_hours: estimatedHours ? parseFloat(estimatedHours) : null,
    budget: parseFloat(budget),
    // Sent ONLY when there is a note: a key the database does not have yet
    // would fail the whole post in the minutes between the web deploy and
    // db-deploy (the series_split_ok pattern below; the deploy-lag retry in
    // useJobSubmit also strips it).
    ...(materialsNote?.trim() ? { materials_note: materialsNote.trim() } : {}),
    // Sent ONLY when answered, for the same deploy-lag reason as the note, and
    // only for a category that asks it (owner 2026-11-06): otherwise NULL.
    ...(taxKind ? { tax_kind: taxKind } : {}),
    is_recurring: isRecurring,
    // JOB-517: a day-set series has no interval word (its days are the shape); only a day-less draft keeps one.
    recurrence_interval: isRecurring && seriesDays.length === 0 ? recurrenceInterval : null,
    // DERIVED from the schedule, not typed. The poster picks weekdays and a
    // number of weeks; the last visit's date is where the series ends, so
    // asking them for it separately could only produce a value that disagrees
    // with the days they chose. Falls back to whatever they had if the day set
    // is empty, which the form does not allow but a restored draft could be.
    recurrence_end_date: isRecurring
      ? (seriesDates[seriesDates.length - 1] ?? (recurrenceEndDate || null))
      : null,
    ...(isRecurring && seriesDays.length > 0
      ? ({
          recurrence_days: seriesDays,
          recurrence_weeks: seriesWeeks,
          // Sent ONLY when the poster chose to split: the column defaults to
          // false (one Helpr for every visit), and a key the database does not
          // have yet would fail the whole post in the minutes between the web
          // deploy and db-deploy (20260927012806).
          ...(seriesSplitOk ? { series_split_ok: true } : {}),
        } as Record<string, unknown>)
      : {}),
    // Group jobs are WITHDRAWN (see GROUP_JOBS_ENABLED in
    // components/postjob/LogisticsSection.tsx for the five breakages and why
    // the control came out). The segmented control is gone, but `isGroupJob`
    // is also rehydrated from a saved draft (useJobEntry:123) and from an
    // AI-builder payload (useJobEntry:96), so the control's absence is not by
    // itself enough to keep a group job out of the table. Coerce here — this
    // is the single place the insert payload is built, so it is the one place
    // the withdrawal can actually be enforced client-side.
    is_group_job: GROUP_JOBS_ENABLED && isGroupJob,
    helpers_needed: GROUP_JOBS_ENABLED && isGroupJob ? clampCrewSize(helpersNeeded) : 1, // JOB-045: never 1, 50 or -3
    expires_at: expiresAt,
    is_urgent: isUrgent,
    urgent_fee: isUrgent ? parseFloat(urgentFee) || 0 : 0,
    platform_fee_percent: lockedFeePercent,
    // Q1486: the column is a FRACTION (ck_jobs_sales_tax_rate_range, 0..1);
    // lockedSalesTaxRate is the parish PERCENT that salesTaxCents takes.
    sales_tax_rate: salesTaxRateFraction(lockedSalesTaxRate),
    sales_tax_amount: lockedSalesTaxAmount,
    // credential_tier column ships in migration 20260612150000. Only include
    // when > 0 so a pre-push prod INSERT still succeeds (DB default of 0
    // is applied automatically on the column). Retry path strips withExtras.
    ...(credentialTier > 0 ? ({ credential_tier: credentialTier } as Record<string, unknown>) : {}),
    // require_photo_proof ships in migration 20260912021641. Omitted when true
    // (the column default) so a pre-push prod INSERT still succeeds; written
    // explicitly only when the poster opted OUT, which is the only case the
    // default would get wrong.
    ...(requirePhotoProof ? {} : ({ require_photo_proof: false } as Record<string, unknown>)),
    // jobs.department ships in migration 20260609170000. Cast through a
    // Record because the generated Supabase types haven't picked it up yet,
    // and omit the key entirely when it's empty so a pre-migration prod
    // still accepts the insert.
    //
    // NO `status` KEY IS EVER WRITTEN HERE. Every post lands on the column
    // default, 'open'. There used to be an `initialStatus` input that could
    // write 'pending_approval' for a business over its
    // `businesses.require_approval_above` threshold — but the businesses /
    // business_members tables were removed (migration 20260828011811), no
    // call site ever set it, and the only jobs left in that status were seed
    // rows that showed posters an "awaiting your team's approver" panel for a
    // team that does not exist. Don't reintroduce a status override here.
    ...(department && department.trim()
      ? ({ department: department.trim() } as Record<string, unknown>)
      : {}),
    ...(offerToHelperId
      ? {
          offered_to_helper_id: offerToHelperId,
          direct_offer_status: "pending",
          // The window the poster actually picked. This was hardcoded to 24h
          // while auto-expire-jobs documents the window as "whatever the
          // poster picked in ResponseDeadlineDialog — 1/2/4/8h"; the
          // application-accept path had the picker, the direct-offer path
          // never did. Server-side expiry (expire_pending_direct_offers)
          // already honours whatever is stored here.
          direct_offer_expires_at: new Date(
            Date.now() + offerResponseHours * 60 * 60 * 1000,
          ).toISOString(),
        }
      : {}),
    // No pricing_mode / bid_* here. Bidding was removed
    // (PRICING_MODE_REMOVED in BudgetSection) and every job is now a set-price
    // job. The columns still exist with `pricing_mode` defaulting to
    // 'set_price', so omitting them writes the right value — and omitting
    // rather than writing it keeps this INSERT working against a database
    // that predates those columns, which is why the block was conditional in
    // the first place.
  } as JobInsertPayload;
}
