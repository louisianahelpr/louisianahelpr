import "@/lib/i18n/enJobWorking";
import { MessageCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import { JobActionChip, JobActionRow } from "@/components/job-card/JobActionRow";
import { Button } from "@/components/ui/button";
import { posterThreadPath, usePosterWroteFirst } from "@/hooks/usePosterWroteFirst";

/**
 * JOB-161: once the person who posted the job writes to a waiting applicant, the applicant can write back, but the
 * only way to that thread was the inbox. "Message <name>" sits on the pending card and the job page then, and ONLY
 * then: an applicant still never writes first (docs/JOB-LIFECYCLE.md rule 4).
 */
export function MessagePosterBack({ jobId, posterId, viewerId, posterFirst, as }: {
  jobId: string; posterId: string; viewerId: string; posterFirst: string | null; as: "chip" | "button";
}) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  if (!usePosterWroteFirst({ jobId, posterId, viewerId, enabled: true })) return null;
  const label = posterFirst ? t("jw.messageName", { name: posterFirst }) : t("jw.messageThem");
  const go = () => navigate(posterThreadPath(jobId, posterId));
  if (as === "chip") {
    return (
      <JobActionRow columns={1} className="mb-1.5">
        <JobActionChip icon={MessageCircle} label={posterFirst ? t("jw.messageName", { name: posterFirst }) : t("jw.messageThem")} ariaLabel={label} tone="message" onClick={go} />
      </JobActionRow>
    );
  }
  return (
    <Button variant="outline" size="lg" className="mb-2 w-full rounded-full" onClick={go}>
      <MessageCircle aria-hidden="true" /> {label}
    </Button>
  );
}
