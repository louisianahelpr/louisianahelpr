import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../../supabase/functions/_shared/escrowTiming";
import { JobProgress } from "@/components/tracker/JobProgress";
// The visibility delay is DERIVED, never retyped — `public.early_access_cutoff()`
// is the enforcement point and `earlyAccess.ts` is the client mirror the parity
// test already pins it to. See the "Posted" caption below.
import { earlyAccessDelayMs } from "@/lib/earlyAccess";
import { useMembershipsOn } from "@/hooks/useMembershipsOn";
import { assertNeverSafe } from "@/lib/assertNever";
import type { JobStatus } from "@/lib/statusLabels";
import { wordInLang } from "@/lib/i18n/inLang";

/** Extracted from PaymentSuccess (component-size ratchet, 2026-10-05); unchanged markup. */
// Visual lifecycle preview — replaces the dense paragraph that used to
// sit in this same slot. Keeps the same content (4 stages from job-state
// machine: open → accepted → in_progress → completed) but presents it
// as scannable steps so customers know what to expect next.
/** What each lifecycle point means, for the line under the one tracker (Posted, Hired, Working, Done). */
const stepCaptions = () => [
  "",
  wordInLang("pd.s.pick", "You review applicants and pick one."),
  wordInLang("pd.s.work", "Your Helpr arrives and gets to work."),
  // JOB-124: money moves only after the poster approves, and the payout goes out days later (escrowTiming.ts).
  wordInLang("pd.s.approve", "You approve the work, and your Helpr is paid {days} days later.", { days: STANDARD_PAYOUT_DAYS_AFTER_APPROVAL }),
];

/**
 * The Posted caption: how long the longest-waiting Helpr (no membership) waits, from the
 * client mirror of public.early_access_delay_minutes() (earlyAccessDelayMs): 0 while
 * memberships are off, which is today for every member (audit 2026-10-28 F15: the
 * page promised "within 20 min" while members saw the job at once).
 */
function liveNowCaption(delayMinutes: number): string {
  return delayMinutes > 0
    ? wordInLang("pd.s.liveIn", "Live now. Nearby Helprs see it within {min} min.", { min: delayMinutes })
    : wordInLang("pd.s.live", "Live now. Nearby Helprs can see it.");
}

/** Posted · Hired · Working · Done on the one 8-step tracker: Posted, Hired, Working, all done. */
const STAGE_OF = [0, 2, 6, 8] as const;

/**
 * Q1788: which step the job is ACTUALLY on. The page used to mark "Posted" for
 * every job, so a poster reopening it for a job already in progress (prod
 * 2026-10-13, SEED Repaint a porch railing) was told the wrong stage. Driven by
 * jobs.status; a released payment is the last step whatever the status says.
 * No status read yet means the job just posted (step 0, as before). A
 * cancelled job, or a status this list does not know, marks no step.
 */
export function lifecycleStepFor(rawStatus: string | null | undefined, released = false): number | null {
  if (released) return 3;
  // Typed on the generated job_status enum so a new member is a build error
  // here (jobStatusExhaustive); a string the enum does not know still marks no step.
  const status = rawStatus as JobStatus | null | undefined;
  switch (status) {
    case null:
    case undefined:
    case "open":
    case "pending_approval":
      return 0;
    case "accepted":
      return 1;
    case "in_progress":
    case "revision_requested":
    case "disputed":
      return 2;
    case "completed":
      return 3;
    case "cancelled":
      return null;
    default:
      return assertNeverSafe(status, null, "PaymentLifecycleSteps status");
  }
}

/**
 * The confirmed-payment screen's tracker: THE one tracker (owner, 2026-10-21), the same four segments as chat,
 * the job page and the cards, with what the current step means under it.
 */
/** JOB-102: a direct offer is sent to one Helpr; nobody browsing can see it, so it is never "Live now". @public (PaymentSuccess.test.tsx reads it) */
export const DIRECT_OFFER_CAPTION = "Sent to your Helpr. We'll tell you when they answer.";

export function PaymentLifecycleSteps({ current = 0, directOffer = false }: { current?: number | null; directOffer?: boolean }) {
  const delayMinutes = earlyAccessDelayMs(null, useMembershipsOn()) / 60_000;
  if (current === null) return null;
  const at = Math.min(3, Math.max(0, current));
  return (
    <div className="mt-3">
      <JobProgress progress={{ stage: STAGE_OF[at], waitingOnYou: false, tone: "progress", word: "", next: at === 0 ? (directOffer ? wordInLang("pd.s.offered", DIRECT_OFFER_CAPTION) : liveNowCaption(delayMinutes)) : stepCaptions()[at], held: false }} />
    </div>
  );
}
