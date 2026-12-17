import { isHelprCancelCopy } from "./helprCancelCopy";

export type QuickAction = { label: string; href: string };

type Row = { type: string; title: string; message: string; job_id?: string | null };

/**
 * The bell row's inline quick-action pill, if it earns one. Only actionable types get one, so chat, review and
 * payment rows stay clean.
 *
 * F486 (audit 11-10): Repost is for the person who POSTED. Before this the pill was "Repost" on every
 * `warning` row whose title held "cancelled", which handed a poster-only action to Helprs, sellers and buyers:
 * the Helpr's "Job cancelled" from a Declutter seller-fault cancel (declutter_notify to helper_id, newest
 * 20261109211412), a seller's "Order cancelled" / "Preorder cancelled", a buyer's "Custom order cancelled".
 * Now Post again is offered only on the poster's own expiry notice ("Job auto-cancelled"). Every other cancel row
 * gets "View" when it knows where to go, and "Your Helpr cancelled" gets "See applicants" (JOB-409).
 *
 * MATCHES STORED TEXT written by Postgres (helprCancelCopy.ts says which).
 *
 * FTU-0496 (audit 12-03): the pill reads "Post again" and opens the job already filled in (/post-job?rebook=<id>,
 * the same prefill the "Finish posting your job" notice uses), not a blank form.
 */
/**
 * FTU-0496 review (12-03): 'expired' rows mostly reach someone who did NOT post the job. Every 'expired' producer in
 * the tree today writes one of these titles, and none of them goes to the poster:
 * - "You lost a job offer": expire_unanswered_offers to the offered Helpr (newest 20261109211412).
 * - "Your offer closed": the Helpr whose offer closed (newest 20261111214523).
 * - "Job expired": auto-expire-jobs to job.helper_id.
 * - "Offer expired": declutter_notify to the Declutter buyer and seller (not a job at all).
 * These rows carry the poster's job_id, so "Post again" here would open /post-job?rebook=<someone else's job> and
 * fill the reader's form with another member's job. They get "View" (where the row points) instead.
 */
export const NOT_POSTER_EXPIRED_TITLES: ReadonlySet<string> = new Set([
  "You lost a job offer",
  "Your offer closed",
  "Job expired",
  "Offer expired",
]);

/** FTU-0242: the poster's own expiry notice (auto-expire-jobs, type job_updates). */
export const POSTER_EXPIRY_TITLE = "Your job expired";

/** V-281: the English words of the two action pills; the panel shows them through t() (notif.choosePickup / notif.setUpPayouts). */
export const CHOOSE_PICKUP_LABEL = "Choose pickup time";
export const SET_UP_PAYOUTS_LABEL = "Set up payouts";

export function quickActionFor<T extends Row>(
  n: T,
  destinationOf: (n: T) => string | null,
  postAgainLabel = "Post again",
  seeApplicantsLabel = "See applicants",
  viewLabel = "View", // FTU-0502: the panel passes t("notif.view")
): QuickAction | null {
  // JOB-409 (audit 12-03): no 'expired' row reaches the poster (see NOT_POSTER_EXPIRED_TITLES), so none of them gets
  // Post again: they go where the row points, or get no pill.
  if (n.type === "expired") {
    const to = destinationOf(n);
    return to ? { label: viewLabel, href: to } : null;
  }
  // JOB-409: the poster's real expiry notice (auto-expire-jobs, type job_updates). Its words say "expired", not
  // "auto-cancel", so it is matched by title and opens the job filled in from its own rebook link (/post-job?rebook=<id>).
  // FTU-0242: titled "Your job expired" from 12-16; older rows keep "Job auto-cancelled".
  if (n.title === POSTER_EXPIRY_TITLE || n.title === "Job auto-cancelled") {
    const to = destinationOf(n);
    const rebook = to?.startsWith("/post-job?rebook=") ? to : null;
    return { label: postAgainLabel, href: rebook ?? (n.job_id ? `/post-job?rebook=${encodeURIComponent(n.job_id)}` : "/post-job") };
  }
  // JOB-409: the job is open to everyone again and its payment is still held (helper_cancel_booking). Posting it
  // again would make the poster pay for a second copy, so the pill opens the job to pick someone new.
  if (n.title === "Your Helpr cancelled") {
    return { label: seeApplicantsLabel, href: destinationOf(n) ?? "/posts" };
  }
  // V-281 (visual audit 12-3): a row that asks the reader to do something gets a real button, not only directions.
  // MATCHES STORED TEXT: "Next: choose your pickup time in Buying." (declutter paid notices) and the payout reminders
  // payout_payee_wait_seen writes ("Finish payout setup to get paid", "Set up payouts again to get paid", "Add your
  // bank to get your $X"). Each opens where the row points, or the screen its words name.
  if (/choose your pickup time/i.test(n.message)) {
    return { label: CHOOSE_PICKUP_LABEL, href: destinationOf(n) ?? "/declutter?tab=buying" };
  }
  if (/^(Finish payout setup|Set up payouts again|Add your bank)\b/.test(n.title)) {
    return { label: SET_UP_PAYOUTS_LABEL, href: destinationOf(n) ?? "/profile?tab=earnings" };
  }
  const cancelled = n.title.toLowerCase().includes("cancelled") || n.message.toLowerCase().includes("cancelled");
  if (!cancelled) return null;
  if (isHelprCancelCopy(n)) {
    // The Helpr's copy of a poster cancellation (poster_cancel_job + notify_on_job_update both emit it). The
    // recipient does not own the job, so send them to the job instead.
    const to = destinationOf(n);
    return to ? { label: viewLabel, href: to } : null;
  }
  if (n.type === "warning" || n.type === "job_update") {
    const to = destinationOf(n);
    return to ? { label: viewLabel, href: to } : null;
  }
  return null;
}
