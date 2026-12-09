import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/**
 * May the signed-in member open a payout account yet: the server's answer (public.payout_setup_hire_allowed_for_me),
 * read once. The same read as usePayoutSetupHireStatus's query (src/hooks/usePayoutSetupHireAllowed.ts keeps its own
 * copy for its guards). The hired prompt re-asks with it before it opens (FTU-0324, useHiredPayoutPrompt).
 */
export async function fetchPayoutSetupHireAllowed(): Promise<boolean> {
  const res = await supabase.rpc("payout_setup_hire_allowed_for_me");
  // Not deployed yet (the web build can reach prod before db-deploy): not hired.
  if (res.error && isMissingRpcNamed(res.error, "payout_setup_hire_allowed_for_me")) return false;
  return unwrap(res) === true;
}
