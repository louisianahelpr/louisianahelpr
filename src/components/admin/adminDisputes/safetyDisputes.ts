import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { toast } from "sonner";

/**
 * JWO-23: which of these disputes say someone may be in danger. The server reads the reason AND the private words about one
 * crew member (admin_list_safety_disputes, the same rule that texts the owner), so a crew's neutral line can't hide it.
 */
export async function fetchSafetyDisputes(disputeIds: string[]): Promise<Set<string>> {
  if (disputeIds.length === 0) return new Set();
  const { data, error } = await supabase.rpc("admin_list_safety_disputes", { p_dispute_ids: disputeIds });
  if (error) {
    // Not deployed yet: no mark, as before.
    if (!isMissingRpcNamed(error, "admin_list_safety_disputes")) {
      report(error, { tags: { source: "AdminDisputes.loadSafety" } });
      toast.error("Couldn’t check which disputes are about safety. Read each one.");
    }
    return new Set();
  }
  return new Set((data as string[] | null) ?? []);
}
