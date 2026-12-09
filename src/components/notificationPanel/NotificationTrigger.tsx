import { forwardRef } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatUnreadBadge } from "@/lib/format";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifications";

/** WCAG 2.5.3 (axe label-content-name-mismatch, Q1816): the badge's visible count is part of the bell's name. */
function bellLabel(count: number, withMessages: boolean): string {
  const name = withMessages ? t("notif.bellWithMessages") : t("notif.title"); // FTU-0502: in the member's language
  return count > 0 ? t("notif.bellUnread", { name, n: formatUnreadBadge(count) }) : name;
}

/** `withMessages` (Declutter's slim bar, owner 11-08): the bell also holds Messages, so its badge counts both. */
export const NotificationTrigger = forwardRef<HTMLButtonElement, { unreadCount: number; withMessages?: boolean } & React.ComponentPropsWithoutRef<typeof Button>>(
  ({ unreadCount, withMessages = false, className, ...props }, ref) => (
    <Button ref={ref} variant="ghost" size="icon" className={cn("relative", className)} aria-label={bellLabel(unreadCount, withMessages)} data-bell-with-messages={withMessages ? "" : undefined} {...props}>
      <Bell className="w-4 h-4" />
      {unreadCount > 0 && (
        <span
          className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full text-ds-10 leading-none flex items-center justify-center font-bold ring-2 ring-background"
          style={{ background: "hsl(var(--alert))", color: "#fff" }}
        >
          {/* The panel's Unread segment shows this same count, formatted by
              the same function, so the two can never read differently. The
              count is the server's unread total (bellUnreadCount), not the
              fetched page, so "99+" is a reachable state. */}
          {formatUnreadBadge(unreadCount)}
        </span>
      )}
    </Button>
  )
);
NotificationTrigger.displayName = "NotificationTrigger";
