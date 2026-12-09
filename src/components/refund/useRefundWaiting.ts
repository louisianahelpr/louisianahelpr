import { useContext, useEffect, useState } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { report } from "@/lib/errorLogger";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * JOB-287 (audit 12-03): whether a refund request on this job waits for the Helpr's answer. While it does,
 * create-payment refuses the release (trg_refuse_payout_pending_while_refund_requested), so the Posted card's Approve
 * says so instead of offering a tap that fails.
 *
 * Reads the same cache entry as useRefundRequest (["refund-request", jobId]) when a QueryClient is mounted, and follows
 * it, so a withdrawn or answered request frees Approve at once. Only reads at all while `enabled` (a card waiting on
 * the poster's approval with the refund switch on), so a card without a QueryClient around it draws as before.
 *
 * Land #5225 (12-09): lib/refundRequests loads on demand. posterFaceAction is on /posts' first screen, and a static
 * import put refundRequests (12 KB raw) in signed-in-shared, which every signed-in first screen downloads: /home went
 * 294 -> 297 KB gz over its critical-path budget, and notDeployedYet dragged home-schedule-reads onto /home's path.
 */
// Loaded alone, then called (dynamicImportThenDoesNoWork). An empty module (a recovery reload is on its way) waits on
// untilReload(), so the card keeps its Approve as before and the reload brings the read back.
const refundRequestsModule = () => loadModule(() => import("@/lib/refundRequests"));
const fetchLatestRefundRequest = async (jobId: string) => ((await refundRequestsModule()) ?? (await untilReload())).fetchLatestRefundRequest(jobId);
export function useRefundWaiting(jobId: string, enabled: boolean): boolean {
  const client = useContext(QueryClientContext);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const key = ["refund-request", jobId];
    const read = client
      ? client.fetchQuery({ queryKey: key, queryFn: () => fetchLatestRefundRequest(jobId), staleTime: 30_000 })
      : fetchLatestRefundRequest(jobId);
    read.then(
      (r) => { if (live) setWaiting(r?.status === "open"); },
      (err) => report(err, { severity: "warning", tags: { area: "refund", op: "useRefundWaiting" }, context: { jobId } }),
    );
    const unsubscribe = client?.getQueryCache().subscribe((e) => {
      if (!live || e.query.queryKey[0] !== "refund-request" || e.query.queryKey[1] !== jobId) return;
      const data = e.query.state.data as { status?: string } | null | undefined;
      setWaiting(data?.status === "open");
    });
    return () => {
      live = false;
      unsubscribe?.();
    };
  }, [client, jobId, enabled]);
  return enabled && waiting;
}
