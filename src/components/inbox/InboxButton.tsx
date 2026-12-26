import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatUnreadBadge } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useLanguage } from "@/lib/i18n/language";
import { prefetchOnIntent } from "@/components/notificationPanel/notificationFeed";
import { report } from "@/lib/errorLogger";
import { leaveIsGuarded } from "@/lib/leaveGuardRegistry";
import { loadModule } from "@/lib/loadModule";
import { INBOX_PATH, inboxIconTab, inboxPath, lastInboxTab } from "./inboxTab";
import { useInboxCounts } from "./useInboxCounts";

/**
 * THE INBOX ICON (owner 11-15: "Merge messages and notifications into one, like Vinted does"). ONE top-bar control in
 * place of the phone's Messages button and the bell (and the desktop bar's bell), with ONE badge: unread message
 * threads + unread notifications, read from the two shared stores (useInboxCounts, no request of its own). It opens
 * the Inbox on the tab the member last chose (inboxTab.ts). Once the browser is idle it holds the arrival chime the
 * mounted bell used to add (inboxArrivalAlerts.ts). Guard: src/test/inboxOneIconTwoTabs.test.tsx.
 */
/** V-034 (fix queue 1203): `showLabel` (the desktop bar) writes "Inbox" next to the tray; every width gets a tooltip. */
export default function InboxButton({ className, showLabel = false }: { className?: string; showLabel?: boolean }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user } = useCurrentUser();
  const { total, messages, notifications } = useInboxCounts(user?.id);
  const { t } = useLanguage();
  const here = pathname === INBOX_PATH;

  useEffect(() => {
    let release: (() => void) | null = null;
    let live = true;
    // Once the browser is idle (never in the first paint's way): the chime's code is not needed to draw anything.
    const start = () => {
      void loadModule(() => import("./inboxArrivalAlerts")).then(
        (m) => { if (live && m) release = m.holdArrivalAlerts((path) => navigate(path)); },
        (err: unknown) => report(err, { severity: "warning", tags: { area: "chunk", op: "inboxArrivalAlerts" } }),
      );
    };
    const idle = typeof window.requestIdleCallback === "function";
    const handle = idle ? window.requestIdleCallback(start, { timeout: 4000 }) : window.setTimeout(start, 1500);
    return () => {
      live = false;
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
      release?.();
    };
  }, []);

  const goInbox = () => {
    const to = inboxPath(inboxIconTab(lastInboxTab(), messages, notifications));
    if (!leaveIsGuarded(to)) navigate(to); // SHO-046: a form with unsaved edits asks first
  };
  const name = t("inbox.title");
  // Area 08 M7 (design audit 11-18): on the Inbox itself the page's own tabs carry the counts; a second badge in the
  // top bar repeated them, so the badge is not drawn there. FTU-0192 (audit 12-3): the icon itself stays, lit in bark
  // with aria-current="page", as the phone's "you are here" mark (no dock tab lights on /messages).
  const badge = here ? 0 : total;
  return (
    <Button
      type="button"
      variant="ghost"
      size="iconCompact"
      // WCAG 2.5.3: the badge's visible count is part of the name ("Inbox, 3 unread").
      // FTU-1705: when the tap opens Notifications because only notifications are unread, the name says so.
      aria-label={badge > 0 ? t(messages === 0 ? "inbox.unreadNotifs" : "inbox.unread", { name, n: formatUnreadBadge(badge) }) : name}
      aria-current={here ? "page" : undefined}
      title={name}
      data-testid="top-bar-inbox"
      {...prefetchOnIntent}
      onClick={goInbox}
      className={cn(
        "relative shrink-0 hover:text-foreground [&>svg]:w-[22px] [&>svg]:h-[22px]",
        here ? "text-[hsl(var(--bark))]" : "text-muted-foreground",
        className,
        showLabel && "!w-auto gap-1.5 px-3",
        // UI-21 (audit 12-25): "99+" is 12px wider than two digits and grows to the right, under the photo or off the page.
        !showLabel && formatUnreadBadge(badge).length > 2 && "mr-3",
      )}
    >
      <Inbox aria-hidden />
      {showLabel && <span data-top-bar-word="inbox" className="text-ds-14 font-semibold">{name}</span>}
      {/* WCAG 2.5.3 with the word shown (desktop): the visible text reads "Inbox 4", inside the name "Inbox, 4 unread".
          Without this space the word and the badge's digit ran together ("Inbox4"), which is not in the name (axe
          label-content-name-mismatch, e2e happy-path at 1440). A whitespace-only text node draws nothing in the flex row. */}
      {showLabel && badge > 0 && " "}
      {badge > 0 && (
        <span
          data-top-bar-badge="inbox"
          aria-hidden
          // V-141 (visual audit 12-3): pinned by its RIGHT edge, a wide "99+" grew leftward over the tray and hid it.
          // With the word shown (desktop) the count sits in the row after "Inbox", covering nothing; on the icon-only
          // button it is pinned by its LEFT edge just right of the icon's middle, so it grows outward.
          className={cn(
            "min-w-[16px] h-4 rounded-full text-ds-10 flex items-center justify-center font-bold px-1 whitespace-nowrap",
            showLabel ? "shrink-0" : "absolute top-0.5 left-1/2 ml-1 ring-2 ring-background",
          )}
          // Count badges are --alert, never rust (spec v2 §1.1), as the bell's and the Messages button's were.
          style={{ background: "hsl(var(--alert))", color: "#fff" }}
        >
          {formatUnreadBadge(badge)}
        </span>
      )}
    </Button>
  );
}
