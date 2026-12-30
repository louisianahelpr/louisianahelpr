import { wordInLang } from "@/lib/i18n/inLang";
import { identityCheckOn } from "@/lib/identityCheckSwitch";
import { supabase } from "@/integrations/supabase/client";
import { isUnder18Refusal, UNDER_18_APPLY_COPY } from "@/lib/ageGate";
import { unwrap } from "@/lib/supabaseResult";
import { formatName } from "@/lib/utils";
import { recurringVisitDates } from "@/lib/recurringSchedule";
import { todayYmd } from "@/lib/jobDate";
import { loadModule } from "@/lib/loadModule";
// The refusal copy (about 100 KB raw) loads only when the server refuses, not with every screen that can ask
// (AUD31-60/66, the /home cut). Guard: src/test/homeLoadsSectionReadsLazily.test.ts.
const lifecycleErrors = () => loadModule(() => import("@/lib/lifecycleErrors"));
import { awardBlockMessage, type AcceptMissing } from "@/lib/awardGate";
import { isNotDeployedYet } from "@/lib/notDeployedYet";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { isPosterIdRefusal, openPosterIdCheckFor, posterIdAtOfferCopy } from "@/lib/posterIdAtOffer";
import { applicationsPausedCopy } from "@/lib/applicationsPaused";

/**
 * Who holds each visit date of a recurring series (20260927012806,
 * docs/OPEN.md Q407 (5)/(6)).
 *
 * The schedule comes from recurringVisitDates (the cron's own module); each
 * date after visit one is:
 *   - mine      the viewer holds it
 *   - taken     another Helpr holds it, or its visit is booked
 *   - released  nobody holds it and a Helpr gave it up (another Helpr on the
 *               series can pick it up; the poster can offer it)
 *   - open      nobody holds it and nobody gave it up (the first Helpr or an
 *               offered Helpr can pick it; the poster can offer it)
 * A date nobody holds is not charged when it arrives.
 */
type SeriesDateState = "mine" | "taken" | "released" | "open";

export interface SeriesDate {
  date: string;
  state: SeriesDateState;
  /** Who gave it up, when released. */
  releasedBy: string | null;
  /** Who holds it (poster view), when held. */
  holder: string | null;
  /** A3-43: the viewer's own visit is already booked (its own job row); it is cancelled from its card, not given up here. */
  booked?: true;
  /** Its booked visit lost its Helpr and is open again (JOB-520: offerable even on a one-Helpr series). */
  vacated?: true;
}

export interface SeriesDatesView {
  dates: SeriesDate[];
  /** The viewer has an offer to pick dates (or is the first hired Helpr). */
  offered: boolean;
  /** Everyone with an offer (the poster sees them all; a Helpr sees their own). */
  offeredTo: string[];
}

/** Pure: fold the reads into per-date states. Exported for tests. */
export function foldSeriesDates(input: {
  schedule: string[];
  firstVisit: string;
  today: string;
  viewer: string | null;
  holds: Array<{ visit_date: string; helper_id: string }>;
  releases: Array<{ visit_date: string; helper_id: string }>;
  /** A booked visit's date, or its date and Helpr (A3-43: the viewer's own booked visit is "mine", not "taken"). */
  bookedDates: Array<string | { date: string; helper_id: string | null }>;
  /** Visits that were booked and are open again with no Helpr. */
  vacatedDates?: string[];
}): SeriesDate[] {
  const holdBy = new Map(input.holds.map((h) => [h.visit_date, h.helper_id]));
  const releaseBy = new Map(input.releases.map((r) => [r.visit_date, r.helper_id]));
  const booked = new Map(input.bookedDates.map((b) => (typeof b === "string" ? [b, null] : [b.date, b.helper_id])));
  const vacated = new Set(input.vacatedDates ?? []);
  return input.schedule
    .filter((d) => d > input.firstVisit && d > input.today)
    .map((date) => {
      const holder = holdBy.get(date) ?? null;
      if (holder && input.viewer && holder === input.viewer) return { date, state: "mine" as const, releasedBy: null, holder };
      const bookedTo = booked.get(date) ?? null;
      if (!holder && bookedTo && input.viewer && bookedTo === input.viewer) {
        return { date, state: "mine" as const, releasedBy: null, holder: bookedTo, booked: true as const };
      }
      if (holder || booked.has(date)) return { date, state: "taken" as const, releasedBy: null, holder };
      const releasedBy = releaseBy.get(date) ?? null;
      return { date, state: releasedBy ? ("released" as const) : ("open" as const), releasedBy, holder: null, ...(vacated.has(date) ? { vacated: true as const } : {}) };
    });
}

/**
 * Read the series' dates for the viewer. `null` = not deployed yet (render
 * nothing). Any other failure throws (the query shows its error state).
 */
export async function fetchSeriesDates(args: {
  jobId: string;
  dateNeeded: string;
  recurrenceDays: number[];
  recurrenceWeeks: number;
  viewer: string | null;
  firstHelpr: string | null;
}): Promise<SeriesDatesView | null> {
  const [holds, releases, offers, visits] = await Promise.all([
    supabase.from("series_visit_holds").select("visit_date, helper_id").eq("parent_job_id", args.jobId),
    supabase.from("recurring_visit_releases").select("visit_date, helper_id").eq("parent_job_id", args.jobId),
    supabase.from("series_date_offers").select("helper_id").eq("parent_job_id", args.jobId),
    supabase.from("jobs").select("date_needed, status, helper_id").eq("parent_job_id", args.jobId),
  ]);
  for (const r of [holds, releases, offers]) {
    if (isNotDeployedYet(r.error)) return null;
    unwrap(r);
  }
  // Visits the viewer cannot read are simply not listed (RLS); a failure here
  // only loses the "booked" marker on dates nobody holds, so it is not fatal.
  const bookedDates = (visits.error ? [] : (visits.data ?? []))
    .filter((v) => v.status !== "cancelled" && !(v.status === "open" && v.helper_id === null))
    .map((v) => ({ date: v.date_needed as string, helper_id: (v.helper_id as string | null) ?? null }));
  const offeredTo = (offers.data ?? []).map((o) => o.helper_id as string);
  const dates = foldSeriesDates({
    schedule: recurringVisitDates(args.dateNeeded, args.recurrenceDays, args.recurrenceWeeks),
    firstVisit: args.dateNeeded,
    today: todayYmd(),
    viewer: args.viewer,
    holds: (holds.data ?? []) as Array<{ visit_date: string; helper_id: string }>,
    releases: (releases.data ?? []) as Array<{ visit_date: string; helper_id: string }>,
    bookedDates,
    vacatedDates: (visits.error ? [] : (visits.data ?? []))
      .filter((v) => v.status === "open" && v.helper_id === null)
      .map((v) => v.date_needed as string),
  });
  const offered = !!args.viewer && (offeredTo.includes(args.viewer) || args.firstHelpr === args.viewer);
  return { dates, offered, offeredTo };
}

/** `notDeployed`: the caller's isMissingRpcNamed answer for the RPC it called (Q2190). */
function seriesRpcError(error: { code?: string | null; message?: string | null }, copy: string | null, notDeployed: boolean): Error {
  if (notDeployed) {
    return new Error("This is briefly unavailable while an update finishes rolling out. Please try again in a few minutes.");
  }
  return new Error(copy ?? error.message ?? "Something went wrong. Please try again.");
}

/**
 * `alreadyYours`: dates the caller already held (a double tap; review LOW-6).
 * `missing`: what the caller's setup still lacks (helper_accept_missing, the
 * one ID-once helper every accept reads, 20261020043346). A claimed future
 * date is booked only once nothing is missing. `needsSetup`: already-funded
 * visits that would have been booked on the spot, not taken because of it.
 */
export interface ClaimResult {
  claimed: string[];
  taken: string[];
  refused: string[];
  alreadyYours: string[];
  needsSetup: string[];
  missing: AcceptMissing[];
}

/** Pick visit dates (the first Helpr, an offered Helpr, or a pick-up). */
export async function claimSeriesDates(jobId: string, dates: string[]): Promise<ClaimResult> {
  const { data, error } = await supabase.rpc("claim_series_dates", { p_job_id: jobId, p_dates: dates });
  // The accept gate judges each visit the dates confirm, from a trigger, so
  // its refusal is not one of the RPC's own codes (Q1180 re-review #10).
  // Q1586(c): a saved birthday under 18 is refused by the applications trigger too.
  // FTU-1658: claim_series_dates inserts into applications, so an admin's "Restrict applications" refuses it with
  // 'applications_paused' (the end in DETAIL, 20261209120500), read in the same words as the apply toast.
  if (error?.message === "applications_paused") throw seriesRpcError(error, applicationsPausedCopy(error.details), false);
  if (error) throw seriesRpcError(error, (await lifecycleErrors())?.rpcErrorMessage("claim_series_dates", error) ?? awardBlockMessage(error) ?? (isUnder18Refusal(error) ? UNDER_18_APPLY_COPY : null), isMissingRpcNamed(error, "claim_series_dates"));
  const r = (data ?? {}) as {
    claimed?: string[]; taken?: string[]; refused?: string[]; already_yours?: string[];
    needs_setup?: string[]; missing?: AcceptMissing[];
  };
  return {
    claimed: r.claimed ?? [],
    taken: r.taken ?? [],
    refused: r.refused ?? [],
    alreadyYours: r.already_yours ?? [],
    needsSetup: r.needs_setup ?? [],
    missing: r.missing ?? [],
  };
}

/**
 * The Helpr's "verify your ID to accept" step after a claim (owner 2026-10-20:
 * ID once, at the accept), or null when nothing is missing.
 */
export function claimSetupStep(r: Pick<ClaimResult, "missing" | "needsSetup">, setupPaused = false): string | null {
  if (r.missing.length === 0) return null;
  // The server lists stripe_id only while the `identity_check` switch is on; ask the same switch here.
  const id = identityCheckOn() && r.missing.includes("stripe_id");
  const payout = r.missing.includes("payout_setup");
  // Payout setup paused (owner ruling 2026-10-23; the caller reads
  // usePayoutSetupPaused): no "set up payouts" ask, the paused notice instead.
  if (payout && setupPaused) {
    return id
      ? wordInLang("jw.seriesSetupPausedId", "A date is booked only once you can add a payout account and your ID is verified. We'll let you know.")
      : wordInLang("jw.seriesSetupPaused", "A date is booked only once you can add a payout account. We'll let you know.");
  }
  if (id && payout) return wordInLang("jw.seriesSetupBoth", "Verify your ID and add your bank to finish accepting. A date is booked only once that's done; one that comes up first goes back to the series. You only do it once.");
  if (id) return wordInLang("jw.seriesSetupId", "Verify your ID to finish accepting. A date is booked only once that's done; one that comes up first goes back to the series. You only do it once.");
  return wordInLang("jw.seriesSetupBank", "Add your bank to finish accepting. A date is booked only once that's done; one that comes up first goes back to the series. You only do it once.");
}

/** Hand dates back to the series. `strike` = one started within 24 hours. */
export async function giveUpSeriesDates(jobId: string, dates: string[]): Promise<{ released: string[]; strike: boolean }> {
  const { data, error } = await supabase.rpc("give_up_series_dates", { p_job_id: jobId, p_dates: dates });
  if (error) throw seriesRpcError(error, (await lifecycleErrors())?.rpcErrorMessage("give_up_series_dates", error) ?? null, isMissingRpcNamed(error, "give_up_series_dates"));
  const r = (data ?? {}) as { released?: string[]; strike?: boolean };
  return { released: r.released ?? [], strike: r.strike === true };
}

export interface SeriesOfferCandidate {
  id: string;
  name: string;
  /** Still waiting on this series: the only ones the poster can message from here. */
  waiting: boolean;
  /** Applied to this series; otherwise a Helpr who finished a job for this poster. */
  applied: boolean;
}

/**
 * Everyone the poster can offer this series' open dates to (JOB-500): applicants who did not withdraw, and Helprs who
 * finished a job for them. Until the RPC is deployed, the waiting applicants only, as before.
 */
export async function fetchSeriesOfferCandidates(jobId: string): Promise<SeriesOfferCandidate[]> {
  const res = await supabase.rpc("series_offer_candidates", { p_job_id: jobId });
  let rows: Array<{ id: string; waiting: boolean; applied: boolean }>;
  if (res.error && isMissingRpcNamed(res.error, "series_offer_candidates")) {
    const waiting = unwrap(await supabase.from("applications").select("helper_id").eq("job_id", jobId).eq("status", "pending"));
    rows = [...new Set((waiting ?? []).map((a) => a.helper_id as string))].map((id) => ({ id, waiting: true, applied: true }));
  } else {
    rows = (unwrap(res) ?? []).map((r) => ({ id: r.helper_id, waiting: r.waiting, applied: r.applied }));
  }
  if (rows.length === 0) return [];
  const people = unwrap(await supabase.rpc("get_safe_profiles", { user_ids: rows.map((r) => r.id) }));
  const names = new Map((people ?? []).map((p: { user_id: string; full_name: string | null }) => [p.user_id, formatName(p.full_name, "Helpr")]));
  return rows.map((r) => ({ ...r, name: names.get(r.id) ?? "Helpr" }));
}

/** The poster offers the open dates to someone from the list above. */
export async function offerSeriesDates(jobId: string, helperId: string): Promise<{ openDates: number }> {
  const { data, error } = await supabase.rpc("offer_series_dates", { p_job_id: jobId, p_helper_id: helperId });
  if (error) {
    // The poster's ID, asked at the offer (owner 2026-11-20, 20261120205350): open the one ID sheet, say why.
    if (isPosterIdRefusal(error)) {
      void openPosterIdCheckFor(error);
      throw seriesRpcError(error, posterIdAtOfferCopy(), false);
    }
    throw seriesRpcError(error, (await lifecycleErrors())?.rpcErrorMessage("offer_series_dates", error) ?? null, isMissingRpcNamed(error, "offer_series_dates"));
  }
  return { openDates: Number((data as { open_dates?: number } | null)?.open_dates ?? 0) };
}
