import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { functionInvokeError } from "@/lib/supabaseResult";

/** JOB-049: Stripe's page sends a poster who backs out to /post-job?checkout=cancelled&left_job=<job> (create-payment). */
export function readCheckoutCancelReturn(params: URLSearchParams): { jobId: string | null } | null {
  if (params.get("checkout") !== "cancelled") return null;
  return { jobId: params.get("left_job") || null };
}

export type LeftCheckout = "expired" | "paid" | "unknown";

/** One question per job at a time (IPH-01): a Pay press waits for the ask the return already started. A second, later
 *  ask could otherwise close the NEW payment page that press had just opened. */
const asking = new Map<string, Promise<LeftCheckout>>();

/**
 * JOB-049: close the job's open Checkout Session (create-payment expire_checkout), so the old page can't be paid
 * alongside a re-post. "paid" when Stripe says it went through after all. A fault is reported and answered
 * "unknown": the poster still goes back to Review, and escrow's own re-mint retires that page before a new one.
 */
export function expireCancelledCheckout(jobId: string): Promise<LeftCheckout> {
  const already = asking.get(jobId);
  if (already) return already;
  const ask = askServer(jobId).finally(() => asking.delete(jobId));
  asking.set(jobId, ask);
  return ask;
}

async function askServer(jobId: string): Promise<LeftCheckout> {
  try {
    const { data, error } = await supabase.functions.invoke("create-payment", { body: { action: "expire_checkout", jobId } });
    if (error) throw await functionInvokeError(error);
    const answer = (data ?? {}) as { paid?: unknown; expired?: unknown };
    if (answer.paid === true) return "paid";
    if (answer.expired === true) return "expired";
    return "unknown";
  } catch (err) {
    report(err, { severity: "warning", tags: { source: "postJob.expireCancelledCheckout" }, context: { job_id: jobId } });
    return "unknown";
  }
}
