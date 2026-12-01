import "@/lib/i18n/enJobWorking";
import { useLanguage } from "@/lib/i18n/language";

/**
 * The tracker's line under its steps while the Helpr has not confirmed and the confirm window is open (JobTrackingView
 * decides when). Normally it points at JobConfirmation's button below. #31 (deep audit 11-22): once the job day is
 * over JobConfirmation hides that button (the SAME helprConfirmClosed rule, read by the caller as `dayPassed`), so
 * "Confirm the job below" pointed at nothing; the line says what the Helpr CAN do instead.
 */
export function TrackerConfirmNote({ dayPassed, posterName }: { dayPassed: boolean; posterName?: string | null }) {
  // Audit 12-1 High #3: both lines read the member's language.
  const { t } = useLanguage();
  if (dayPassed) {
    const posterFirst = (posterName ?? "").trim().split(/\s+/)[0] || t("jw.dayPassedNobody");
    return (
      <div className="pt-2 border-t border-border">
        <p className="text-ds-11 text-muted-foreground text-center" data-confirm-day-passed="">
          {t("jw.dayPassed", { name: posterFirst })}
        </p>
      </div>
    );
  }
  return (
    <div className="pt-2 border-t border-border">
      <p className="text-ds-11 text-muted-foreground text-center">
        {t("jw.confirmBelow")}
      </p>
    </div>
  );
}
