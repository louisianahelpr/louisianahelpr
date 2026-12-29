/**
 * Both activity cores in ONE request (Q104 request budget, release gate e2e-real-backend 41330878323, 2026-11-01).
 *
 * The "Needs you" badge (NeedsYouBridge, on every signed-in page) runs fetchPostedActivity and fetchAppliedActivity
 * together. Between them they sent 8 reads on every cold signed-in page: my jobs, the applications on them, my offer
 * targets, my applications, their jobs, my pending direct offers, my job-denial violations, and the reviews I wrote.
 * `get_my_activity_cores` (20261101181403, SECURITY INVOKER, so RLS and the column grants apply as they do to those
 * reads) returns all eight. The two fetches share one call while it is in flight. A finished call is never reused,
 * so a refetch after a change always reads fresh.
 *
 * Any failure (PGRST202 when the web ships before db-deploy, 42703 for a column the database does not have yet, a
 * refusal, a dropped connection) returns null, and each fetch sends its old reads, which keep their own error
 * handling. A failure costs requests, never data.
 */
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { JOB_PRIVATE_COLUMNS, JOB_READABLE_COLUMN_LIST, JOB_SERIES_STATE_COLUMNS } from "@/lib/jobColumns";
import { APPLICATION_READABLE_COLUMN_LIST } from "@/lib/applicationColumns";
import { isNetworkFailure } from "@/lib/networkFailure";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { takeActivityCoresPrefetch, takeLeanPostedPrefetch, type ActivityCoresPrefetchAnswers } from "@/lib/activityCoresTake";

/**
 * Readable job columns that NO reader of the posted rows names (Q2706, Builder 3 11-05). The posted core feeds
 * fetchPostedActivity, and through it the Posted tab, NeedsYouBridge (every signed-in page), Home's summary and
 * to-dos, the job page's poster flows, the Activity dialogs and the optimistic / review / confirm caches. None of
 * them, nor anything they import, reads these: server-side reminder stamps and admin-only fields. So the cores read
 * leaves them out (measured, prod read-only, the 728-job test poster: all 119 columns 2,725,418 bytes in 194 ms).
 * src/test/postedCoresSkipUnreadColumns.test.ts derives the readers' import closure and goes red the moment any of
 * them names one of these. The old direct read (cores null) still selects the full readable list.
 */
export const POSTED_CORES_UNREAD_COLUMNS: readonly string[] = [
  "boost_auto_extended", "chargeback_evidence_due_by", "commission_tax_amount", "dayof_confirm_reminder_sent_at",
  "dayof_unanswered_poster_alert_sent_at", "expiring_notif_sent", "expiring_final_notif_sent", "flag_reasons",
  "instant_booked_at", "late_cancellation", "no_show_alert_sent_at", "protection_fee",
  "release_last_chance_notif_sent_at", "removal_reason", "removed_by", "requires_w9", "review_reminder_sent",
  "start_reminder_sent_at",
];

/** The posted core's job columns: the readable list plus the three fetchPostedActivity has always added, less the unread ones. date_window_end
 *  too (W-APPDATE): without it an "any day this week" job read as its first day on Applicants and was late a day after it. */
export const POSTED_JOB_COLUMNS: readonly string[] = [...JOB_READABLE_COLUMN_LIST, "materials_note", "onboarding_fee_amount", "poster_marked_done_at", "date_window_end"]
  .filter((c) => !POSTED_CORES_UNREAD_COLUMNS.includes(c));

/**
 * The job keys the cores keep on application_jobs and direct_offers (Q2742 part 2, Builder 3 11-05). Those rows come
 * from SECURITY DEFINER functions as whole jobs rows; get_my_activity_cores (20261105104129) keeps only these keys.
 * The applied readers are the same closure as the posted ones (useActivityData and the activity caches), so this is
 * the posted list plus what only the definers can hand an applicant: offered_to_helper_id (activityFilters,
 * jobStatusLine: the definers null it unless I am the offeree), the series state (fetchJobSeriesState only covers
 * series parents) and the two columns ahead of the readable list. src/test/appliedCoresKeepReadColumns.test.ts holds
 * every jobs column either here or proven unread.
 */
// quote_unhireable_cancelled_at (20261209211846): server-owned refund marker, ahead of db, no client reads it.
export const APPLICATION_CORES_UNREAD_COLUMNS: readonly string[] = [...POSTED_CORES_UNREAD_COLUMNS, "last_edit_notice_at", "quote_unhireable_cancelled_at", "job_photos_ok_at", "card_charged_at"];
export const APPLICATION_JOB_COLUMNS: readonly string[] = [
  ...POSTED_JOB_COLUMNS, ...JOB_PRIVATE_COLUMNS, ...JOB_SERIES_STATE_COLUMNS, "tax_kind",
];

interface ActivityCoresPayload {
  posted_jobs: unknown[];
  poster_applications: { job_id: string; status: string; closed_reason: string | null }[];
  offer_targets: { job_id: string | null; offered_to_helper_id: string | null }[];
  my_applications: unknown[];
  application_jobs: unknown[];
  direct_offers: unknown[];
  violations: { job_id: string | null }[];
  reviews: { job_id: string }[];
  /**
   * The open SET continue days of my jobs (20261103231310). Optional: an older database leaves it out, and then
   * fetchMyOpenContinueDays reads them itself (src/lib/continueDayReads.ts openContinueDaysFrom).
   */
  open_continue_days?: { job_id: string; status: string; new_date: string; new_start_time: string }[];
  /**
   * The ACTIVE (proposed or set) continue days of the same jobs (20261106054856), Home's first answer for
   * useContinueDays (src/lib/activityCoreContinueDays.ts). Optional: an older database leaves it out.
   */
  active_continue_days?: unknown[];
  /**
   * JOB-502 (fix queue 12-03 Q3-27): the ids of my crew jobs where a hired member waits on my Confirm arrived or Confirm
   * work (20261207233500). Optional: an older database leaves it out, and those crews stay Waiting as before.
   */
  crew_poster_move_due?: string[];
  /**
   * JOB-457 (fix queue 12-03 Q3-27): my open Helpr Guarantee requests (20261209080010), as poster (posted part) and as
   * Helpr (applied part): job_id, status, helpr_answer_by, poster_answer_by, fix_date. Optional: an older database
   * leaves them out, and those jobs stay under Done as before (src/lib/guarantee/cardClaim.ts).
   */
  poster_guarantee_claims?: unknown[];
  helpr_guarantee_claims?: unknown[];
  /** JOB-468: my open refund requests (20261221201003), as poster and as Helpr: job_id, status, amount_cents,
   *  refund_scope, answer_by. Optional, as above (src/lib/refundRequests/cardRequest.ts). */
  poster_refund_requests?: unknown[];
  helpr_refund_requests?: unknown[];
}

/** Each core's keys: what fetchPostedActivity and fetchAppliedActivity read (useActivityData.ts), and what p_parts computes. */
const PART_KEYS: Record<"posted" | "applied", (keyof ActivityCoresPayload)[]> = {
  posted: ["posted_jobs", "poster_applications", "offer_targets"],
  applied: ["my_applications", "application_jobs", "direct_offers", "violations", "reviews"],
};
const KEYS: (keyof ActivityCoresPayload)[] = [...PART_KEYS.posted, ...PART_KEYS.applied];

/** Column codes that mean "use the old reads": a column is not deployed yet. Expected, not reported. */
const QUIET_COLUMN_CODES = new Set(["42703", "PGRST204"]);

/** Which core a caller reads: fetchPostedActivity's or fetchAppliedActivity's. */
export type ActivityCorePart = "posted" | "applied";

/**
 * How long an ANSWER stays shareable after it arrives, for the other core only (B46, 11-03, Q1158). Both cores come
 * in one payload, but the Posted and Working queries do not always ask at the same moment. Measured (cwv-lab, signed
 * in, 375, cold /jobs?tab=posted): the first read answered at 7.48 s and the second core asked 0.2 s later, so the
 * whole payload (2.4 s and 3.2 s on the wire for the 477-job test poster) was fetched twice.
 */
export const ACTIVITY_CORES_SHARE_MS = 2_000;

let inFlight: {
  userId: string;
  /**
   * What each core is handed. Usually both are the one whole read. After a Posted-first cold link (Q2706) they are
   * the entry's two p_parts answers, each holding ONLY its part's keys (plus its open_continue_days): a part's caller
   * reads only its own keys (useActivityData.ts), and `whole` merges the two for a caller that names no part.
   */
  parts: Record<ActivityCorePart, Promise<ActivityCoresPayload | null>>;
  whole: Promise<ActivityCoresPayload | null>;
  /** When the answer arrived (null while in flight). */
  doneAt: number | null;
  /** The parts this read has already been handed to: a part asking AGAIN is a refetch and always reads afresh. */
  served: Set<ActivityCorePart>;
  /** This part's request has not been sent yet, so its answer is new however long ago the other part's landed. */
  unsent?: (part: ActivityCorePart) => boolean;
} | null = null;

function hasKeys(v: unknown, keys: (keyof ActivityCoresPayload)[]): v is ActivityCoresPayload {
  return !!v && typeof v === "object" && !Array.isArray(v) && keys.every((k) => Array.isArray((v as Record<string, unknown>)[k]));
}

/** The two part answers as one payload (the same object when both parts are one whole read); null if either failed. */
function mergeParts(posted: ActivityCoresPayload | null, applied: ActivityCoresPayload | null): ActivityCoresPayload | null {
  if (!posted || !applied) return null;
  if (posted === applied) return posted;
  const days = posted.open_continue_days && applied.open_continue_days
    ? [...posted.open_continue_days, ...applied.open_continue_days] : undefined;
  // The active days likewise: both parts' lists, or none (a part without the key would hide the other's jobs).
  const active = Array.isArray(posted.active_continue_days) && Array.isArray(applied.active_continue_days)
    ? [...posted.active_continue_days, ...applied.active_continue_days] : undefined;
  const merged = { ...applied, ...posted, ...(days ? { open_continue_days: days } : {}) } as ActivityCoresPayload;
  if (active) merged.active_continue_days = active;
  else delete merged.active_continue_days;
  return merged;
}

/**
 * Forget the in-flight read, so the next caller asks afresh. The admin previews call it when they open and when they
 * close (previewParts.ts forgetSharedReads): a read the preview answered from its sample is never joined by the real
 * app, and a real one never by the preview.
 */
export function forgetActivityCoresRead(): void {
  inFlight = null;
}

/** Both cores for `userId`, or null (the caller then sends its old reads). Never rejects. */
export function fetchActivityCores(userId: string, part?: ActivityCorePart): Promise<ActivityCoresPayload | null> {
  // Join a read for this member that is still in flight, or one that answered moments ago and has not yet been handed
  // to this part (the other core's query). A part that already took this read is refetching: it reads afresh.
  if (inFlight?.userId === userId && !(part && inFlight.served.has(part))) {
    const fresh = inFlight.doneAt === null || Date.now() - inFlight.doneAt <= ACTIVITY_CORES_SHARE_MS;
    if (fresh || (part && inFlight.unsent?.(part))) {
      if (part) inFlight.served.add(part);
      return part ? inFlight.parts[part] : inFlight.whole;
    }
  }
  // B100 (Q2708): a cold Posted / Working link sent this same read from the entry (src/boot/activityCoresPrefetch.ts);
  // taken once, for this member. An answer not in its part's shape falls through to ONE shared whole read below.
  const boot = takeActivityCoresPrefetch(userId);
  if (boot) return fromBoot(userId, boot, part);
  if (part === "applied") return appliedAlone(userId);
  const whole = readCores();
  const entry: NonNullable<typeof inFlight> = { userId, parts: { posted: whole, applied: whole }, whole, doneAt: null, served: new Set(part ? [part] : []) };
  inFlight = entry;
  void whole.then((payload) => settle(entry, payload));
  return whole;
}

/** Registered before any caller awaits. Only a good answer is shared after it lands; a null (failed or old database) is never handed on. */
function settle(entry: NonNullable<typeof inFlight>, payload: ActivityCoresPayload | null, last = true): void {
  if (inFlight !== entry) return;
  if (!payload) inFlight = null;
  else if (last) entry.doneAt = Date.now();
}

/**
 * The entry's reads (src/boot/activityCoresPrefetch.ts), each part's taken only when that part is ASKED for.
 *
 * 2026-12-29 (request budgets): both parts used to be taken as soon as either was asked. On /home the entry leaves the
 * posted part empty on purpose (Home reads the lean one), so Home's applied read found it empty and sent the WHOLE read:
 * every job the member ever posted, a second time, on every fast link (SPQ-15 fixed only the load without an entry
 * read). On a Posted link it started the whole list beside the first cards, which the entry holds back (Q2705).
 *
 * An answer not in its part's shape is read again: one whole read when both parts are asked, else that part alone.
 */
function fromBoot(userId: string, boot: ActivityCoresPrefetchAnswers, part?: ActivityCorePart): Promise<ActivityCoresPayload | null> {
  const oneAnswer = boot.posted === boot.applied;
  const asked: Partial<Record<ActivityCorePart, Promise<ActivityCoresPayload | null>>> = {};
  let whole: Promise<ActivityCoresPayload | null> | null = null;
  const good = new Set<ActivityCorePart>();
  const alone = new Set<ActivityCorePart>();
  let open = 0;
  const readAgain = (which: ActivityCorePart) => {
    const other: ActivityCorePart = which === "posted" ? "applied" : "posted";
    if (oneAnswer || whole || (asked[other] && !good.has(other) && !alone.has(other))) return (whole ??= readCores());
    alone.add(which);
    return readCores(which);
  };
  const ask = (which: ActivityCorePart): Promise<ActivityCoresPayload | null> => {
    const had = asked[which];
    if (had) return had;
    open++;
    const p = (async () => {
      const early = await boot[which].catch(() => null);
      if (!hasKeys(early, PART_KEYS[which])) return readAgain(which);
      good.add(which);
      return early;
    })();
    asked[which] = p;
    void p.then((payload) => settle(entry, payload, --open === 0));
    return p;
  };
  const entry: NonNullable<typeof inFlight> = {
    userId,
    parts: {
      get posted() { return ask("posted"); },
      get applied() { return ask("applied"); },
    },
    get whole() {
      return Promise.all([ask("posted"), ask("applied")]).then(([a, b]) => mergeParts(a, b));
    },
    doneAt: null,
    served: new Set(part ? [part] : []),
    // The entry never sends a separate posted part itself: it goes out when asked (or there is none to take).
    unsent: (which) => which === "posted" && !oneAnswer && !asked.posted,
  };
  inFlight = entry;
  return part ? entry.parts[part] : entry.whole;
}

/**
 * SPQ-15 (audit 2026-12-28): the applied core asked on its own. Home and the "Needs you" badge read the LEAN posted core
 * (fetchLeanPostedCores) beside this one, and this one sent the whole read, so every page load still downloaded every job
 * the member ever posted (816 jobs, 228 KB on the wire for the test poster). It asks for p_parts {applied} now.
 *
 * Activity asks for both cores in the same moment: the request leaves one microtask later, and if the posted core asked
 * by then it is the one whole read, as before (Q104). Asked later, the posted core sends its own part.
 */
function appliedAlone(userId: string): Promise<ActivityCoresPayload | null> {
  let sent = false;
  let both = false;
  let posted: Promise<ActivityCoresPayload | null> | null = null;
  const applied = Promise.resolve().then(() => {
    sent = true;
    return readCores(both ? undefined : "applied");
  });
  const parts = {
    applied,
    get posted() {
      if (!posted) {
        both = !sent;
        posted = sent ? readCores("posted") : applied;
      }
      return posted;
    },
  };
  const entry: NonNullable<typeof inFlight> = {
    userId,
    parts,
    get whole() {
      return Promise.all([parts.posted, applied]).then(([a, b]) => mergeParts(a, b));
    },
    doneAt: null,
    served: new Set<ActivityCorePart>(["applied"]),
  };
  inFlight = entry;
  void applied.then((payload) => settle(entry, payload));
  return applied;
}

/** The cores read through supabase-js: one part, or (none named) every key, p_parts left out. Never rejects. */
function readCores(part?: ActivityCorePart): Promise<ActivityCoresPayload | null> {
  return (async () => {
    try {
      const res = await supabase.rpc("get_my_activity_cores", {
        p_job_columns: [...POSTED_JOB_COLUMNS],
        p_application_columns: [...APPLICATION_READABLE_COLUMN_LIST],
        p_application_job_columns: [...APPLICATION_JOB_COLUMNS],
        ...(part ? { p_parts: [part] } : {}),
      });
      if (res?.error) {
        const code = String((res.error as { code?: string }).code ?? "");
        const quiet = isMissingRpcNamed(res.error, "get_my_activity_cores") || QUIET_COLUMN_CODES.has(code);
        if (!quiet && !isNetworkFailure(res.error)) {
          report(res.error, { severity: "warning", tags: { source: "activityCores.fetch" } });
        }
        return null;
      }
      return hasKeys(res?.data, part ? PART_KEYS[part] : KEYS) ? res.data : null;
    } catch (e) {
      // A thrown call (a dropped connection inside supabase-js) is the old reads' to retry and report.
      if (!isNetworkFailure(e)) report(e, { severity: "warning", tags: { source: "activityCores.fetch" } });
      return null;
    }
  })();
}

/** The offer-target rows as fetchJobOfferTargets maps them: job id -> offered Helpr. */
export function offerTargetMap(rows: ActivityCoresPayload["offer_targets"]): Map<string, string> {
  const out = new Map<string, string>();
  for (const row of rows) if (row?.job_id && row?.offered_to_helper_id) out.set(row.job_id, row.offered_to_helper_id);
  return out;
}

/** A posted-part answer that says it is the lean set (get_my_activity_cores p_parts {posted_lean}). */
const isLeanPosted = (v: unknown): v is ActivityCoresPayload =>
  hasKeys(v, PART_KEYS.posted) && (v as { posted_lean?: unknown }).posted_lean === true;

/**
 * Q2812 (Builder 2, 2026-11-15): Home's LEAN posted core. Home's to-dos, Next up, Coming up and counts, and the nav badge
 * on every signed-in page, act only on a posted job that can still need someone; the whole posted core carried every
 * job the member ever posted (the cwv-lab poster: 831 jobs, 176,572 bytes gzip). get_my_activity_cores p_parts
 * {posted_lean} (20261115173740) returns the posted keys for exactly those jobs: not completed or cancelled, or a
 * finished one that still files under Needs you (a chargeback, a failed payment on a job not cancelled, an open
 * back-out notice to me). Activity's Posted tab keeps the whole list (fetchActivityCores).
 *
 * Its own read, never shared with the whole one (a lean answer must never stand in for the whole list). Taken from the
 * entry's /home read when one was sent (src/boot/activityCoresPrefetch.ts). Null on any failure, an older database
 * (bad_parts, 22023, before the migration) included: the caller then reads the whole posted core as before.
 */
export function fetchLeanPostedCores(userId: string): Promise<ActivityCoresPayload | null> {
  const boot = takeLeanPostedPrefetch(userId);
  return (async () => {
    if (boot) {
      const early = await boot.catch(() => null);
      if (isLeanPosted(early)) return early;
    }
    try {
      const res = await supabase.rpc("get_my_activity_cores", {
        p_job_columns: [...POSTED_JOB_COLUMNS],
        p_application_columns: [...APPLICATION_READABLE_COLUMN_LIST],
        // The lean part computes no applied keys, so it sends no applied-job columns.
        p_parts: ["posted_lean"],
      });
      if (res?.error) {
        const code = String((res.error as { code?: string }).code ?? "");
        // 22023 bad_parts: a database without the lean part yet (before db-deploy). Expected; the whole read answers.
        const quiet = isMissingRpcNamed(res.error, "get_my_activity_cores") || QUIET_COLUMN_CODES.has(code) || code === "22023";
        if (!quiet && !isNetworkFailure(res.error)) {
          report(res.error, { severity: "warning", tags: { source: "activityCores.fetchLean" } });
        }
        return null;
      }
      return isLeanPosted(res?.data) ? res.data : null;
    } catch (e) {
      // A thrown call (a dropped connection inside supabase-js): the whole read answers, with its own retries.
      if (!isNetworkFailure(e)) report(e, { severity: "warning", tags: { source: "activityCores.fetchLean" } });
      return null;
    }
  })();
}
