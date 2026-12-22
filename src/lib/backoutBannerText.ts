import { wordInLang } from "@/lib/i18n/inLang";
import type { BackoutNotice } from "@/lib/backoutNotices";

/*
 * The red banner's words (BackoutBanner.tsx), in their own module (12-17 jobs train, Q178): backoutNotices.ts is in
 * Home's first-screen reach (the to-do list's backout reads), and these sentences only ever draw on a job card.
 */

/** The banner's words; the same sentences as backout_notice_text() in SQL. */
export function backoutBannerText(n: Pick<BackoutNotice, "backout_kind" | "actor_name">, visit = false): string {
  // JOB-441: in the member's language (jw.bo.*), the same English as before.
  const name = n.actor_name;
  const w = (key: string, named: string, anon: string) =>
    name ? wordInLang(key, named.replace("{name}", name), { name }) : wordInLang(`${key}Anon`, anon);
  // JOB-419: one visit of a series is not "this job", and nobody has to apply for it: the date is offered on.
  if (visit) {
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
