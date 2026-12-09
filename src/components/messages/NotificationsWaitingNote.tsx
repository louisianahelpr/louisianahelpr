import { useNavigate } from "react-router-dom";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { useInboxCounts } from "@/components/inbox/useInboxCounts";
import { inboxPath } from "@/components/inbox/inboxTab";
import { BarkPillButton } from "@/components/ui/BarkPillButton";

/**
 * V-256 (visual audit 12-3): the Inbox icon showed a red 16 while Messages said "No unread messages. You're all caught
 * up." The 16 was on the Notifications tab, which is easy to miss. When Messages has nothing to list and notifications
 * are waiting, this line says so and takes the reader there. It reads the same shared count as the badge
 * (useInboxCounts: no request of its own), so the two numbers never disagree. Nothing shows at 0.
 */
export function NotificationsWaitingNote({ userId }: { userId: string | null }) {
  const { notifications } = useInboxCounts(userId);
  const navigate = useNavigate();
  if (notifications <= 0) return null;
  return (
    <div data-testid="messages-notifications-waiting" className="shrink-0 flex flex-col items-center gap-2 px-4 pt-4 text-center">
      <p className="font-sans text-ds-13 text-muted-foreground">
        {notifications === 1 ? t("msg.notifWaitingOne") : t("msg.notifWaitingN", { n: notifications })}
      </p>
      {/* Outline, not filled: the empty state under it already has the region's one olive button. */}
      <BarkPillButton variant="outline" onClick={() => navigate(inboxPath("notifications"))}>
        {t("msg.seeNotifications")}
      </BarkPillButton>
    </div>
  );
}
