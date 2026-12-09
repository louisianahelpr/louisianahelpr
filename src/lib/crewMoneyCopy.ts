/**
 * JOB-511 (deep audit 12-03): ONE money-back sentence for a crew's empty spot and for an unfilled series date.
 *
 * Five crew surfaces said five things ("the unfilled shares back", "most of that share", "most of their share",
 * "refunded to you once the job is done"). What really happens (process-scheduled-payouts refundUnfilledCrewShares):
 * the empty spot's share comes back after the job, less its pro-rata part of Stripe's card fee. The audit asked to name
 * that fee; the owner's 2026-10-25 rule is that members never see a fee name ("most of it comes back to your card",
 * guard src/test/membersSeeNoFeeWords.test.ts), so the sentence keeps "most" and says where it goes and when. Every
 * surface reads these functions, and the start notice (start_underfilled_crews) restates CREW_SHARE_BACK word for word.
 * Guard: src/test/fixQueue1203/q4-74.test.tsx.
 */
import { wordInLang } from "@/lib/i18n/inLang";

export const CREW_SHARE_BACK = "Most of an empty spot's share comes back to your card after the job.";
export const CREW_NO_SHOW_SHARE_BACK = "Most of their share comes back to your card after the job.";
export const SERIES_DATE_BACK = "A date nobody takes isn't charged. If it was already paid, most of it comes back to your card.";

/** An empty crew spot's money, for the poster (Post a job, roster, How crew jobs work). */
export const crewShareBack = (): string => wordInLang("jw.crewShareBack", CREW_SHARE_BACK);
/** A no-show member's share, for the poster (the no-show dialog, its toast, How crew jobs work). */
export const crewNoShowShareBack = (): string => wordInLang("jw.crewNoShowShareBack", CREW_NO_SHOW_SHARE_BACK);
/** An unfilled visit of a series, for the poster (Post a job's split choice, the Visit dates panel). */
export const seriesDateBack = (): string => wordInLang("jw.seriesDateBack", SERIES_DATE_BACK);
