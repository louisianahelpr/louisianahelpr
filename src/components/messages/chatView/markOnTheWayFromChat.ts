import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { isExpectedLifecycleRefusal, lifecycleErrorMessage, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { identityRefusal } from "@/lib/identityCheck";
import { askForEnRouteCheck } from "@/lib/enRouteCheckEvent";
import { report } from "@/lib/errorLogger";

/**
 * JOB-537: the chat's "On my way" sets the job step on the server before any words go out, the same RPC the job
 * card's On my way calls (helper_mark_on_the_way: status, departure stamp and tracking row in one transaction, the
 * caller checked as the confirmed Helpr, too-early refused). Resolves true only when the server took it; on a refusal
 * the member reads why (the RPC's own words) and the chat line is not sent. An ID-check refusal points to the job
 * page, where the ID sheet lives; a chat has no sheet to open.
 */
export async function markOnTheWayFromChat(jobId: string): Promise<boolean> {
  const { error } = await supabase.rpc("helper_mark_on_the_way", { p_job_id: jobId });
  if (!error) {
    askForEnRouteCheck(); // JOB-259: no job card is open here to start sharing the location
    return true;
  }
  if (identityRefusal(error)) {
    toast.error(t("msg.qr.onWayFailed"));
    return false;
  }
  if (!isExpectedLifecycleRefusal(error) && !rpcErrorMessage("helper_mark_on_the_way", error)) {
    report(error, { tags: { source: "chat.markOnTheWay" }, context: { jobId } });
  }
  toast.error(rpcErrorMessage("helper_mark_on_the_way", error) ?? lifecycleErrorMessage(error) ?? t("msg.qr.onWayFailed"));
  return false;
}
