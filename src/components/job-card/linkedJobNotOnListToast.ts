import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { notOnPostedCopy } from "./useManageDeepLink";

/**
 * JOB-223/231: a `?job=` link whose job is not on Posted. An unpaid draft says so (not "no longer in Posted"), in the
 * reader's language, and the toast opens the job's own page, which can still show it (or JobClosedForMe explains why
 * not). JobListPage's deep-link effect (moved out for the size limit).
 */
export function linkedJobNotOnListToast(job: Parameters<typeof notOnPostedCopy>[0], linkedId: string, navigate: (to: string) => void): void {
      toast(notOnPostedCopy(job), {
        action: { label: wordInLang("dl.openJob", "Open job"), onClick: () => navigate(`/jobs/${encodeURIComponent(linkedId)}`) },
      });
}
