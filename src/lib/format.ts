import { WEEKDAY_LABELS, recurringVisitDates } from "@/lib/recurringSchedule";

/**
 * Shared price/currency formatting helpers.
 *
 * `formatPrice` is the single source of truth for rendering a dollar
 * amount the way the job cards do: always whole dollars, no decimals
 * ("$85", and 114.40 -> "$114"). This mirrors the canonical logic in
 * `src/components/dashboard/JobCard.tsx` so every surface that shows a
 * price reads identically.
 *
 * The returned string does NOT include a leading "$" — callers prepend it
 * (often inside JSX like `${formatPrice(n)}`) so they keep control over
 * styling around the glyph.
 */
/**
 * Cents-exact sibling of `formatPrice`, for lines that SHOW THE ARITHMETIC —
 * fee breakdowns, payout splits, receipts.
 *
 * `formatPrice` rounds to whole dollars, which is right for a headline figure
 * and wrong here: a 10% cut of $25 rendered as "-$3" instead of "-$2.50",
 * overstating the platform's take by 50c in the one place a user is checking
 * our maths. A breakdown that doesn't add up is worse than one with cents in
 * it. Whole amounts still print clean ("$25", not "$25.00").
 */
/**
 * Whole dollars, ROUNDED DOWN — for figures that are a PAYOUT to someone.
 *
 * `formatPrice` rounds to nearest, which can make a payout read HIGHER than
 * the amount that actually lands: an $83.60 take-home renders "$84", promising
 * 40c the helpr never receives. A payout figure may never read above the
 * payout, so payout headlines floor instead of rounding.
 *
 * Use for take-home / net / payout. Use `formatPrice` for a gross budget (a
 * number the poster typed, not money owed to anyone) and `formatPriceExact`
 * for breakdowns that must visibly add up.
 */
/**
 * The display form of an unread count wherever it is shown as a badge or a
 * count pill: the digits up to 99, then "99+". One function so the bell and
 * the notification panel's Unread segment cannot abbreviate differently (the
 * bell said "99+" while the segment printed the true total).
 */
export function formatUnreadBadge(n: number): string {
  return n > 99 ? "99+" : String(n);
}

export function formatPriceFloor(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  // Round to a whole cent BEFORE flooring, exactly as the transfer does
  // (`roundPayoutDownCents`, Q236): float noise like 17.999999999 is an $18
  // payout, and must not read "$17".
  return Math.floor(Math.round(amount * 100) / 100).toLocaleString("en-US");
}

export function formatPriceExact(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  const cents = Math.round(amount * 100);
  const hasFraction = cents % 100 !== 0;
  return (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

/**
 * Canonical date formatter for job timestamps (created_at, completed_at, etc.).
 * Produces "Jun 18, 2026" — short month + day + year, locale-stable.
 * Use this instead of bare `toLocaleDateString()` so every surface matches.
 *
 * Named `formatTimestamp` to distinguish it from `formatJobDate` in
 * `@/lib/dateUtils`, which formats the date_needed DATE column
 * (YYYY-MM-DD) with a weekday prefix ("Mon, Jun 22").
 */
/**
 * A bare DATE column ("2026-10-07") is a calendar day, not an instant:
 * `new Date("2026-10-07")` reads it as UTC midnight, which is the evening of
 * Oct 6 in Louisiana (Q405). Parse date-only strings as the local day; hand
 * everything else (timestamps, Date objects) through unchanged.
 */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
function toDisplayDate(date: string | Date): Date {
  if (typeof date !== "string") return date;
  const m = DATE_ONLY.exec(date);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(date);
}

export function formatTimestamp(date: string | Date | null | undefined): string {
  if (!date) return "";
  const d = toDisplayDate(date);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Compact relative date — "Jun 13" within the current year, "Jun 13, 2025"
 * for prior years. Year is appended only when the date falls outside the
 * current year, so recent activity stays terse while older entries still
 * disambiguate. Use for dense activity/review lists; use `formatTimestamp`
 * when the year must always show.
 */
export function formatShortDate(date: string | Date | null | undefined): string {
  if (!date) return "";
  const d = toDisplayDate(date);
  if (isNaN(d.getTime())) return "";
  const opts: Intl.DateTimeFormatOptions =
    d.getFullYear() === new Date().getFullYear()
      ? { month: "short", day: "numeric" }
      : { month: "short", day: "numeric", year: "numeric" };
  return d.toLocaleDateString("en-US", opts);
}

export function formatPrice(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  // Work in integer cents to avoid binary float artifacts (e.g. 85.1 →
  // "85.10" rather than "85.099999…"), then group thousands so amounts
  // ≥ $1,000 read as "1,524" not "1524".
  // WHOLE DOLLARS. Prices round to the nearest dollar rather than carrying
  // cents: a fee-derived net like 114.40 read as false precision next to a
  // budget the poster typed as a round "$130", and every card ended up with a
  // ragged mix of "$95" and "$114.40".
  //
  // Rounding is DISPLAY ONLY — nothing here touches what Stripe moves.
  //
  // NOT for the helper's net take-home. That 49c of drift rounds UP half the
  // time, so "You earn $84" was quoting an $83.60 payout while the apply
  // sheet's breakdown (exact, because it must add up) quoted $83.60 — the same
  // job answering "what do I get paid" twice. Take-home surfaces use
  // `formatPriceExact`; see the note in `JobPrice`. This stays the formatter
  // for gross budgets — a number the poster typed, not a payout.
  return Math.round(amount).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

/**
 * Humanize a snake_case category slug for display: "yard_work" → "Yard work".
 *
 * Single source of truth so every surface that renders a category reads the
 * same way (sentence case — first letter capitalized, the rest lowercased),
 * instead of the mix of CSS `capitalize`, raw lowercase, and per-word
 * Title Case that drifted across analytics/parish/wrapped/reports views.
 */
export function formatCategory(category: string): string {
  const spaced = category.replace(/_/g, " ").trim();
  if (spaced.length === 0) return spaced;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

const RECURRENCE_LABELS: Record<string, string> = {
  daily: "Daily",
  weekly: "Weekly",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
};

/**
 * Human-readable label for a job's `recurrence_interval` enum value.
 * Raw values like "weekly" read as "Every weekly" when concatenated with
 * "Every "; this maps them to grammatically correct phrases.
 */
export function formatRecurrenceInterval(interval: string | null | undefined): string {
  if (!interval) return "Recurring";
  return RECURRENCE_LABELS[interval] ?? "Recurring";
}

/**
 * Season-aware label for the year-in-review feature.
 *
 * "Wrapped" frames the feature as a completed year-in-review, but it's shown
 * year-round — calling a half-finished year "Wrapped" in June reads as a bug.
 * Only call it "Wrapped" once the year is actually wrapping up (December);
 * the rest of the year it's "so far" — an in-progress tally.
 *
 * @param now - injectable clock for tests; defaults to the current date.
 * @returns `{ year, isYearEnd, noun, title }` where `noun` is "year in review" in
 *   December else "so far", and `title` is `"${year} ${noun}"`.
 */
export function wrappedSeasonLabel(now: Date = new Date()): {
  year: number;
  isYearEnd: boolean;
  noun: string;
  title: string;
} {
  const year = now.getFullYear();
  const isYearEnd = now.getMonth() === 11; // December
  // Fix queue 1203 V-431: "year in review", not "Wrapped" (Spotify's word; next to the gift icon it read as gift wrap).
  const noun = isYearEnd ? "year in review" : "so far";
  return { year, isYearEnd, noun, title: `${year} ${noun}` };
}

/** The series fields every job row (and the open_jobs_browse view) carries. */
export interface SeriesFields {
  date_needed?: string | null;
  recurrence_interval?: string | null;
  recurrence_days?: readonly number[] | null;
  recurrence_weeks?: number | null;
  recurrence_end_date?: string | null;
}

/**
 * "Weekly · 4 visits until Nov 21": what a Repeats job asks of a Helpr, in one line (audit 2026-10-29 A2-C41:
 * the browse card, the apply sheet, "Application sent" and the poster's Hire dialog showed one date, so a Helpr
 * agreed to four visits having seen one). The visits are counted by the same rule the post saved them with
 * (recurringVisitDates: the first visit is date_needed). Null for a one-time job.
 */
/**
 * JOB-518 (audit 1216): how many visits a series asks for, or null for a one-time job or a series without its days.
 * The job sheet says "for each visit · 12 visits" under the pay, since the figure is per visit.
 */
export function seriesVisitCount(job: SeriesFields): number | null {
  const days = job.recurrence_days ?? [];
  if (!job.date_needed || days.length === 0) return null;
  const n = recurringVisitDates(job.date_needed, days, job.recurrence_weeks ?? 0).length;
  return n > 0 ? n : null;
}

export function seriesSummary(job: SeriesFields): string | null {
  const days = job.recurrence_days ?? [];
  if (!job.date_needed || days.length === 0) return null;
  const visits = recurringVisitDates(job.date_needed, days, job.recurrence_weeks ?? 0);
  const last = visits[visits.length - 1] ?? job.recurrence_end_date ?? null;
  // JOB-517 (audit 12-03): a day-set series names its days. The form never set the interval from the day picker, so
  // a Mon/Wed/Fri series read "Weekly" to the Helpr deciding whether to take it.
  const label = days.map((d) => WEEKDAY_LABELS[d] ?? "").filter(Boolean).join(", ") || formatRecurrenceInterval(job.recurrence_interval);
  const count = visits.length > 0 ? ` · ${visits.length} visit${visits.length === 1 ? "" : "s"}` : "";
  const until = last ? ` until ${formatShortDate(last)}` : "";
  return `${label}${count}${until}`;
}
