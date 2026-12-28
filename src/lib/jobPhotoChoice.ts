/** The customer's yes or no to their job's photos on the Helpr's public page (PRO-01; 20261228061016). */
import { supabase } from "@/integrations/supabase/client";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

export const jobPhotoChoiceKey = (jobId: string) => ["job-photo-choice", jobId] as const;

/** true = they said yes, false = not asked yet or no, null = nothing to ask them. */
export async function fetchMyJobPhotoChoice(jobId: string): Promise<boolean | null> {
  const res = await supabase.rpc("my_job_photo_choice", { p_job_id: jobId });
  if (res.error && isMissingRpcNamed(res.error, "my_job_photo_choice")) return null;
  const data = unwrap(res);
  return typeof data === "boolean" ? data : null;
}

export async function setMyJobPhotoChoice(jobId: string, ok: boolean): Promise<boolean> {
  return unwrap(await supabase.rpc("set_my_job_photo_choice", { p_job_id: jobId, p_ok: ok })) === true;
}

/** Why the answer was refused, in plain words; null when it is not a refusal we have words for. */
export const jobPhotoChoiceRefusal = (e: unknown) => rpcErrorMessage("set_my_job_photo_choice", e);
