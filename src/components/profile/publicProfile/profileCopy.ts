/**
 * Fix queue 1203 Q3-09: the words /u/:handle adds so a first-time visitor knows what each part is.
 *  - FTU-0202 / FTU-0197 / V-175: the note under Hire me says the poster sets the price and the member can say no, and
 *    when the member has listed no skills and done no jobs, says that plainly.
 *  - V-176: a one-line subtitle under For sale, the member's posted jobs and Jobs done, so the three roles make sense.
 *  - V-180: the posted jobs read "Jobs Lexi posted" and their pay "Pays $40" (never a bare figure).
 */
import { wordInLang } from "@/lib/i18n/inLang";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function hireMeNote(o: { first: string; signedIn: boolean; noSkills: boolean }): string {
  const first = o.first;
  if (o.noSkills) return wordInLang("pub.pp.hireNoteNew", `${cap(first)} hasn’t listed skills yet. Offer a job at your price and they can say yes or no. You pay only when you hire, and your payment is held safely until the work is done.`, { First: cap(first) });
  return o.signedIn
    ? wordInLang("pub.pp.hireNoteMember", `Offer ${first} a job at your price. They can say yes or no, and your payment is held safely until the work is done.`, { first })
    : wordInLang("pub.pp.hireNoteGuest", `Free to look. You set the price and ${first} can say yes or no. You pay only when you hire, and your payment is held safely until the work is done.`, { first });
}

export type ProfileSectionKey = "sale" | "jobs" | "done";

/** The line under a section's heading, for someone else's page (your own page needs none). */
export function sectionSubtitle(key: ProfileSectionKey, first: string): string {
  if (key === "sale") return wordInLang("pub.pp.saleSub", `Used things ${first} is selling.`, { first });
  if (key === "jobs") return wordInLang("pub.pp.jobsSub", `${cap(first)} is paying someone to do these.`, { First: cap(first) });
  return wordInLang("pub.pp.doneSub", `Work ${first} was hired for here.`, { first });
}

/** "Jobs Lexi posted" on someone else's page; "Open jobs" on your own. */
export function postedJobsTitle(first: string, isMe: boolean): string {
  return isMe ? wordInLang("pub.pp.openJobs", "Open jobs") : wordInLang("pub.pp.jobsTitle", `Jobs ${first} posted`, { first });
}

/** "Pays $40" for a figure; a word like "Quote", or your own job's budget, stays as it is. */
export function paysLabel(price: string | null, isMe: boolean): string | null {
  if (!price || isMe || !price.startsWith("$")) return price;
  return wordInLang("pub.pp.pays", `Pays ${price}`, { price });
}
