/**
 * What the POSTER can do about an open dispute, and the sentence that says so.
 *
 * These two used to live apart. The controls were gated on
 * `isDisputer && dispute_status === "open"` inside PostedJobActions' JSX; the
 * caption under the countdown said "Confirm the issue is fixed or escalate to
 * admin. If no action is taken, payment auto-releases to the Helpr." with no
 * gate at all. So the card promised two actions to a poster who had neither,
 * in two ordinary states — external QA, 2026-09-06, enumerated every `<button>`
 * on that card and got exactly: Timeline & Evidence, Message, Contact admin.
 *
 * The two states, both reproduced against production data:
 *
 *   · THE HELPER FILED. `disputed_by` is the helper, `isDisputer` is false, and
 *     the poster — the party whose money is held — got no control at all while
 *     the clock ran down to an auto-release in the helper's favour.
 *   · THE HELPER REPLIED. DisputedSection stamps
 *     `dispute_status = 'helper_responded'`, which is not `'open'`, so both of
 *     the poster's controls disappeared at the exact moment the poster had
 *     something new to weigh.
 *
 * Production job 8133a907-f36f-4278-96c4-41d4ce1d56c8 sat in both at once.
 *
 * Deriving the copy from the same flags that render the chips is the whole
 * point of this module: `posterDisputeCopy.test.ts` walks the full state space
 * and asserts no caption can name an action the same call did not enable.
 * Keeping them in the JSX made that untestable without a render, which is why
 * they drifted.
 */

import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enJobWorking";

const POSTER_PLATFORM_OPENED =
  "We opened this for you after your Helpr Guarantee request, or because the fix deadline passed. Our team decides. Add your side in See the dispute, or tap Ask support to decide now.";

/** The subset of a `jobs` row this decision reads. */
export interface PosterDisputeJob {
  disputed_by?: string | null;
  dispute_status?: string | null;
  dispute_deadline?: string | null;
  is_group_job?: boolean | null;
  helper_completed_at?: string | null;
}

export interface PosterDisputeControls {
  /** The mirror column, defaulted the way the card has always defaulted it. */
  disputeStatus: string;
  /** Escalated: nothing auto-releases and there is nothing for the poster to do. */
  awaitingAdmin: boolean;
  /** Render the live countdown rather than the static policy paragraph. */
  showDeadline: boolean;
  /** Show "Close and release" (FTU-0392; was "Resolve & pay"): withdraw the dispute and release escrow. */
  canResolve: boolean;
  /** Show "Ask support to decide": hand the decision to Helpr support. */
  canEscalate: boolean;
  /** Caption under the live countdown. */
  consequenceText: string;
  /** The static fallback, used only when there is no live deadline to count. */
  policyText: string;
}

export function posterDisputeControls(
  job: PosterDisputeJob,
  userId: string,
): PosterDisputeControls {
  const disputeStatus = job.dispute_status || "open";
  const isDisputer = !!job.disputed_by && job.disputed_by === userId;

  // Once escalated, nothing auto-releases and there is nothing for the poster
  // to do — `auto-resolve-disputes` skips escalated disputes and only nags
  // admins. Both the countdown and the static policy paragraph have to stay
  // quiet, or they promise a deadline that will never fire. Load-bearing since
  // `helper_abort_job` (20260825190000), which opens ESCALATED disputes on
  // purpose so a helper who walked off a started job cannot be paid in full by
  // a timeout.
  const awaitingAdmin = disputeStatus === "escalated";
  const showDeadline = !!job.dispute_deadline && disputeStatus !== "resolved" && !awaitingAdmin;

  // The two pre-decision values of the MIRROR column. `disputes.status` stays
  // 'open' through both of them — 'helper_responded' exists only on `jobs` —
  // which is why rpc_withdraw_dispute still finds the record in either.
  const disputeLive = disputeStatus === "open" || disputeStatus === "helper_responded";

  // Resolve & Pay is a WITHDRAWAL, and `rpc_withdraw_dispute` refuses anyone
  // but the opener by design ("the other party's route out is the admin
  // decision path, not a unilateral close"). So it stays opener-only: offering
  // it to a poster the server will refuse is the same defect one layer down.
  // What it gains here is 'helper_responded'.
  const canResolve = isDisputer && disputeLive;

  // Escalation is the move EITHER party can make, and the one the poster most
  // needs when the helper filed: it puts the dispute in front of an admin
  // now instead of at the deadline. (Since Q2362 a dispute that reaches its
  // deadline is escalated by auto-resolve-disputes and the escrow stays held;
  // until then it was settled for the Helpr and the full escrow went out.) Writable from this seat — the poster's UPDATE policy is
  // `auth.uid() = customer_id` with no column clause, `dispute_status` is on
  // neither enforce_poster_jobs_money_lock's nor prevent_job_field_escalation's
  // locked list, and nothing keys on `disputed_by`.
  const canEscalate = disputeLive;

  // JOB-459: guarantee_escalate and the fix-deadline sweep file with no opener (disputed_by NULL). "Your Helpr
  // opened this" was false there.
  const platformFiled = !job.disputed_by;

  // JWO-23: a crew still at work has nothing to release, so its button says Take it back (DisputedStep).
  const closeIt = job.is_group_job && !job.helper_completed_at ? "Take it back" : "Close and release";

  const consequenceText = canResolve
    ? `Tap ${closeIt} if it's settled, or Ask support to decide. If nobody settles it in time, our team decides and the payment stays on hold until then.`
    : canEscalate
      ? platformFiled
        ? wordInLang("jw.dispute.posterPlatformOpened", POSTER_PLATFORM_OPENED)
        : "Your Helpr opened this, so only they can withdraw it. Tap Ask support to decide to have our team decide now. Otherwise our team takes it when the clock runs out, and the payment stays on hold."
      : "Payment stays on hold until this is decided. If nobody settles it in time, our team decides.";

  // The clock is stated ONCE, in the trailing sentence, and the branch says
  // only what this poster can do inside it. Three copies of "72 hours" in one
  // paragraph is what escrowTiming.copyParity.test.ts exists to stop.
  const policyText = canResolve
    ? `Tap ${closeIt} if it's settled, or Ask support to decide.`
    : canEscalate
      ? platformFiled
        ? wordInLang("jw.dispute.posterPlatformOpened", POSTER_PLATFORM_OPENED)
        : "Your Helpr opened this dispute, so only they can withdraw it. Tap Ask support to decide if you want our team to decide."
      : "The payment stays on hold until this dispute is decided.";

  return {
    disputeStatus,
    awaitingAdmin,
    showDeadline,
    canResolve,
    canEscalate,
    consequenceText,
    policyText,
  };
}
