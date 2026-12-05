import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { pickRequestedProfile } from "@/lib/safeProfiles";

/**
 * JOB-047: the name for a direct offer a draft brings back. loadDraft restored the offer's id but never its name, so
 * the banner read "Direct offer to this Helpr" and the poster could not tell who it goes to. Same read as the
 * ?offerTo= effect in useJobFormEffects: get_safe_profiles, re-matched with pickRequestedProfile, never row [0].
 * Null when there is no name to show (the banner then keeps its own fallback).
 */
export async function fetchOfferHelperName(helperId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("get_safe_profiles", { user_ids: [helperId] });
  if (error) {
    report(error, { severity: "warning", tags: { source: "offerHelperName.draft" }, context: { helper_id: helperId } });
    return null;
  }
  const rows = (Array.isArray(data) ? data : []) as Array<{ user_id?: string | null; profile_id?: string | null; full_name?: string | null }>;
  const name = (pickRequestedProfile(rows, helperId)?.full_name ?? "").trim();
  return name || null;
}
