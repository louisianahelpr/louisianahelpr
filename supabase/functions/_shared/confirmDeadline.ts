import { jobLocalMidnightMs, jobLocalStartMs } from "./cancellationFee.ts";

/**
 * ONE rule for the Helpr's day-before "Confirm you'll be at the job", enforced
 * and displayed (docs/JOB-LIFECYCLE.md, approved by the owner 2026-10-08).
 *
 * THE RULE.
 *   - The window OPENS at midnight the day before the job (`date_needed` is a
 *     bare DATE; midnight is resolved in America/Chicago, see below). Before
 *     that the Helpr's primary is the same button, greyed, saying when it turns
 *     on (contract step 4); from then on it is live (step 5).
 *   - The answer is owed until CONFIRM_DEADLINE_HOURS_BEFORE_START hours before
 *     the job's START (owner's answer 1: "if they don't, 2 hrs before it's
 *     reposted"). `sweep_confirm_reminders_and_repost` (migration
 *     20261008205730) reposts at that instant; the card prints it.
 *
 * Q1647: this file used to say the window closed 12 hours after it opened (noon
 * the day before) while the card and the SQL sweep said 2 hours before the
 * start, so `auto-expire-jobs` could reopen a job a day and a half before the
 * deadline the Helpr was shown. There is one deadline now, and
 * src/test/confirmDeadlineOneRule.test.ts fails if the SQL sweep's interval,
 * the card or the edge function stops agreeing with it.
 *
 * TIMEZONE. Deliberately NOT `toISOString().slice(0, 10)`. `date_needed` is a
 * bare `YYYY-MM-DD` that only means anything in Louisiana's zone. Both instants
 * resolve through the DST-correct, explicitly-zoned helpers the cancellation
 * ladder uses (`jobLocalMidnightMs`, and `jobLocalStartMs`, the twin of the SQL
 * `(date_needed + COALESCE(start_time, '00:00')) AT TIME ZONE
 * 'America/Chicago'`), so the cron (Deno, UTC), the database and the browser
 * compute the identical instant.
 */
export const CONFIRM_DEADLINE_HOURS_BEFORE_START = 2;
/** A description of the ordinary day only: the window opens at the previous
 *  CALENDAR day's midnight, which is 23 or 25 hours on the two DST days. */
export const CONFIRM_OPENS_HOURS_BEFORE = 24;

const HOUR_MS = 3_600_000;

/**
 * The calendar day before `dateNeeded`, as another bare `YYYY-MM-DD`.
 *
 * Done on the DATE, not by subtracting 24h from the job's midnight epoch —
 * because two days a year are not 24 hours long. Central's spring-forward day
 * is 23 hours, so `midnight(Mar 9) − 24h` is 23:00 on Mar 7, not midnight on
 * Mar 8; the fall-back day is 25 hours and lands on 01:00. Caught by
 * `confirmDeadline.boundary.test.ts`, which asserts the wall clock rather than
 * an offset. `Date.UTC` is safe here precisely because it is pure calendar
 * arithmetic with no zone in it — the zone is applied afterwards, once, by
 * `jobLocalMidnightMs`.
 */
function previousDay(dateNeeded: string): string {
  const [y, m, d] = dateNeeded.split("-").map(Number);
  const prev = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) - 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}-${String(prev.getUTCDate()).padStart(2, "0")}`;
}

/** Epoch ms at which the confirm control turns on — midnight the day before. */
export function confirmOpensMs(dateNeeded: string): number {
  return jobLocalMidnightMs(previousDay(dateNeeded));
}

/**
 * FTU-1728: a Helpr hired close to the start (posters can hire up to 15 minutes before it) always gets this long to
 * tap Confirm after the hire, never past the start. Without it, a Helpr hired 2h09m before a job had 9 minutes, and
 * one hired inside 2 hours was reposted by the next 5-minute sweep and told they "didn't confirm". The SQL sweep
 * (sweep_confirm_reminders_and_repost) uses the same 1 hour.
 */
export const CONFIRM_GRACE_AFTER_HIRE_MINUTES = 60;

/**
 * JOB-236 (owner Q1 answer A): a Helpr hired this close to the start (or later) is never reposted by the sweep; it asks
 * them to confirm every 30 minutes instead (20261216002531: v_late, interval '2 hours 30 minutes'). Their deadline is
 * the start, so no line promises a repost (train audit-highs-1215, lh-money-escrow review). A time moved inside this
 * window, and the extra hour after an outage, are only known to the server: ConfirmHire's `confirm_due_at`.
 */
export const CONFIRM_NO_REPOST_INSIDE_MINUTES = 150;

/**
 * What the deadline is counted from, as a job row carries it (job_confirm_rule, 20261228154117): the offer
 * (`accepted_at`) and the Helpr's yes (`helper_confirmed_at`), whichever is later, and the server's own answer when the
 * screen has read it (my_confirm_deadlines).
 */
export interface ConfirmHire {
  accepted_at?: string | null;
  helper_confirmed_at?: string | null;
  confirm_due_at?: string | null;
}

/**
 * Epoch ms by which the Helpr must have confirmed: CONFIRM_DEADLINE_HOURS_BEFORE_START
 * before the job's start. A null `startTime` is midnight of the job day, as in
 * the SQL sweep's `COALESCE(start_time, '00:00')`.
 *
 * FTU-1728: pass the job (ConfirmHire) and a late hire's deadline moves to CONFIRM_GRACE_AFTER_HIRE_MINUTES after the
 * hire, capped at the start (the SQL: LEAST(start, GREATEST(start - 2 hours, settled + 1 hour))). A job whose deadline
 * is its start is never reposted. The server's own answer is never earlier than this one (it knows more reasons to
 * wait), so the later of the two counts, and one read before the time moved can't promise a repost that won't come.
 */
export function confirmDeadlineMs(dateNeeded: string, startTime: string | null, hire?: ConfirmHire | null): number {
  const startMs = jobLocalStartMs(dateNeeded, startTime);
  const ruleMs = startMs - CONFIRM_DEADLINE_HOURS_BEFORE_START * HOUR_MS;
  const known = (iso: string | null | undefined): number => {
    const ms = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(ms) ? ms : -Infinity;
  };
  const hiredMs = Math.max(known(hire?.accepted_at), known(hire?.helper_confirmed_at));
  if (hiredMs > startMs - CONFIRM_NO_REPOST_INSIDE_MINUTES * 60_000) return startMs;
  return Math.min(startMs, Math.max(ruleMs, hiredMs + CONFIRM_GRACE_AFTER_HIRE_MINUTES * 60_000, known(hire?.confirm_due_at)));
}

/**
 * True when the sweep reposts at `deadlineMs`: it reposts only a deadline before the start (`v_due < r.starts_at`), so
 * a deadline that is the start (a spared or very late hire) is never a repost.
 */
export function confirmReposts(deadlineMs: number, dateNeeded: string, startTime: string | null): boolean {
  return deadlineMs < jobLocalStartMs(dateNeeded, startTime);
}
