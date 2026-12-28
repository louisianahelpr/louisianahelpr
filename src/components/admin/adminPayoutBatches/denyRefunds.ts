import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage, unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import { warnIfGiftNotReturned } from "@/components/admin/giftRestoreWarning";

/**
 * JOB-576 (owner, 2026-12-22): "Deny" refunds the customer, after a confirm step. Before this a denial only froze the
 * Helpr's payout, and the customer's money sat with us until somebody thought to refund the job by hand.
 *
 * No new money code: each job goes through create-payment's admin_refund_general, the refund Admin > Jobs already uses
 * (it claims the job, checks nothing was paid out, uses Stripe idempotency keys, closes the job as refunded, gives a gift card back
 * and tells both people). This file only decides which jobs, and says honestly what happened to each.
 */
export interface DeniedJob {
  id: string;
  title: string;
  budget: number;
  /** Several people share this job's money: a full refund would take the others' pay too, so it is never sent from here. */
  crew: boolean;
}

/** Sent to both people with the refund. Never the admin's own reason: that one is written for the Helpr alone. */
export const DENY_REFUND_REASON = "our team checked this job and did not approve the payout";

const WAITING = new Set(["escrow", "payout_pending"]);
const JOB_COLUMNS = "id, title, budget, status, payment_status, is_group_job";

/** The jobs this Helpr's held payout is made of (the same predicate the payout queue counts). Throws when unread. */
export async function loadDeniedJobs(helperId: string): Promise<DeniedJob[]> {
  const ids = (unwrap(await supabase.rpc("get_payout_batch_job_ids", { p_helper_id: helperId })) ?? []).map((r) => r.job_id);
  if (ids.length === 0) return [];
  const rows = unwrap(await supabase.from("jobs").select(JOB_COLUMNS).in("id", ids)) ?? [];
  // A job we can't read is a customer who would silently not be refunded.
  if (rows.length !== ids.length) throw new Error("Some of these jobs could not be read");
  return rows.map((j) => ({ id: j.id, title: j.title, budget: Number(j.budget), crew: !!j.is_group_job }));
}

/** null when the customer has their refund; otherwise what the admin should read. */
export async function refundDeniedJob(jobId: string): Promise<string | null> {
  try {
    // Read the job as it is NOW: a retry must not refund a job that already went through, or one that moved on.
    const job = unwrap(await supabase.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle());
    if (job?.payment_status === "refunded") return null;
    if (!job || job.is_group_job || job.status !== "completed" || !WAITING.has(job.payment_status ?? "")) {
      return "This job changed, so it was not refunded here. Check it in Admin, Jobs.";
    }
    const { data, error } = await supabase.functions.invoke("create-payment", {
      body: { action: "admin_refund_general", jobId, everything: true, reason: DENY_REFUND_REASON },
    });
    if (error) throw new Error(await functionErrorMessage(error, "Couldn’t refund this job. Try again."));
    const answer = data as { error?: string; refunded?: boolean } | null;
    if (answer?.error) throw new Error(answer.error);
    // A 200 that doesn't say refunded is not a refund.
    if (answer?.refunded !== true) throw new Error("Couldn’t refund this job. Try again.");
    warnIfGiftNotReturned(data);
    return null;
  } catch (err: unknown) {
    report(err, { tags: { source: "money.adminRefund", action: "admin_refund_general", screen: "/admin" }, context: { jobId, from: "denyPayout" } });
    return userFacingError(err, "Couldn’t refund this job. Try again.");
  }
}
