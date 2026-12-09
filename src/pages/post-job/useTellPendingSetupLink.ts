import { useEffect } from "react";
import { toast } from "sonner";
import { report } from "@/lib/errorLogger";
import { backgroundImport } from "@/lib/chunkReload";
import { wordInLang } from "@/lib/i18n/inLang";
import { linkSetupJobOnceMore, takePendingSetupLink } from "@/lib/declutter/setupLinkPending";

/**
 * PaymentSuccess, Q1942: a Declutter "Add a Helpr" job whose order link failed at posting is linked again here, and
 * the buyer is told only if it still fails. Posting redirected to Stripe a second after its own toast; this screen
 * stays, so the words are read. A link that lands now needs no words: the order card shows the Helpr booked.
 */
export function useTellPendingSetupLink(jobId: string | null): void {
  useEffect(() => {
    const pending = takePendingSetupLink(jobId);
    if (!pending) return;
    void (async () => {
      const result = await linkSetupJobOnceMore(async () => {
        // Loaded only when a link is pending, so PaymentSuccess's chunk does not carry it.
        const { linkSetupJob } = await backgroundImport(() => import("@/lib/declutter/setupHelpr"), "declutter-setup-helpr");
        return linkSetupJob(pending.orderId, pending.jobId);
      });
      // Told even if the buyer has left this screen: the toast is app-wide, and the record was taken once.
      if (result.ok) return;
      report(result.err, { severity: "warning", tags: { source: "PaymentSuccess.linkDeclutterSetup" }, context: { job_id: pending.jobId } });
      // DEC-539 (fix queue 1203): the job is posted and paid by now; only the order link is missing, so say that
      // first and where to find it, never a refusal that reads like the booking failed. A warning, not a red error:
      // the job is booked, only the order link is missing (review of Q4-49).
      toast.warning(wordInLang("jw.page.setupLinkBooked", "Your Helpr job is posted"), {
        description: result.why ?? wordInLang("jw.page.setupLinkLater", "It isn't showing on your Declutter order yet. Find it in your posted jobs."),
        duration: 15000,
      });
    })();
  }, [jobId]);
}
