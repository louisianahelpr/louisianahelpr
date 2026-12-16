import { useEffect } from "react";
import { toast } from "sonner";
import { POST_PARTIAL_COPY, takePostPartial } from "./postPartialProblems";

/**
 * PaymentSuccess, JOB-056: tell the poster what did not attach to the job they just paid for, and where to fix it.
 * The posting screen's own toast left for Stripe a second later; this screen stays, so the words are read.
 */
export function useTellPostPartial(jobId: string | null): void {
  useEffect(() => {
    const kinds = takePostPartial(jobId);
    if (kinds.length === 0) return;
    toast.warning("Your job posted, but not everything attached", {
      description: kinds.map((k) => POST_PARTIAL_COPY[k]).join(" "),
      duration: 20000,
    });
  }, [jobId]);
}
