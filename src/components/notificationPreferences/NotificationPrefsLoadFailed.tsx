import { ErrorState } from "@/components/ui/ErrorState";
import { t } from "@/lib/i18n/language"; // FTU-0502
import "@/lib/i18n/enNotifPrefs";

/**
 * The Notifications screen when the member's saved settings could not be read
 * (Q2311): say so and offer a retry. NotificationPreferences keeps every switch
 * disabled while this shows, so no press can save the defaults over them.
 */
export const NotificationPrefsLoadFailed = ({ onRetry }: { onRetry: () => void }) => (
  <div className="p-3">
    <ErrorState
      variant="inline"
      title={t("np.loadFailedTitle")}
      body={t("np.loadFailedBody")}
      onRetry={onRetry}
      retryLabel={t("np.sms.tryAgain")}
    />
  </div>
);
