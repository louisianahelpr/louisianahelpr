/**
 * FTU-0442 (audit 12-03): the review reminders' words. The title names the person and the job ("How did Andre do on
 * "Mow lawn"?", "How was working for Lexi?"), never a generic "How was your experience?", and the second reminder is
 * not "Last reminder" (reviews stay open 14 days): the message says until when instead.
 * Pure, so review-nag-cron and its guard share it. jobs_notice_email_type (20261221212002) emails these titles.
 */
export const REVIEW_WINDOW_DAYS = 14;

/** "Thu, Dec 31": the last day a review can be written, in Louisiana time (the reviews policy's 14 days). */
export function reviewUntilLabel(finishedAtIso: string | null | undefined): string | null {
  if (!finishedAtIso) return null;
  const t = new Date(finishedAtIso).getTime();
  if (!Number.isFinite(t)) return null;
  return new Date(t + REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "America/Chicago",
  });
}

export function reviewNagCopy(p: {
  /** Who is being asked: the person who posted, or a Helpr who worked it. */
  side: "poster" | "helpr";
  jobTitle: string;
  /** The first name of the person being reviewed (one Helpr, or the poster), when known. */
  revieweeFirst: string | null;
  crew: boolean;
  until: string | null;
}): { title: string; message: string } {
  const job = `"${p.jobTitle}"`;
  const title = p.side === "poster"
    ? `How did ${p.crew ? "your crew" : p.revieweeFirst ?? "your Helpr"} do on ${job}?`
    : p.revieweeFirst ? `How was working for ${p.revieweeFirst}?` : `How was working on ${job}?`;
  const reviewing = p.side === "poster"
    ? (p.crew ? "your crew" : p.revieweeFirst ?? "your Helpr")
    : p.revieweeFirst ?? "the person who posted this job";
  const until = p.until ? ` You can review until ${p.until}.` : "";
  return {
    title,
    message: `Take 30 seconds to rate ${reviewing} for ${job}. Reviews help the next person feel safe choosing.${until}`,
  };
}
