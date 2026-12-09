import { useQuery } from "@tanstack/react-query";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import type { JobPageRow } from "./useJobPage";

/**
 * The poster's Helpr on the job page: the hired one, else (JA-49, B107) the one a pending direct offer went to. That
 * Helpr has no helper_id yet and offered_to_helper_id is not selectable, so the poster reads get_job_offer_targets, as
 * Messages does. Null for anyone but the poster. Moved out of JobPage.tsx unchanged (componentSizeRatchet).
 */
export function usePosterHelperId(id: string, isPoster: boolean, job: JobPageRow | undefined): string | null {
  const offerPending = isPoster && job?.status === "open" && job?.direct_offer_status === "pending";
  const offerTarget = useQuery({
    queryKey: ["job-offer-target", id],
    queryFn: async () => (await fetchJobOfferTargets([id])).get(id) ?? null,
    enabled: !!offerPending,
  });
  return isPoster ? job?.helper_id ?? (offerPending ? offerTarget.data ?? null : null) : null;
}
