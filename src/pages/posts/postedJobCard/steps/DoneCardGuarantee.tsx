import { useQuery } from "@tanstack/react-query";
import { canAskForFix, fetchGuaranteeClaim, guaranteeClaimBy, type GuaranteeJob } from "@/lib/guarantee";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";
import { endSentence } from "@/lib/endSentence";

/**
 * JOB-461 / FTU-0400 (fix queue 12-03 Q4-72): the Helpr Guarantee was only on /jobs/:id, so a poster who approved
 * from the Done card never saw the 48 hours they have to say "Not done right". While that window is open (the
 * same canAskForFix the job page's panel reads, with no claim yet), the Done card says until when, and its More
 * menu carries "Not done right", which opens the job page with the form open (#guarantee-fix).
 *
 * The claim is read only while the window could be open, under the panel's own query key, so the job page reuses it.
 * Returns the window's end, or null when there is nothing to offer.
 */
export function useDoneCardGuarantee(job: GuaranteeJob, userId: string): Date | null {
  const windowOpen = canAskForFix(job, userId, null);
  const claim = useQuery({ queryKey: ["guarantee", job.id], queryFn: () => fetchGuaranteeClaim(job.id), enabled: windowOpen });
  if (!windowOpen || claim.isLoading || claim.isError || claim.data) return null;
  return guaranteeClaimBy(job);
}

/** The job page path that opens the "Not done right" form (HelprGuaranteePanel's AskForFix reads the hash). */
export const askForFixPath = (jobId: string) => `/jobs/${jobId}#guarantee-fix`;

/** "Not done right? Tell us by Thu, Dec 4, 4:00 PM." on Louisiana's clock, in the reader's language. */
export function DoneCardGuaranteeLine({ by }: { by: Date }) {
  const when = new Intl.DateTimeFormat(getLang() === "es" ? "es-US" : "en-US", {
    timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  }).format(by);
  return (
    <p className="text-ds-13 text-muted-foreground" data-done-guarantee="">
      {endSentence(wordInLang("gu.tellBy", `Not done right? Tell us by ${when}.`, { when }))}
    </p>
  );
}
