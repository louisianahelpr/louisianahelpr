import { useEffect, useRef } from "react";
import { registerServiceWorker } from "@/lib/pushNotifications";

/**
 * Registers the website's service worker, where the server's web push lands (send-push-notification ->
 * public/sw-push-handlers.js). Mounted by Dashboard.
 *
 * JOB-607 (fix queue 12-03 Q4-61): this hook used to raise a local browser pop-up for every new notifications row
 * while the tab was hidden. That pop-up checked no Push switch, no category or reminder switch and no quiet hours,
 * popped job matches too, and doubled the web push for a member who has it. The web push is the one background
 * alert now; a visible tab gets the in-app chime and toast (notificationPanel/arrivalAlert.ts).
 */
export function useRealtimePush(userId: string | null) {
  const swRegistered = useRef(false);

  useEffect(() => {
    if (!userId) return;
    // Register service worker once
    if (!swRegistered.current) {
      registerServiceWorker();
      swRegistered.current = true;
    }
  }, [userId]);
}
