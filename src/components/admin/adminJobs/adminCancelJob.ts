import { supabase } from "@/integrations/supabase/client";
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enJobPoster";
import { rpcErrorCode } from "@/components/admin/adminRpcErrorCopy";

/** What admin_cancel_job's refusals mean, in words an admin can act on (JOB-562): raised code -> i18n key. */
const REFUSALS: Record<string, MsgKey> = {
  use_refund_poster: "jp.adminCancelPaid",
  job_changed: "jp.adminCancelChanged",
  already_cancelled: "jp.adminCancelAlready",
  job_not_found: "jp.adminCancelGone",
  reason_required: "jp.adminCancelReason",
  admin_is_party: "jp.adminCancelParty",
  decide_in_disputes: "jp.adminCancelDispute",
};

/**
 * JOB-562: Remove Job and Manual Override > Cancel go through admin_cancel_job, never a raw status write. The server
 * refuses a job whose money is paid or about to be (Refund Poster moves that money) and records the cancel as the
 * admin's, so the hourly sweep refunds the poster in full with no late-cancel fee.
 */
export async function adminCancelJob(args: { jobId: string; expectedStatus: string; reason: string; removal: boolean }): Promise<void> {
  const { error } = await supabase.rpc("admin_cancel_job", {
    p_job_id: args.jobId,
    p_expected_status: args.expectedStatus,
    p_reason: args.reason,
    p_removal: args.removal,
  });
  if (!error) return;
  // The refusal's code, read through the admin copy table (rpcErrorCopyCoverage); its words in the admin's language.
  const code = rpcErrorCode("admin_cancel_job", error);
  throw new Error(t(code && code in REFUSALS ? REFUSALS[code] : "jp.adminCancelFailed"));
}

/**
 * JOB-562: Remove and Cancel are offered only while no money has been paid out or is about to be, and never on a
 * disputed job (its money is decided in Disputes; admin_cancel_job refuses it with decide_in_disputes).
 */
export const adminCanCancelJob = (job: { status: string; payment_status?: string | null }) =>
  job.status !== "completed" && job.status !== "cancelled" && job.status !== "disputed" && job.payment_status !== "payout_pending" && job.payment_status !== "released";

/** Money states a Re-open can't undo: refunded or voided, being voided, paid out or about to be, or pulled back by the bank. */
const REOPEN_BLOCKED_PAYMENT = new Set(["refunded", "cancelled", "cancelling", "payout_pending", "released", "chargeback"]);

/**
 * JOB-563 review: Manual Override > Re-open writes status 'open' and clears only the cancel columns. On a refunded or
 * voided job, or one whose Helpr (or crew) is on it with the money held, that left an open job nobody can pay for:
 * payment_status stayed refunded/escrow and helper_id stayed on it. Re-open is offered (and run) only when none of
 * that is true, and never on a job that is already open, completed or in a dispute.
 */
export const adminCanReopenJob = (job: { status: string; payment_status?: string | null; helper_id?: string | null; is_group_job?: boolean | null }) => {
  if (job.status === "open" || job.status === "completed" || job.status === "disputed") return false;
  const pay = job.payment_status ?? "";
  if (REOPEN_BLOCKED_PAYMENT.has(pay)) return false;
  return !(pay === "escrow" && (!!job.helper_id || job.is_group_job === true));
};
