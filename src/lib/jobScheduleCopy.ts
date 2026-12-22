import { wordInLang } from "@/lib/i18n/inLang";

/** One sentence for a start that is past or under the 2-hour notice a new job
 *  needs (owner, 2026-10-08). Post a Job's inline error and its submit toast. */
export const SCHEDULE_TOO_SOON_COPY =
  "Pick a start at least 2 hours from now, so a Helpr has time to see it and get there.";

/** Past the last start "Need it today" offers (9:00 PM, src/lib/sameDayJob.ts):
 *  today is closed on Post a job (audit 2026-10-28, F19). */
export const TODAY_CLOSED_COPY = "It is too late to post a job for today. Pick tomorrow or later.";

/** Both in the member's language (JOB-059). Call them while drawing or when the toast is shown, never at import. */
export const scheduleTooSoonCopy = () => wordInLang("postJob.tooSoon", SCHEDULE_TOO_SOON_COPY);
export const todayClosedCopy = () => wordInLang("postJob.todayClosed", TODAY_CLOSED_COPY);
