import { wordInLang } from "@/lib/i18n/inLang";
import type { BackoutNotice } from "@/lib/backoutNotices";
import { jobOfferCutoff, OFFER_MIN_LEAD_MINUTES } from "@/lib/offerDeadline";

/*
 * The red banner's words (BackoutBanner.tsx), in their own module (12-17 jobs train, Q178): backoutNotices.ts is in
 * Home's first-screen reach (the to-do list's backout reads), and these sentences only ever draw on a job card.
 */

/** What the poster can do with a job a Helpr backed out of: pay again, pick a new date, or hire someone else. */
export type JobReopenState = "unpaid" | "late" | "open";

/** The same rule, in the same order, as job_reopen_state() in SQL (MSG-01, 20261226052718). */
export function jobReopenState(job: { payment_status?: string | null; date_needed?: string | null; start_time?: string | null }, nowMs: number = Date.now()): JobReopenState {
  if (job.payment_status === "failed") return "unpaid";
  const cutoff = jobOfferCutoff(job.date_needed, job.start_time);
  return cutoff && cutoff.getTime() <= nowMs + OFFER_MIN_LEAD_MINUTES * 60_000 ? "late" : "open";
}

/**
 * The banner's words. They say the same thing as the email and the repeat push (backout_notice_text_now() in SQL) for the
 * same state, in fewer words: the card already names the job. `newDateLineFollows`: the line under this one already says
 * until when to pick a new date, so it is not said twice.
 */
export function backoutBannerText(n: Pick<BackoutNotice, "backout_kind" | "actor_name">, visit = false, state: JobReopenState = "open", newDateLineFollows = false): string {
  // JOB-441: in the member's language (jw.bo.*), the same English as before.
  const name = n.actor_name;
  const w = (key: string, named: string, anon: string) =>
    name ? wordInLang(key, named.replace("{name}", name), { name }) : wordInLang(`${key}Anon`, anon);
  const tooLate = () => wordInLang("jw.bo.tooLate", "It's too late to hire someone else for that time.")
    + (newDateLineFollows ? "" : ` ${wordInLang("jw.bo.pickDate", "Pick a new date to keep it.")}`);
  // "It's open to everyone again" is only true of an open job.
  const next = () => state === "unpaid"
    ? wordInLang("jw.bo.payAgain", "Your payment for this job didn't go through, so nobody can be hired yet. Open the job to pay again.")
    : tooLate();
  // JOB-419: one visit of a series is not "this job", and nobody has to apply for it: the date is offered on.
  if (visit) {
    // As in SQL: only "offer the date to someone new" can be out of date.
    const lateVisit = () => wordInLang("jw.bo.visitTooLate", "It's too late to find someone else for that day.");
    if (state === "late") {
      switch (n.backout_kind) {
        case "offer_declined":
          return `${w("jw.bo.visitDeclinedLead", "{name} declined this visit.", "The Helpr declined this visit.")} ${lateVisit()}`;
        case "offer_expired":
          return `${wordInLang("jw.bo.visitExpiredLead", "Your offer for this visit expired without an answer.")} ${lateVisit()}`;
        case "helper_cancelled":
          return `${w("jw.bo.visitHelprCancelledLead", "{name} cancelled this visit and won't be coming.", "Your Helpr cancelled this visit and won't be coming.")} ${lateVisit()}`;
        case "helper_unconfirmed":
          return `${w("jw.bo.visitUnconfirmedLead", "{name} didn't confirm this visit.", "Your Helpr didn't confirm this visit.")} ${lateVisit()}`;
      }
    }
    switch (n.backout_kind) {
      case "offer_declined":
        return w("jw.bo.visitDeclined", "{name} declined this visit. Offer the date to someone new.", "The Helpr declined this visit. Offer the date to someone new.");
      case "offer_expired":
        return wordInLang("jw.bo.visitExpired", "Your offer for this visit expired without an answer. Offer the date to someone new.");
      case "helper_cancelled":
        return w("jw.bo.visitHelprCancelled", "{name} cancelled this visit and won't be coming. Offer the date to someone new.", "Your Helpr cancelled this visit and won't be coming. Offer the date to someone new.");
      case "helper_unconfirmed":
        return w("jw.bo.visitUnconfirmed", "{name} didn't confirm this visit. Offer the date to someone new.", "Your Helpr didn't confirm this visit. Offer the date to someone new.");
      case "poster_cancelled":
        return w("jw.bo.visitPosterCancelled", "{name} cancelled this visit. Don't go that day.", "The person who posted it cancelled this visit. Don't go that day.");
    }
  }
  if (state !== "open") {
    switch (n.backout_kind) {
      case "offer_declined":
        return `${w("jw.bo.offerDeclinedLead", "{name} declined your offer.", "The Helpr declined your offer.")} ${next()}`;
      case "offer_expired":
        return state === "unpaid"
          ? wordInLang("jw.bo.offerExpiredUnpaid", "Your payment for this job didn't go through before the offer ran out, so nobody was hired. Open the job to pay again.")
          : `${wordInLang("jw.bo.offerExpiredLead", "Your Helpr didn't answer in time.")} ${tooLate()}`;
      case "helper_cancelled":
        return `${w("jw.bo.helprCancelledLead", "{name} cancelled and won't be coming.", "Your Helpr cancelled and won't be coming.")} ${next()}`;
    }
  }
  switch (n.backout_kind) {
    case "offer_declined":
      return w("jw.bo.offerDeclined", "{name} declined your offer. It's open to everyone again.", "The Helpr declined your offer. It's open to everyone again.");
    case "offer_expired":
      return wordInLang("jw.bo.offerExpired", "Your offer expired without an answer. It's open to everyone again.");
    case "helper_cancelled":
      // JOB-447: the SQL text's "open to everyone again", and what to do next.
      return w("jw.bo.helprCancelled", "{name} cancelled and won't be coming. Your job is open to everyone again. Pick someone new from your applicants.", "Your Helpr cancelled and won't be coming. Your job is open to everyone again. Pick someone new from your applicants.");
    case "helper_unconfirmed":
      return w("jw.bo.unconfirmed", "{name} didn't confirm, so we reposted your job to other Helprs.", "Your Helpr didn't confirm, so we reposted your job to other Helprs.");
    case "poster_cancelled":
      return w("jw.bo.posterCancelled", "{name} cancelled this job. Don't go.", "The person who posted it cancelled this job. Don't go.");
  }
}
