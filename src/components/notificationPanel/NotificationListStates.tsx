/**
 * The notification list's three non-list states: could not load, still loading, and nothing to show. Moved out of
 * NotificationPanelView.tsx (fix queue Q3-16) so the panel stays under the component size limit.
 *
 * FTU-0502 / FTU-0504: every word goes through t(), and the load-failed line says "You're offline" when the device
 * is offline instead of blaming our side. FTU-0493: the empty list names what lands here (offers, sales, job updates,
 * payouts), says chats are in Messages, and offers a way to the settings; "Show all" is a real control.
 */
import { AlertTriangle, CheckCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifications";

const isOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/*
 * A failed initial load takes precedence over the "All caught up" empty state: the user must be able to tell
 * "nothing happened" from "we couldn't ask". Deliberately NOT `<ErrorState>` (a full frosted card sized for a page
 * overflowed the ~450px dropdown and pushed "Try again" below the fold); the compact shape keeps the action visible.
 */
export function NotificationLoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="px-6 py-7 flex flex-col items-center text-center gap-2">
      <ReportErrorScreen source="NotificationPanel" title={t("notif.loadFailed")} />
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center"
        style={{ background: "hsl(var(--burnt-sienna) / 0.10)", border: "0.5px solid hsl(var(--burnt-sienna) / 0.22)" }}
      >
        <AlertTriangle className="w-5 h-5" style={{ color: "hsl(var(--burnt-sienna))" }} />
      </div>
      <p className="font-display font-bold leading-tight text-ds-15" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>
        {t("notif.loadFailed")}
      </p>
      <p className="font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {/* FTU-0504: offline is the member's connection, not our server. */}
        {isOnline() ? t("notif.loadFailedOurSide") : t("notif.loadFailedOffline")}
      </p>
      <Button type="button" variant="primary" size="sm" onClick={onRetry} className="mt-1">
        {t("notif.tryAgain")}
      </Button>
    </div>
  );
}

/*
 * NOT ANSWERED YET. Before the first successful load an empty list means "we haven't heard back". `aria-busy` is the
 * machine-readable half of the loading line: every harness in this repo keys on it (press-every-control run
 * 35692554813 passed shards that walked an unanswered bell as an empty one).
 */
export function NotificationListLoading() {
  const { t } = useLanguage();
  return (
    <div role="status" aria-busy="true" className="px-6 py-7 flex flex-col items-center text-center gap-2">
      <Loader2 className="w-5 h-5 animate-spin motion-reduce:animate-none" style={{ color: "hsl(var(--olivewood) / 0.8)" }} aria-hidden="true" />
      <p className="font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {t("notif.loading")}
      </p>
    </div>
  );
}

/*
 * COMPACT empty state (owner, 2026-08-30): one small glyph, one line, one way out. FTU-0493: under Unread with read
 * rows, "Show all" switches the filter; with nothing at all, a ghost button opens the notification settings.
 */
export function NotificationListEmpty({ unreadOnly, onShowAll, onOpenSettings, inline = false }: { unreadOnly: boolean; onShowAll: () => void; onOpenSettings: () => void; inline?: boolean }) {
  const { t } = useLanguage();
  // V-289 (visual audit 12-3): on the Inbox page the Notifications tab's empty state was a small 12px block pinned to
  // the top while the Messages tab beside it uses the shared EmptyState (88px circle, section title, real button).
  // The page draws the shared one too; the bell's small panel keeps the compact block below.
  if (inline) {
    return (
      <div data-testid="notif-empty" data-notif-empty-page="" className="flex-1 flex flex-col">
        <EmptyState
          variant="bare"
          icon={CheckCheck}
          title={unreadOnly ? t("notif.nothingUnread") : t("notif.nothingNew")}
          body={unreadOnly ? null : t("notif.landHere")}
          action={
            unreadOnly ? (
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onShowAll} data-testid="notif-empty-show-all">
                {t("notif.switchToAll")}
              </Button>
            ) : (
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onOpenSettings} data-testid="notif-empty-settings">
                {t("notif.settings")}
              </Button>
            )
          }
        />
      </div>
    );
  }
  return (
    <div data-testid="notif-empty" className="px-6 py-7 flex flex-col items-center text-center gap-2">
      <div
        className="w-10 h-10 rounded-full flex items-center justify-center"
        style={{ background: "hsl(var(--bark) / 0.08)", border: "0.5px solid hsl(var(--olivewood) / 0.14)" }}
      >
        <CheckCheck className="w-5 h-5" style={{ color: "hsl(var(--bark))" }} />
      </div>
      <p className="font-display font-bold leading-tight text-ds-15" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.02em" }}>
        {unreadOnly ? t("notif.nothingUnread") : t("notif.nothingNew")}
      </p>
      {unreadOnly ? (
        <Button type="button" variant="link" size="sm" onClick={onShowAll} data-testid="notif-empty-show-all">
          {t("notif.switchToAll")}
        </Button>
      ) : (
        <>
          <p className="font-sans text-ds-12 leading-snug" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {t("notif.landHere")}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={onOpenSettings} data-testid="notif-empty-settings">
            {t("notif.settings")}
          </Button>
        </>
      )}
    </div>
  );
}
