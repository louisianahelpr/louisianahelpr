import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/** The rule's one comparison, as approve_early_crew_members makes it: posted at or after its start. */
export function crewPartApprovesAlone(createdAt: string | null | undefined, since: string | null | undefined): boolean {
  if (!createdAt || !since) return false;
  return Date.parse(createdAt) >= Date.parse(since);
}

/**
 * JOB-508: is an early crew member's part on this job approved on its own after 24 hours? Only on crew jobs posted
 * since the rule began (public.crew_auto_approval_since, 20261222200206). FALSE while loading, on any error, and while
 * the function is not deployed yet: a screen never promises an approval the server may not make.
 */
export function useCrewPartApprovesAlone(createdAt: string | null | undefined): boolean {
  const { data } = useQuery({
    queryKey: queryKeys.crewAutoApprovalSince,
    enabled: !!createdAt,
    // Written once in the database, so an answer never goes stale; "not deployed yet" is asked again.
    staleTime: (query) => (query.state.data ? Infinity : 60_000),
    queryFn: async (): Promise<string | null> => {
      const res = await supabase.rpc("crew_auto_approval_since");
      // Not deployed yet (the web build can reach prod before db-deploy).
      if (res.error && isMissingRpcNamed(res.error, "crew_auto_approval_since")) return null;
      return unwrap(res);
    },
  });
  return crewPartApprovesAlone(createdAt, data);
}
