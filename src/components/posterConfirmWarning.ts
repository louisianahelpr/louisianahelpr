/**
 * The confirm sheet's warning line, by side (LEAD-CONFIRM-WORDS, owner 10-31). Moved out of JobConfirmation.tsx so the
 * component stays within the 600-line size limit (componentSizeRatchet). Guard: src/pages/jobs/jobPage/JobPage.test.tsx.
 *
 * JOB-629 (audit 12-03): plain words, true to the rules. helper_cancel_booking files a strike for any cancel within 24
 * hours of the start, confirmed or not (helperCancelCopy.ts), and a no-show report is a strike; the poster's late
 * cancel inside 24 hours pays part of the price to the Helpr (cancellationFee.ts ladder). `otherFirst` is the other
 * person's first name, or null when it is not loaded.
 */
export function posterConfirmWarning(isOwner: boolean, helperConfirmedAt: string | null, otherFirst?: string | null): string {
  const name = otherFirst?.trim().split(/\s+/)[0] || null;
  if (!isOwner) {
    return `${name ?? "The person who posted it"} is counting on you. If something comes up, tap Cancel job as early as you can. Not showing up, or cancelling within 24 hours of the start, counts as a strike.`;
  }
  return helperConfirmedAt
    ? `If you cancel within 24 hours of the start, part of the price goes to ${name ?? "your Helpr"} for holding the time.`
    : "There's no late-cancel fee until your Helpr confirms.";
}
