/**
 * reviewSla — the one place the account-review turnaround is written down.
 *
 * Why this exists: /account-pending stated the SLA TWICE, with two different
 * numbers. The hero said "24–48 hours" and the banner directly beneath it said
 * "under 2 hours"; the banner had been written to replace the hero line and the
 * hero line was never deleted, so both shipped and both always rendered (the
 * "Final admin review" step is never marked done, so that screen's progress can
 * never reach 100% and the banner's `progressPct < 100` guard is always true).
 * A third hardcoded "24–48 hours" sat in the dashboard's pending-review banner.
 * Someone waiting on approval read all three and had no idea which was true.
 *
 * "Under 2 hours" is the surviving number — it is the newer, business-hours-
 * calibrated copy the banner comment describes. Import it; never re-type it.
 */

/** Typical review turnaround, phrased to drop straight into a sentence. */
export const REVIEW_SLA = "under 2 hours";

/**
 * The credential (license and insurance) review window. Not REVIEW_SLA: that is the ACCOUNT review turnaround.
 * The Licenses & insurance screen says this window twice, in the rejection banner and in the business-name
 * confirm, so both read it from here and can never give two different times (fix queue 1203 FTU-0660).
 * Phrased to follow "review it" / "usually". Change the English and Spanish together.
 */
export const CREDENTIAL_REVIEW_WINDOW = "within one business day";
export const CREDENTIAL_REVIEW_WINDOW_ES = "en un día hábil";
