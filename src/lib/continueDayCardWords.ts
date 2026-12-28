/**
 * Continue another day: the words only the job page and the job cards draw (12-17 jobs train, Q178): the answer
 * buttons, the after-photo rule and its note, the page header. In continueDayWords.ts they rode Home's first screen
 * (Home's derivations reach that module), so they live here; continueDay.ts re-exports the answer and the header.
 */
import { formatJobDate } from "@/lib/dateUtils";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { continueDayLabel, continueDayWhen, type ContinueDay } from "@/lib/continueDayWords";

/**
 * Q2606 (owner): a proposed new day waits on the side that did NOT ask. Returns that side's two answers, or null when
 * nothing waits on `side`. ONE rule for the job page (useContinueDayActions) and both job cards (ContinueDayOnCard,
 * owner 11-05: "accepting the new day should be on the job card"). Guard: src/test/continueDayAnswerOnTheCard.test.tsx.
 */
export function continueDayAnswer(
  row: ContinueDay | null | undefined,
  side: "poster" | "helpr",
): { accept: string; decline: string; when: string; accepted: string; declined: string } | null {
  if (!row || row.status !== "proposed") return null;
  const waitsOnMe = side === "poster" ? row.proposer !== "poster" : row.proposer === "poster";
  if (!waitsOnMe) return null;
  const when = continueDayWhen(row.new_date, row.new_start_time);
  return {
    accept: side === "poster" ? w("cd.confirmNewDay", "Confirm new day") : w("cd.acceptNewDay", "Accept new day"),
    decline: w("cd.declineNewDay", "Decline new day"),
    when,
    accepted: w("cd.accepted", `Set: continuing ${when}.`, { when }),
    declined: w("cd.declined", "Declined. Message them to agree on what's next."),
  };
}

/**
 * Owner 11-08 (20261108160000): on a SET day the job's done asks for an after photo
 * from that day; day 1's photos stay on the job but no longer count. True while that photo is owed. An older read
 * without the column (undefined) owes nothing here: the server still marks a done without the photo for the poster.
 */
export function continueDayOwesAfterPhoto(
  row: Pick<ContinueDay, "status" | "new_after_photo_at"> | null | undefined,
  requirePhotoProof: boolean | null | undefined,
): boolean {
  return row?.status === "set" && requirePhotoProof !== false && row.new_after_photo_at === null;
}

/** The sentence under a greyed Mark it done while the new day's after photo is owed. */
export const CONTINUE_DAY_PHOTO_NOTE = "Add an after photo from today, then mark it done. Your earlier photos stay on the job.";

/**
 * The job page's first line on a SET day: "Continuing Thu, Nov 5 at 9:00 AM" (null: day 1's line stands), the owner's own
 * words (11-01 5:05 PM) and the same label as the tracker line under it. Q2680 (audit 1102e row 17): it read
 * "Continuing Thu, Nov 5 · 9:00 AM" over a line saying "Thu, Nov 5 at 9:00 AM", two formats on one screen.
 */
export function continueDayHeader(row: ContinueDay | null | undefined): string | null {
  if (!row || row.status !== "set" || !row.new_date) return null;
  const when = continueDayLabel(row.new_date, row.new_start_time);
  const words = when ? `Continuing ${when}` : "Continuing " + formatJobDate(row.new_date);
  return w("cd.continuing", words, { when: when ? continueDayWhen(row.new_date, row.new_start_time) : formatJobDate(row.new_date) }); // JWO-20
}
