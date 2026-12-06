import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/**
 * Q2008 "Helprs near you": the read (get_helprs_near_me) and its query, shared by Home's on-demand mount
 * (helprsNearYouOnDemand.tsx) and the row itself (HelprsNearYou.tsx), so both watch one cache entry and Home sends one
 * request. Moved out of HelprsNearYou.tsx unchanged (land #5157, Q178): Home holds the read, the row's code loads only
 * once a neighbour is listed.
 */
export interface NearbyHelpr {
  user_id: string;
  full_name: string | null;
  avatar_url: string | null;
  active_now: boolean;
}

const HELPRS_NEAR_ME_KEY = "helprs-near-me";

export async function fetchHelprsNearMe(): Promise<NearbyHelpr[]> {
  const res = await supabase.rpc("get_helprs_near_me");
  if (res.error && isMissingRpcNamed(res.error, "get_helprs_near_me")) return []; // not deployed yet: no row
  return unwrap(res) ?? [];
}

/** The one query both mounts use (same key and options as the row always had). */
export function helprsNearMeQuery(userId: string | undefined) {
  return {
    queryKey: [HELPRS_NEAR_ME_KEY, userId],
    queryFn: fetchHelprsNearMe,
    enabled: !!userId,
    staleTime: 60_000,
  };
}
