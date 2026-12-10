import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enPostJob";

/**
 * FTU-0287 (fix queue Q4-67): a guest's post reopens on Budget after sign-up, past the photos they were told they
 * could add after signing up. This card, at the top of Budget, offers them once: Add photos goes back to Details
 * with the photos open; Skip hides it. The green primary sits on the right of the pair (buttonPairsPrimaryRight).
 */
export function ResumePhotosCard({ onAddPhotos, onSkip }: { onAddPhotos: () => void; onSkip: () => void }) {
  return (
    <section data-testid="resume-photos-card" className="rounded-[20px] liquid-glass p-card space-y-3">
      <div className="space-y-1">
        <h3 className="font-sans text-ds-15 font-semibold">{t("postJob.resume.photosTitle")}</h3>
        <p className="text-ds-13 text-muted-foreground">{t("postJob.resume.photosBody")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={onSkip}>
          {t("postJob.resume.skip")}
        </Button>
        <Button type="button" variant="primary" size="sm" className="rounded-full" onClick={onAddPhotos}>
          {t("postJob.resume.addPhotos")}
        </Button>
      </div>
    </section>
  );
}
