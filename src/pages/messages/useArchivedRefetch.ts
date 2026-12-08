import { useEffect, useRef } from "react";

/**
 * FTU-0475 review (fix queue 1203 Q4-25): opening the Archived chip reads the inbox again. The inbox reads only the
 * newest messages (inboxWindow.ts), so a thread archived long ago, or before this device's cache filled, needs a
 * fresh read to show up. The menu's old "Archived" item did this on open; the chip is the one way in now, so it does
 * it. Fires once each time the view opens (false to true), never on every render.
 */
export function useArchivedRefetch(archivedView: boolean, userId: string | null, loadConversations: (uid: string) => Promise<unknown>): void {
  const wasOpen = useRef(archivedView);
  useEffect(() => {
    const opened = archivedView && !wasOpen.current;
    wasOpen.current = archivedView;
    if (opened && userId) void loadConversations(userId);
  }, [archivedView, userId, loadConversations]);
}
