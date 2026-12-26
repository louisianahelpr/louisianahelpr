import { wordInLang } from "@/lib/i18n/inLang";
import type { BackoutNotice } from "@/lib/backoutNotices";
import { jobOfferCutoff, OFFER_MIN_LEAD_MINUTES } from "@/lib/offerDeadline";
import { formatJobDate } from "@/lib/dateUtils";

/*
 * The red banner's words (BackoutBanner.tsx), in their own module (12-17 jobs train, Q178): backoutNotices.ts is in
 * Home's first-screen reach (the to-do list's backout reads), and these sentences only ever draw on a job card.
 */

/** What the poster can do with a job a Helpr backed out of: pay again, pick a new date, or hire someone else. */
export type JobReopenState = "unpaid" | "late" | "open";

type ReopenedJob = { payment_status?: string | null; date_needed?: string | null; start_time?: string | null; date_window_end?: string | null };

/** The other days of an "any day this week" job can be booked until 2 hours before its last one (job_day_can_be_booked). */
const WINDOW_LEAD_MS = 2 * 3_600_000;
const tooSoon = (day: string | null | undefined, start: string | null | undefined, nowMs: number) => {
  const cutoff = jobOfferCutoff(day, start);
  return !!cutoff && cutoff.getTime() <= nowMs + OFFER_MIN_LEAD_MINUTES * 60_000;
};
const daysLeft = (job: ReopenedJob, nowMs: number) => {
  const last = job.date_window_end ? jobOfferCutoff(job.date_window_end, job.start_time) : null;
  return !!last && last.getTime() >= nowMs + WINDOW_LEAD_MS;
};

/** The same rule, in the same order, as job_reopen_state() in SQL (MSG-01, 20261226052718; the window 20261226064431). */
export function jobReopenState(job: ReopenedJob, nowMs: number = Date.now()): JobReopenState {
  if (job.payment_status === "failed") return "unpaid";
  return tooSoon(job.date_needed, job.start_time, nowMs) && !daysLeft(job, nowMs) ? "late" : "open";
}

/** "Mon, Jan 4": the last day of an "any day this week" job whose first day is gone and whose other days are not. */
export function windowDaysLeftThrough(job: ReopenedJob, nowMs: number = Date.now()): string | null {
  return tooSoon(job.date_needed, job.start_time, nowMs) && daysLeft(job, nowMs) ? formatJobDate(job.date_window_end!) : null;
}

/**
 * The banner's words. They say the same thing as the email and the repeat push (backout_notice_text_now() in SQL) for the
 * same state, in fewer words: the card already names the job. `newDateLineFollows`: the line under this one already says
 * until when to pick a new date, so it is not said twice. `waiting`: applicants the poster can hire now (JOBS-12), said
 * only for an open job. `daysThrough`: windowDaysLeftThrough's answer.
 */
export function backoutBannerText(n: Pick<BackoutNotice, "backout_kind" | "actor_name">, visit = false, state: JobReopenState = "open", newDateLineFollows = false, { waiting = 0, daysThrough = null }: { waiting?: number; daysThrough?: string | null } = {}): string {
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
  const gone = () => w("jw.bo.helprCancelledLead", "{name} cancelled and won't be coming.", "Your Helpr cancelled and won't be coming.");
  if (state !== "open") {
    switch (n.backout_kind) {
      case "offer_declined":
        return `${w("jw.bo.offerDeclinedLead", "{name} declined your offer.", "The Helpr declined your offer.")} ${next()}`;
      case "offer_expired":
        return state === "unpaid"
          ? wordInLang("jw.bo.offerExpiredUnpaid", "Your payment for this job didn't go through before the offer ran out, so nobody was hired. Open the job to pay again.")
          : `${wordInLang("jw.bo.offerExpiredLead", "Your Helpr didn't answer in time.")} ${tooLate()}`;
      case "helper_cancelled":
        // JOBS-13: with the deadline on the next line, that line is the whole of what to do.
        return newDateLineFollows ? gone() : `${gone()} ${next()}`;
      case "helper_unconfirmed":
        if (state === "late") return `${w("jw.bo.unconfirmedLead", "{name} didn't confirm this job.", "Your Helpr didn't confirm this job.")} ${tooLate()}`;
    }
  }
  if (daysThrough && (n.backout_kind === "offer_declined" || n.backout_kind === "offer_expired")) {
    const lead = n.backout_kind === "offer_declined"
      ? w("jw.bo.offerDeclinedLead", "{name} declined your offer.", "The Helpr declined your offer.")
      : wordInLang("jw.bo.offerExpiredLead", "Your Helpr didn't answer in time.");
    return `${lead} ${wordInLang("jw.bo.daysLeft", `The days left, through ${daysThrough}, are open to everyone again.`, { day: daysThrough })}`;
  }
  const text = openText(n.backout_kind, w);
  if (waiting < 1 || n.backout_kind === "poster_cancelled") return text;
  return `${text} ${waiting === 1
    ? wordInLang("jw.bo.waitingOne", "1 person who applied is still waiting for you to pick.")
    : wordInLang("jw.bo.waitingMany", `${waiting} people who applied are still waiting for you to pick.`, { n: waiting })}`;
}

function openText(kind: BackoutNotice["backout_kind"], w: (key: string, named: string, anon: string) => string): string {
  switch (kind) {
    case "offer_declined":
      return w("jw.bo.offerDeclined", "{name} declined your offer. It's open to everyone again.", "The Helpr declined your offer. It's open to everyone again.");
    case "offer_expired":
      return wordInLang("jw.bo.offerExpired", "Your offer expired without an answer. It's open to everyone again.");
    case "helper_cancelled":
      // JOB-447: the SQL text's "open to everyone again".
      return w("jw.bo.helprCancelled", "{name} cancelled and won't be coming. Your job is open to everyone again.", "Your Helpr cancelled and won't be coming. Your job is open to everyone again.");
    case "helper_unconfirmed":
      return w("jw.bo.unconfirmed", "{name} didn't confirm, so we reposted your job to other Helprs.", "Your Helpr didn't confirm, so we reposted your job to other Helprs.");
    case "poster_cancelled":
      return w("jw.bo.posterCancelled", "{name} cancelled this job. Don't go.", "The person who posted it cancelled this job. Don't go.");
  }
}
