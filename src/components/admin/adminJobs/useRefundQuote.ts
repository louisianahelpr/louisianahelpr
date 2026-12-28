import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { userFacingError } from "@/lib/userFacingError";
import type { RefundQuote } from "./refundPlan";

export interface RefundQuoteState { quote: RefundQuote | null; error: string | null; reload: () => void }

const isQuote = (v: unknown): v is RefundQuote => {
  const q = v as Partial<RefundQuote> | null;
  return !!q && Number.isSafeInteger(q.refundableCents) && Number.isSafeInteger(q.alreadyRefundedCents) && Array.isArray(q.refunds);
};

/** What can still go back on this job and every refund already on it, asked fresh each time the window opens. */
export function useRefundQuote(jobId: string | undefined): RefundQuoteState {
  const [quote, setQuote] = useState<RefundQuote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  useEffect(() => {
    setQuote(null);
    setError(null);
    if (!jobId) return;
    let live = true;
    void (async () => {
      try {
        const { data, error: failed } = await supabase.functions.invoke("create-payment", { body: { action: "admin_refund_quote", jobId } });
        if (failed) throw new Error(await functionErrorMessage(failed, "Couldn’t check what can be refunded."));
        if (!isQuote(data)) throw new Error("Couldn’t check what can be refunded.");
        if (live) setQuote(data);
      } catch (err: unknown) {
        report(err, { severity: "warning", tags: { source: "AdminJobs.refundQuote" }, context: { jobId } });
        if (live) setError(userFacingError(err, "Couldn’t check what can be refunded."));
      }
    })();
    return () => { live = false; };
  }, [jobId, turn]);
  return { quote, error, reload };
}
