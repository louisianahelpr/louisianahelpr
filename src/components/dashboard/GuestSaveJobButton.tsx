import { Bookmark } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { rememberPendingSave, signupUrlFor } from "@/lib/jobIntent";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-012 (fix queue 1203): a guest's save on the Browse sheet (GuestJobPreview) and the shared-link page
 * (GuestJobPage). The owner's 2026-08-24 rule: a guest's save shouldn't dead-end. Same steps as JobDetailFooter's
 * guest bookmark: the job is remembered as a PENDING SAVE (lib/jobIntent), then sign-up carries the job; once a
 * session exists usePendingSaveConsumer writes the saved_jobs row and says "Job saved".
 * Guard: src/test/fixQueue1203/q4-66.test.tsx.
 */
export function GuestSaveJobButton({ jobId }: { jobId: string }) {
  const navigate = useNavigate();
  return (
    <RoundIconButton
      data-guest-save-job=""
      aria-label={wordInLang("pub.job.saveGuest", "Save this job. You’ll sign up to keep it.")}
      onClick={() => {
        rememberPendingSave(jobId);
        navigate(signupUrlFor(`/jobs/${jobId}`));
      }}
      className="btn-press"
      style={{ background: "hsl(var(--bark) / 0.08)", border: "0.5px solid hsl(var(--bark) / 0.28)", color: "hsl(var(--bark))" }}
    >
      <Bookmark className="w-4 h-4" aria-hidden="true" />
    </RoundIconButton>
  );
}
