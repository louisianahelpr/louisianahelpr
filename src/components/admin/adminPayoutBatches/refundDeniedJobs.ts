import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage, unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { userFacingError } from "@/lib/userFacingError";
import { warnIfGiftNotReturned } from "@/components/admin/giftRestoreWarning";

/** One job whose pay a denied payout was holding. */
export interface DeniedJob {
  id: string;
  title: string;
  budget: number;
  /** Several people were paid from this job's money, so a full refund would take the others' pay too. */
  crew: boolean;
}

/**
 * JOB-576: the jobs a Deny sends back. The same read the payout batch and "Send Payout" use, so what is refunded is
 * exactly what was held: a job already refunded, paid out or in an open dispute is not in it.
 */
export async function fetchDeniedJobs(helperId: string): Promise<DeniedJob[]> {
  const ids = (unwrap(await supabase.rpc("get_payout_batch_job_ids", { p_helper_id: helperId })) ?? []).map((r) => r.job_id);
  if (ids.length === 0) return [];
  const rows = unwrap(await supabase.from("jobs").select("id, title, budget, is_group_job, helpers_needed").in("id", ids)) ?? [];
  // A held job this read could not show is an error, never a job quietly left out of the refund.
  if (rows.length !== ids.length) throw new Error("Couldn't load every held job. Try again.");
  return rows.map((j) => ({
    id: j.id,
    title: j.title,
    budget: Number(j.budget),
    crew: !!j.is_group_job && Number(j.helpers_needed ?? 1) > 1,
  }));
}

/**
 * Refunds each one-Helpr job in full through `admin_refund_general` (it claims the job first, reuses a refund that is
 * already there, puts a gift back, writes the audit row, and tells both people why). One at a time; a failure is
 * returned by job title, not thrown, so the rest still go back. Crew jobs are never touched here.
 */
export async function refundDeniedJobs(jobs: DeniedJob[], reason: string): Promise<{ refunded: number; failures: string[] }> {
  const failures: string[] = [];
  let refunded = 0;
  for (const job of jobs.filter((j) => !j.crew)) {
    try {
      const { data, error } = await supabase.functions.invoke("create-payment", {
        body: { action: "admin_refund_general", jobId: job.id, reason },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Couldn't issue that refund. Try again."));
      const refused = (data as { error?: string } | null)?.error;
      if (refused) throw new Error(refused);
      warnIfGiftNotReturned(data);
      refunded += 1;
    } catch (err) {
      report(err, { tags: { source: "money.denyRefund", action: "admin_refund_general", screen: "/admin" }, context: { jobId: job.id } });
      failures.push(`${job.title}: ${userFacingError(err, "Couldn't issue that refund. Try again.")}`);
    }
  }
  return { refunded, failures };
}
