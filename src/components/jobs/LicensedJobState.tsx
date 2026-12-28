import { BadgeCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enPublic";

/**
 * A shared link to a job only licensed Helprs can see (JFI-26). It used to say the job "isn't open anymore", though it is.
 * Signed out, "Add a license" goes through log in first.
 */
export function LicensedJobState({ needs, signedIn }: { needs: 2 | 3; signedIn: boolean }) {
  const navigate = useNavigate();
  const licenses = "/profile?tab=credentials";
  return (
    <div className="mx-auto w-full max-w-[440px] flex" data-job-licensed={needs}>
      <EmptyState
        variant="inline"
        icon={BadgeCheck}
        title={needs === 3 ? wordInLang("pub.job.insuredTitle", "This job is for licensed and insured pros") : wordInLang("pub.job.licensedTitle", "This job is for licensed pros")}
        body={needs === 3
          ? wordInLang("pub.job.insuredBody", "It’s open, but only Helprs with a checked license and insurance can see it and apply. Have both? Add them to your profile.")
          : wordInLang("pub.job.licensedBody", "It’s open, but only Helprs with a checked license can see it and apply. Have one? Add it to your profile.")}
        action={
          <div className="flex w-full flex-col items-center gap-3">
            <Button variant="primary" size="lg" className="w-full max-w-[280px] rounded-full" onClick={() => navigate(signedIn ? licenses : `/login?redirect=${encodeURIComponent(licenses)}`)}>
              {wordInLang("pub.job.addLicense", "Add a license")}
            </Button>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => navigate(signedIn ? "/jobs?tab=browse" : "/browse")}>
              {wordInLang("pub.job.seeOpen", "See open jobs")}
            </Button>
          </div>
        }
      />
    </div>
  );
}
