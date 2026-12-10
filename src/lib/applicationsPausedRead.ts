/**
 * FTU-1658 (Q3-36): the end of the signed-in member's own active "Restrict applications" (helper_shadowbans), from
 * my_applications_paused_until() (20261209121000), or null when there is none. The member can't read
 * helper_shadowbans itself (admin-only RLS). Not deployed yet: null, quietly. Any other failure is reported and
 * reads as null, so Warnings and strikes shows what it showed before.
 */
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { isMissingRpcNamed } from "@/lib/missingRpc";

export async function fetchMyApplicationsPausedUntil(): Promise<string | null> {
  const { data, error } = await supabase.rpc("my_applications_paused_until");
  if (error) {
    if (!isMissingRpcNamed(error, "my_applications_paused_until")) {
      report(error, { severity: "warning", tags: { source: "fetchMyApplicationsPausedUntil" } });
    }
    return null;
  }
  return typeof data === "string" && data ? data : null;
}
