/**
 * The Helpr Guarantee in plain words, for screens that SELL it (first post's
 * Review step, /book/<id>). One constant so no screen can
 * drift into a bigger promise than the terms make (lead + owner, 2026-10-29:
 * "never overpromise"; no fee details on these screens).
 *
 * The binding terms are the "Helpr Guarantee" row of the Terms
 * (src/pages/info/legal/TermsSection.tsx): redo first, within
 * GUARANTEE_RULES.claimWindowHours of the job being done, on a one-Helpr job;
 * if the Helpr can't or the fix doesn't solve it, Helpr decides it as a
 * dispute. "Our team reviews it and decides what's fair" is that last step,
 * said the way the terms say it (FTU-0312), and nothing more: no refund is
 * promised here, because the terms don't promise one.
 * src/test/bookMeOnHelpr.test.ts ("the Helpr Guarantee promise matches the
 * terms") holds the two in step.
 */
import { GUARANTEE_ROW_ANCHOR, GUARANTEE_RULES } from "./rules";

export const GUARANTEE_PROMISE_TITLE = "Covered by the Helpr Guarantee";

export const GUARANTEE_PROMISE_BODY =
  `If a one-Helpr job isn't done right, tell us within ${GUARANTEE_RULES.claimWindowHours} hours and your Helpr comes back to fix it. ` +
  "If it still isn't right, our team reviews it and decides what's fair.";

/** Payment is held, not paid out, until the person who posted approves the work (owner 2026-10-23). */
// FTU-0286 / JOB-114: the same ending as every other hold line on Review and the price step.
export const PAYMENT_HELD_LINE = "Your payment is held safely until you approve the work.";

/** The Helpr Guarantee row's anchor on the Terms tab (kept in rules.ts so the Terms page imports it with GUARANTEE_RULES). */
export { GUARANTEE_ROW_ANCHOR };

/** "How it works" lands on the Helpr Guarantee row itself, opened, not the top of the Terms (FTU-0312). */
export const GUARANTEE_TERMS_HREF = `/legal?tab=terms#${GUARANTEE_ROW_ANCHOR}`;
