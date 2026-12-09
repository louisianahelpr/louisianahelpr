/**
 * A job status as the POSTER reads it (FTU-0390 review, fix queue 12-03 Q3-12). The poster's two answers go by their
 * button names, Approve and release and Something's not right, so a fix they asked for reads "Fix asked", never
 * "Revision requested". The Helpr and admin keep jobStatusLabel's canonical words.
 */
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";
import { jobStatusLabel } from "@/lib/statusLabels";

export function posterJobStatusLabel(status: string | null | undefined): string {
  if (status === "revision_requested") return t("cp.chip.revision_requested.poster");
  return jobStatusLabel(status);
}
