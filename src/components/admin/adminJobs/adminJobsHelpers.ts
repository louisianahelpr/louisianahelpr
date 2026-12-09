import { safeStorage } from "@/lib/safeStorage";
import type { Job } from "./types";
import { isPastDue } from "@/lib/jobDate";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { MAX_JOB_BUDGET_DOLLARS, formatDollarsWhole } from "@/lib/moneyLimits";
import { LISTED_PAYMENT_STATUSES } from "../../../../supabase/functions/_shared/listedPaymentStatus";

const RESOLVED_FLAGS_KEY = "admin_resolved_job_flags";

export const getResolvedFlags = (): Set<string> => {
  try { return new Set(JSON.parse(safeStorage.getItem(RESOLVED_FLAGS_KEY) || "[]")); }
  catch { return new Set(); }
};

export const saveResolvedFlags = (set: Set<string>) => {
  safeStorage.setItem(RESOLVED_FLAGS_KEY, JSON.stringify([...set]));
};

/**
 * The one auto-flag that is a STALENESS signal rather than a moderation
 * concern. Everything else in `detectFlags` is a reason to look at a human's
 * behaviour — spam keywords, a phone number in the description, a budget that
 * makes no sense. "Date needed is in the past" just means the calendar moved.
 *
 * It is also, by a wide margin, the most common flag: on prod every one of the
 * 20 jobs in the queue carried it and nothing else, so the moderation list
 * rendered twenty identical red banners down the page. Twenty alarms that are
 * all the same alarm is not twenty alarms, it is wallpaper — and it buried the
 * one card that had a real flag on it. Split out here so the list can render it
 * as a quiet amber note, keep the destructive treatment for actual moderation
 * flags, and sort staleness-only rows to the bottom.
 */
export const STALE_DATE_FLAG = "Date needed is in the past";

/**
 * A job that is OPEN in the marketplace with no money behind it.
 *
 * `useJobSubmit`'s `cleanupOrphanJob` names the failure exactly: a job whose
 * payment setup failed and whose cleanup DELETE then matched zero rows leaves
 * "an orphan in the marketplace with NO escrow behind it — browsable,
 * applicable-to, and impossible to pay out". That cleanup is best-effort by
 * design (it must not throw over the error that triggered it), so when it does
 * not land, nothing else notices. Helpers apply to the job, spend a pitch on
 * it, and the job can never be awarded.
 *
 * Until now the class was invisible: the admin Jobs queue flagged spam
 * keywords, odd budgets and past dates — every signal about a HUMAN — and had
 * nothing at all for "the platform's own checkout dropped this on the floor".
 * An operator could only find one by reading raw rows.
 */
export const GHOST_JOB_FLAG = "Open with no escrow behind it";

/**
 * Payment states that mean money is genuinely committed to the job.
 *
 * Derived from `jobs_payment_status_check`, whose full admitted set is
 * unpaid · escrow · payout_pending · released · refunded · cancelled ·
 * abandoned · failed · chargeback · cancelling. Only these three mean funds
 * exist; every other value on an OPEN job means the listing is live and the
 * money is not. Listed as the FUNDED set rather than as a blocklist on
 * purpose: a new payment state added later defaults to "not funded", which is
 * the safe direction for a detector whose whole job is to notice absence.
 */
// Q2399: a held card (payment_status 'held') is a completed checkout, not a ghost.
const FUNDED_PAYMENT_STATUSES = new Set<string>(LISTED_PAYMENT_STATUSES);

/**
 * Grace period before an unfunded open job counts as a ghost.
 *
 * A job row is inserted BEFORE Stripe Checkout completes — that ordering is
 * the design, not a bug — so for a few minutes after posting, `open` +
 * `unpaid` is simply a checkout in flight and flagging it would make the queue
 * cry wolf on every healthy post. Thirty minutes is far longer than any real
 * checkout and far shorter than the hourly sweeps, so a genuinely stranded row
 * is named while an in-progress one is left alone.
 */
export const GHOST_GRACE_MINUTES = 30;

/**
 * True when this job is live to helpers but has no funds behind it, and has
 * been that way long enough that a checkout cannot still be running.
 */
export function isGhostJob(job: Pick<Job, "status" | "payment_status" | "created_at">): boolean {
  if (job.status !== "open") return false;
  // A null payment_status is unfunded, not unknown — the column is only ever
  // written by the payment path.
  if (FUNDED_PAYMENT_STATUSES.has(job.payment_status ?? "")) return false;
  if (!job.created_at) return false;
  const ageMs = Date.now() - new Date(job.created_at).getTime();
  return Number.isFinite(ageMs) && ageMs > GHOST_GRACE_MINUTES * 60_000;
}

/** Moderation flags only — the staleness signal removed. */
export const moderationFlags = (flags: string[] | undefined): string[] =>
  (flags ?? []).filter((f) => f !== STALE_DATE_FLAG);

/** True when the only thing wrong with this job is that its date has passed. */
export const isStaleOnly = (flags: string[] | undefined): boolean =>
  !!flags?.includes(STALE_DATE_FLAG) && moderationFlags(flags).length === 0;

// ─── The job's next date (owner report 11-03) ─────────────
/**
 * A job under way can continue on another day (job_continue_days, owner 2026-11-01). Job 7b1da54b was dated Sun 11/1
 * with an agreed Thu 11/5 continue day, and Admin → Jobs said "Date needed has passed" and counted it stale-dated,
 * because the card and the stale check read only jobs.date_needed. The next date is the latest OPEN continue day
 * (status 'set', not closed), else date_needed. Admins read job_continue_days since 20261103212624.
 */
export type ContinueDayRow = { job_id: string; new_date: string; status: string; closed_at: string | null };

/** Pure: job id -> the latest open continue day's date ('set' and not closed). */
export function openContinueDates(rows: readonly ContinueDayRow[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.status !== "set" || r.closed_at) continue;
    const prev = out.get(r.job_id);
    if (!prev || r.new_date > prev) out.set(r.job_id, r.new_date);
  }
  return out;
}

/** Every open continue day, for Admin → Jobs. A failed read is reported and reads as none (the card falls back to date_needed). */
export async function fetchOpenContinueDates(): Promise<Map<string, string>> {
  try {
    const { data, error } = await supabase.from("job_continue_days").select("job_id, new_date, status, closed_at").eq("status", "set").is("closed_at", null);
    if (error) report(error, { severity: "warning", tags: { source: "AdminJobs.continueDays" } });
    return openContinueDates((data ?? []) as ContinueDayRow[]);
  } catch (e) {
    // A thrown read must not blank the job list it only enriches: report it, and every card falls back to date_needed.
    report(e, { severity: "warning", tags: { source: "AdminJobs.continueDays" } });
    return new Map();
  }
}

/** The date Admin → Jobs shows and checks: the open continue day when there is one, else date_needed. */
export const nextJobDate = (job: Pick<Job, "date_needed">, continueDate?: string | null): { date: string; continues: boolean } =>
  continueDate ? { date: continueDate, continues: true } : { date: job.date_needed, continues: false };

// ─── Auto-flag logic ──────────────────────────────────────
export function detectFlags(job: Job, continueDate?: string | null): string[] {
  const flags: string[] = [];
  const desc = (job.description || "").toLowerCase();
  const title = (job.title || "").toLowerCase();
  const combined = `${title} ${desc}`;

  // Above the shared price cap ($1,000 since Q202): a new job cannot be posted
  // there (jobs_budget_range), so this flags a row that predates the cap.
  if (job.budget > MAX_JOB_BUDGET_DOLLARS) {
    flags.push(`Budget above the ${formatDollarsWhole(MAX_JOB_BUDGET_DOLLARS)} cap ($${job.budget})`);
  }

  // Suspiciously low budget with long hours
  if (job.budget <= 10 && (job.estimated_hours || 0) >= 4) flags.push("Very low pay for estimated hours");

  // Spam / scam keywords
  const spamWords = ["cashapp", "venmo", "zelle", "wire transfer", "western union", "crypto", "bitcoin", "pay outside", "off platform", "cash only", "gift card", "send money", "wire me", "advance payment"];
  for (const word of spamWords) {
    if (combined.includes(word)) {
      flags.push("Contains suspicious payment keyword: \"" + word + "\"");
      break;
    }
  }

  // Personal info patterns
  const phoneRegex = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/;
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  if (phoneRegex.test(combined)) flags.push("Contains phone number in description");
  if (emailRegex.test(combined)) flags.push("Contains email in description");

  // Very short/empty description
  if (desc.trim().length < 10) flags.push("Description too short or vague");

  // Excessive caps (yelling)
  const upperCount = (job.description || "").replace(/[^A-Z]/g, "").length;
  const totalAlpha = (job.description || "").replace(/[^a-zA-Z]/g, "").length;
  if (totalAlpha > 20 && upperCount / totalAlpha > 0.7) flags.push("Excessive caps (possible spam)");

  // Date in the past — BOTH SIDES in the platform's zone.
  //
  // This compared `new Date(date_needed)`, which is UTC midnight for a bare
  // YYYY-MM-DD, against `new Date(new Date().toDateString())`, which is LOCAL
  // midnight. In Central those are 00:00Z and 05:00Z, so a job dated TODAY was
  // always "earlier than today" and the moderation queue flagged every
  // same-day job as overdue. Eight active jobs dated today on prod, zero
  // actually past.
  // Owner report 11-03: a job continuing on another day is dated by that day, not by its first date.
  if (isPastDue(nextJobDate(job, continueDate).date)) {
    flags.push(STALE_DATE_FLAG);
  }

  // Platform-integrity, not moderation: this one is about OUR checkout, not
  // about the poster. It stays in the moderation set (so the row surfaces in
  // the default Flagged queue rather than needing to be gone looking for) and
  // the Ghosts tab gives the class its own view.
  if (isGhostJob(job)) flags.push(GHOST_JOB_FLAG);

  return flags;
}


/**
 * ACTIVE: a real job someone paid for that is not finished or called off
 * (owner, 2026-10-09: "an active filter bc rn I only want to see the real jobs
 * that were paid and be able to click to see how many applicants"). Money
 * held (escrow) or on its way out (payout_pending); status anything but
 * completed / cancelled; never a test row. Measured on prod 2026-10-09: 4 jobs
 * (3 open + 1 in progress), against 25 rows on the old All tab.
 */
// Design audit area 10 #1 (11-18): Active said "No active jobs" while All listed 4 open jobs whose card is on hold
// ('held', Q2399: a completed checkout whose money is authorised, not yet captured). Admin filter only.
const ACTIVE_PAYMENT_STATUSES = ["escrow", "payout_pending", "held"] as const;
const FINISHED_STATUSES = ["completed", "cancelled"];
export function isActivePaidJob(job: { status: string | null; payment_status: string | null; is_seed: boolean | null }): boolean {
  return (
    job.is_seed !== true &&
    (ACTIVE_PAYMENT_STATUSES as readonly string[]).includes(job.payment_status ?? "") &&
    !FINISHED_STATUSES.includes(job.status ?? "")
  );
}

/** The job statuses whose flags count as open work in the Flagged tab (NOID-24, M5). */
export const FLAG_LIVE_STATUSES: ReadonlySet<string> = new Set(["open", "accepted", "in_progress"]);

/** After an admin cancels a job whose card is only on hold: the row reads cancelled / cancelled without a reload. */
export function withHeldJobCancelled(jobs: Job[], id: string): Job[] {
  return jobs.map((j) => j.id === id
    ? { ...j, status: "cancelled" as Job["status"], payment_status: "cancelled" as Job["payment_status"] }
    : j);
}

/** JOB-563: after an admin pays a stuck job's Helpr: the row reads completed / payout pending without a reload. */
export function withStuckHelprPaid(jobs: Job[], id: string): Job[] {
  return jobs.map((j) => j.id === id
    ? { ...j, status: "completed" as Job["status"], payment_status: "payout_pending" as Job["payment_status"] }
    : j);
}
