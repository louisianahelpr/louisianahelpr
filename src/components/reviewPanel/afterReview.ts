/**
 * What the Job done flow offers after a review, ONE rule for both review paths (the Job done prompt,
 * CompletionPrompts, and the card's Review, ReviewForm). FTU-0422 / JOB-385 (audit 12-03): a poster who just gave
 * 1 star was asked to tip and then "Loved it?".
 *
 * `rating` is the stars just sent, or null when the review was skipped.
 */
export function offerTipAfterReview(rating: number | null): boolean {
  return rating === null || rating >= 4;
}

/** The "tell a friend" step only follows a 4 or 5 star review, never a skipped or low one. */
export function askToShareAfterReview(rating: number | null): boolean {
  return rating !== null && rating >= 4;
}
