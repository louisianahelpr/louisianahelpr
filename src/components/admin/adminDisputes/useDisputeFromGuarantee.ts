import { useQuery } from "@tanstack/react-query";
import { fetchGuaranteeClaim } from "@/lib/guarantee";

/**
 * JOB-465 / JOB-474: is this dispute born of a Helpr Guarantee request? The same read (and cache key) as
 * AdminGuaranteeNote. `known` is false while loading or after a failed read, so callers never guess.
 */
export function useDisputeFromGuarantee(jobId: string): { known: boolean; fromGuarantee: boolean } {
  const read = useQuery({ queryKey: ["guarantee", jobId], queryFn: () => fetchGuaranteeClaim(jobId) });
  const status = read.data?.status;
  return { known: read.isSuccess, fromGuarantee: status === "disputed" || status === "escalating" };
}
