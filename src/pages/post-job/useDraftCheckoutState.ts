import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { safeStorage } from "@/lib/safeStorage";
import { report } from "@/lib/errorLogger";
import { DRAFT_CHECKOUT_JOB_KEY, dropSpentDraft } from "@/hooks/useDraftJob";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";

/**
 * What "Load Draft" may say about the job the kept draft was last sent to
 * Checkout for (Q769):
 *   none  — no checkout on record, or it ended unpaid (cancelled, expired):
 *           the draft is the poster's to reuse.
 *   open  — the job is not paid yet but its Checkout Session is still live
 *           (a delayed webhook, a decline being retried, a tab left open):
 *           the poster may already have paid, so warn before a second pay.
 *   bank  — Checkout was finished with a bank payment that has not settled
 *           (FTU-1707): it posts by itself, so it is never offered to pay.
 *   paid  — the job is funded: the draft is spent and is dropped.
 */
export type DraftCheckoutState = "none" | "open" | "bank" | "paid";

/** The job the draft went to Checkout for. `posted`: paid and open for Helprs, so "is posted" is true of it. */
export interface DraftCheckoutJob { id: string; title: string; posted: boolean }

export function classifyDraftCheckout(
  row: { payment_status: string | null; stripe_session_id: string | null; stripe_payment_intent_id?: string | null; status?: string | null } | null,
): DraftCheckoutState {
  if (!row) return "none"; // job deleted: nothing was paid
  const status = row.payment_status;
  if (status === null || (NEVER_PAID_STATUSES as readonly string[]).includes(status)) {
    if (jobAwaitsBankPayment(row)) return "bank";
    return row.stripe_session_id ? "open" : "none";
  }
  // escrow, payout_pending, released, refunded, disputed…: money moved.
  return "paid";
}

/**
 * The same read, plus whether it has ANSWERED: settled when there is no draft,
 * no checkout on record, or the jobs row came back (an error is an answer).
 * /post-job's entry holds its skeleton until this settles, because a paid
 * draft's card disappears and a live one changes its note (owner, 2026-09-30,
 * Q1654 P1: "Hold until data").
 */
export function useDraftCheckout(hasDraft: boolean): { state: DraftCheckoutState; settled: boolean; job?: DraftCheckoutJob | null } {
  // Start on the warning, not the plain card, while a checkout job is on
  // record: until the query answers, a paid draft must not look loadable.
  const [state, setState] = useState<DraftCheckoutState>(() =>
    safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY) ? "open" : "none",
  );
  const [job, setJob] = useState<DraftCheckoutJob | null>(null);
  const [answered, setAnswered] = useState(() => !safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY));
  useEffect(() => {
    if (!hasDraft) return;
    const jobId = safeStorage.getItem(DRAFT_CHECKOUT_JOB_KEY);
    // The key can go between mount and here (another tab paid): nothing to ask.
    if (!jobId) { setAnswered(true); return; }
    let cancelled = false;
    void (async () => {
      const { data, error } = await supabase
        .from("jobs")
        .select("title, status, payment_status, stripe_session_id, stripe_payment_intent_id")
        .eq("id", jobId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // Unknown is not "safe to pay again": warn.
        report(error, { tags: { source: "PostJob.draftCheckoutState" }, context: { job_id: jobId } });
        setState("open");
        setAnswered(true);
        return;
      }
      const next = classifyDraftCheckout(data);
      if (next === "paid") {
        dropSpentDraft();
      } else if (next === "none") {
        safeStorage.removeItem(DRAFT_CHECKOUT_JOB_KEY);
      }
      setJob(data ? { id: jobId, title: data.title, posted: data.payment_status === "escrow" && data.status === "open" } : null);
      setState(next);
      setAnswered(true);
    })();
    return () => { cancelled = true; };
  }, [hasDraft]);
  return { state, settled: !hasDraft || answered, job };
}
