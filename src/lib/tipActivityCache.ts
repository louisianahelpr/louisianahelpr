/**
 * JOB-366 (audit 12-03): a tip the poster just paid on Stripe's page is written into the activity cache when they come
 * back (`/posts?tipped=<job>&tip_to=<Helpr>`), so the Done card stops offering Tip at once.
 *
 * Same reason as reviewActivityCache.ts: the My Posts DETAIL query is persisted and not revalidated on mount, and
 * `tips` is not realtime, so the card kept offering Tip and a second tap opened a second page. Not revalidated
 * here on purpose: the webhook may not have marked the tip paid yet, and a refetch that early would put Tip back.
 * create-payment also answers a repeat within 10 minutes as already paid.
 */
import type { QueryClient } from "@tanstack/react-query";
import { queryClient as sharedQueryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import type { PostedActivityDetail } from "@/hooks/useActivityData";

export function recordTipInActivityCache(jobId: string, helperId: string | null, qc: QueryClient = sharedQueryClient): void {
  qc.setQueriesData<PostedActivityDetail>({ queryKey: [...queryKeys.activity.all, "postedDetail"] }, (old) => {
    const meta = old?.completedJobMeta?.[jobId];
    if (!old || !meta) return old;
    const crewTips = meta.crewTips && helperId
      ? meta.crewTips.map((m) => (m.id === helperId ? { ...m, tipped: true } : m))
      : meta.crewTips;
    return { ...old, completedJobMeta: { ...old.completedJobMeta, [jobId]: { ...meta, tipped: true, crewTips } } };
  });
}
