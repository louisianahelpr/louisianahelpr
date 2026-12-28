/**
 * The bell's panel, drawn (Q806, 2026-11-05: moved verbatim out of NotificationPanel.tsx, which keeps the shared
 * store read, the loads, the realtime feed, push and the handlers in useNotificationPanelModel). Every value it reads
 * comes in as the model; it holds no state of its own.
 */
import { ListRow } from "@/components/ui/ListRow";
import { RowTitleButton } from "@/components/ui/RowTitleButton";
import { Button } from "@/components/ui/button";
import { prefetchOnIntent } from "@/components/notificationPanel/notificationFeed";
import { BellRing, CheckCheck, ChevronRight, MessageSquare, Settings } from "lucide-react";
import { useBellMessagesUnread } from "@/components/notificationPanel/useBellMessagesUnread";
import { formatUnreadBadge } from "@/lib/format";
import { FilterChips } from "@/components/ui/FilterChips";
import { Popover, PopoverTrigger, PopoverContent, PopoverPortal, PopoverAnchor, PopoverDismissLayer } from "@/components/ui/popover";
import { AnchoredPanelHeader, AnchoredPanelSegmented, screenPanelContentClass, screenPanelContentProps } from "@/components/ui/anchoredPanel";
import PullToRefreshWrapper from "@/components/PullToRefreshWrapper";
import type { Notification, Filter } from "@/components/notificationPanel/types";
import { timeAgo, foldByJob, declutterNoticeItemId, JOBS_POSTED_HREF, plainNoticeWords, plainNoticeTitle } from "@/components/notificationPanel/notificationPanelHelpers";
import { NotificationLeading } from "@/components/notificationPanel/NotificationLeading";
import { useNotificationItemPhotos } from "@/components/notificationPanel/useNotificationItemPhotos";
import { JobFoldToggle } from "@/components/notificationPanel/JobFoldToggle";
import { NotificationLoadFailed, NotificationListLoading, NotificationListEmpty } from "@/components/notificationPanel/NotificationListStates";
import { DaySection } from "@/components/notificationPanel/DaySection";
import { NotificationTrigger } from "@/components/notificationPanel/NotificationTrigger";
import { NotificationMessage } from "@/components/notificationPanel/NotificationMessage";
import { quickActionFor, CHOOSE_PICKUP_LABEL, SET_UP_PAYOUTS_LABEL } from "@/components/notificationPanel/quickActions";
import { PayoutSetupPillGate } from "@/components/notificationPanel/PayoutSetupPillGate";
import type { NotificationPanelModel } from "./NotificationPanel";
import { useLanguage } from "@/lib/i18n/language";
import { openIphoneSettings } from "@/lib/iphoneSettings";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
// The Spanish notice shapes arrive with the Spanish words (es.ts chunk), never on the English path.
import { spanishNotice as noticeInSpanish } from "@/lib/i18n/language";
import { sendersOwnWords } from "../../supabase/functions/_shared/messageAlert";
import "@/lib/i18n/enNotifications";

export function NotificationPanelView({
  anchorRef,
  band,
  canTrigger,
  collapseExit,
  containerRef,
  destinationOf,
  enablePush,
  exitTransition,
  faces,
  filter,
  framer,
  groupedNotifications,
  handleClick,
  hasMoreThanPage,
  isActionable,
  isPulling,
  listShowable,
  loadError,
  loadNotifications,
  markAllRead,
  markAsRead,
  navigate,
  notifications,
  open,
  openFolds,
  pullDistance,
  reducedMotion,
  refreshing,
  setFilter,
  setOpen,
  setOpenFolds,
  showPushRow,
  pushBlocked,
  titleId,
  triggerClassName,
  triggerRef,
  unreadCount,
  unreadTotal,
  visibleNotifications,
  withMessages,
  inline,
}: NotificationPanelModel) {
  // Owner 11-08 (Declutter's slim bar): the bell is also the way to Messages; its badge counts both.
  const messagesUnread = useBellMessagesUnread(withMessages);
  // Vinted vs Declutter 12-11 #13: the item photo on each Declutter notice about one item (one read for the list).
  const itemPhotos = useNotificationItemPhotos(notifications);
  // F260q (owner 11-11): the panel's own words in the member's language (enNotifications.ts / esNotifications.ts).
  const { t, lang } = useLanguage();
  // F260q (owner 11-11): the server writes notices in English; Spanish readers see the known shapes re-written (noticeEs.ts).
  const say = (text: string, isMessage = false) => (lang === "es" ? noticeInSpanish(text, isMessage) : plainNoticeWords(text)); // V-282: everyday words; F8: a sender's own words stay theirs
  // V-282: a title can read differently by its message ("Checkout closed" vs "Time ran out to pay"), so it has its own helper.
  const sayTitle = (n: Notification) => (lang === "es" ? noticeInSpanish(n.title) : plainNoticeTitle(n.title, n.message));
  // Polish audit 11-27 #13: the Inbox list's end clears the floating dock where it is painted (hidden on the desktop
  // website), as the tab panel's own padding did before the list became the page's one scroll.
  const isWebDesktop = useIsWebDesktop();
  const inlineBottomPad = isWebDesktop
    ? "calc(var(--safe-area-bottom, 0px) + 1rem)"
    : "calc(var(--safe-area-bottom, 0px) + var(--bottom-nav-h, 96px))";
  const markAllButton =
    unreadCount > 0 ? (
      <Button type="button" variant="ghost" size="sm" onClick={markAllRead} data-testid="mark-all-read"
        className="shrink-0 px-2 tracking-normal focus-visible:ring-[hsl(var(--bark))]" style={{ color: "hsl(var(--bark))" }}>
        {/* F445 (audit 11-10): the action read as plain text; the check icon marks it as a button. */}
        <CheckCheck className="w-4 h-4" aria-hidden />
        {/* UI-03 (audit 12-25): on the Inbox tab of a phone it is the icon (its words stay its name), so it no longer
            cuts the "Unread" chip beside it. */}
        <span className={inline ? "max-[479px]:sr-only" : undefined}>{t("notif.markAllRead")}</span>
      </Button>
    ) : undefined;
  // FTU-0494 (audit 12-03): the switches that stop a kind of notice sit under You > Notifications; the list and the
  // bell now lead there in one tap.
  const settingsButton = (
    <Button type="button" variant="ghost" size="iconCompact" aria-label={t("notif.settings")} title={t("notif.settings")} data-testid="notif-settings"
      onClick={() => { setOpen(false); navigate("/profile?tab=notifications"); }}
      className="shrink-0 focus-visible:ring-[hsl(var(--bark))]" style={{ color: "hsl(var(--bark))" }}>
      <Settings aria-hidden />
    </Button>
  );
  const headerActions = (
    <>
      {markAllButton}
      {settingsButton}
    </>
  );
  const segmented = (
    <AnchoredPanelSegmented<Filter>
      label={t("notif.filter")}
      value={filter ?? "all"}
      onChange={setFilter}
      // M6 (iOS audit 11-16): All first, as on Messages.
      options={[
        { key: "all", label: t("notif.all") },
        { key: "unread", label: t("notif.unread"), count: unreadCount },
      ]}
    />
  );
  // M6: the Inbox's Notifications tab filters with the SAME chips as its Messages tab (FilterChips), in the same order.
  const inboxChips = (
    <FilterChips<Filter>
      chips={[
        { value: "all", label: t("notif.all") },
        { value: "unread", label: unreadCount > 0 ? t("notif.unreadN", { n: formatUnreadBadge(unreadCount) }) : t("notif.unread") },
      ]}
      value={filter ?? "all"}
      onChange={setFilter}
      label={t("notif.filter")}
      shown={visibleNotifications.length}
      testId="notif-filter-chips"
      chipAttr="data-notif-chip"
    />
  );
  // THE INBOX'S NOTIFICATIONS TAB (owner 11-15): the same list, on a page instead of in the bell's panel. The tab
  // above already names it and there is nothing to close, so the row keeps only Unread / All and Mark all read.
  // Polish audit 11-27 #13: on the Inbox page this row, the rows, the page note and the push row are ONE scroll (the
  // list's own, which runs to the bottom of the screen); before, the chips sat pinned over a short inner box and the
  // push row was a fixed footer above the dock's blank room.
  // V-291 (visual audit 12-3): on the Inbox page the way to phone alerts was a small link under the whole list (about
  // 3,300px down on a phone). It is a card at the top now, saying what the alerts are for; it goes once they are on.
  // MNO-29 (messages audit 12-27): the button turns alerts on in the browser it is tapped in, so on a computer it says
  // that, and how the phone gets its own.
  const turnOnWords = isWebDesktop ? t("notif.turnOnPushHere") : t("notif.turnOnPush");
  const inlinePushCard = inline && showPushRow ? (
    // UI-03 (audit 12-25): the button sat over the end of the sentence with Bigger text on, in Spanish and at 320. The
    // sentence keeps at least 18rem; without room for both, the button takes its own full-width line under it.
    <div data-notif-push-card="" className="mt-3 mb-1 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex min-w-0 grow-[999] basis-72 items-center gap-3">
        <BellRing className="w-5 h-5 shrink-0" style={{ color: "hsl(var(--bark))" }} aria-hidden />
        <p className="min-w-0 flex-1 font-sans text-ds-14 leading-snug" style={{ color: "hsl(var(--ink-deep))" }}>{pushBlocked ? t("notif.pushOffHere") : isWebDesktop ? t("notif.pushWhyHere") : t("notif.pushWhy")}</p>
      </div>
      <Button type="button" variant="primary" size="sm" onClick={pushBlocked ? openIphoneSettings : enablePush} className="grow rounded-full">
        {pushBlocked ? t("core.openSettings") : turnOnWords}
      </Button>
    </div>
  ) : null;
  const inlineHeader = inline ? (
    <>
      <div data-notif-inline-head="" className="flex items-center gap-2 pt-2 pb-2.5 border-b border-[hsl(var(--olivewood)/0.12)]">
        <div className="min-w-0 flex-1">{inboxChips}</div>
        {headerActions}
      </div>
      {inlinePushCard}
    </>
  ) : undefined;
  const pushRow = showPushRow ? (
    <ListRow variant="flush"
      onClick={pushBlocked ? openIphoneSettings : enablePush}
      className={`min-h-11 px-0 py-0 text-center ${inline ? "" : "shrink-0 "}w-full h-11 inline-flex items-center justify-center gap-1.5 text-ds-12 font-sans font-semibold border-t border-[hsl(var(--olivewood)/0.12)] ctl-tint`}
      style={{
        color: "hsl(var(--bark))",
        marginBottom: inline ? undefined : "var(--safe-area-bottom, 0px)",
      }}
    >
      <BellRing className="w-4 h-4" /> {pushBlocked ? t("notif.pushOffRow") : turnOnWords}
    </ListRow>
  ) : null;
  const body = (
        <div data-record-id="notifications-panel" className={inline ? "flex-1 min-h-0 flex flex-col overflow-hidden w-full max-w-2xl" : "flex-1 min-h-0 flex flex-col overflow-hidden w-full max-w-lg mx-auto [.web-desktop_&]:w-[28rem]"}>
        {inline ? null : (
        <AnchoredPanelHeader
          titleId={titleId}
          title={t("notif.title")}
          onClose={() => setOpen(false)}
          actions={headerActions}
        >
          {segmented}
        </AnchoredPanelHeader>
        )}
        {withMessages && (
          // Messages, one tap from the bell (owner 11-08: the Declutter bar keeps only the bell and the photo).
          <ListRow
            data-testid="bell-messages-row"
            onClick={() => { setOpen(false); navigate("/messages"); }}
            aria-label={messagesUnread > 0 ? t("notif.messagesUnread", { n: formatUnreadBadge(messagesUnread) }) : t("inbox.title")}
            className="mx-4 my-2 w-auto shrink-0 gap-3 rounded-2xl border border-border bg-card px-4 py-3"
          >
            <MessageSquare className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            {/* FTU-0090 (fix queue 12-03): named Inbox, as the rail, the page title and Home name /messages. */}
            <span className="min-w-0 flex-1 text-ds-15 font-semibold text-foreground">{t("inbox.title")}</span>
            {messagesUnread > 0 && (
              <span aria-hidden className="min-w-[20px] h-5 rounded-full px-1.5 text-ds-11 font-bold leading-5 text-center" style={{ background: "hsl(var(--alert))", color: "#fff" }}>
                {formatUnreadBadge(messagesUnread)}
              </span>
            )}
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </ListRow>
        )}

        <PullToRefreshWrapper
          ref={containerRef}
          pullDistance={pullDistance}
          refreshing={refreshing}
          isPulling={isPulling}
          canTrigger={canTrigger}
          pageScroll={inline}
          className="flex-1 min-h-0 no-scrollbar overscroll-contain"
          top={inlineHeader}
          // The Inbox page's room for the floating dock is the scroll's own end, so the rows pass under the dock (#13).
          style={inline ? { paddingBottom: inlineBottomPad } : undefined}
        >
          {loadError && (!listShowable || notifications.length === 0) ? (
            <NotificationLoadFailed onRetry={() => void loadNotifications()} />
          ) : !listShowable ? (
            <NotificationListLoading />
          ) : visibleNotifications.length === 0 ? (
            <NotificationListEmpty
              inline={inline}
              unreadOnly={filter === "unread" && notifications.length > 0}
              onShowAll={() => setFilter("all")}
              onOpenSettings={() => { setOpen(false); navigate("/profile?tab=notifications"); }}
            />
          ) : (
            <div>
              {(() => {
              const sections = groupedNotifications.map((group) => (
                <DaySection key={group.key} framer={framer} exit={collapseExit} transition={exitTransition}>
                  <div
                    className="sticky top-0 z-10 px-4 py-1.5 flex items-center justify-between font-sans uppercase tracking-[0.18em] text-ds-12"
                    data-notif-day=""
                    style={{
                      // Polish audit 11-27 #13: an opaque band (the rows showed through the see-through one: "5h ago"
                      // under "TODAY"), the page's own white, with a 1px line under it.
                      color: "hsl(var(--muted-foreground))",
                      background: "hsl(var(--background))",
                      borderBottom: "1px solid hsl(var(--border))",
                    }}
                  >
                    {/* Area 08 M8 (design audit 11-18): no count beside the day. It was a fourth number on the tab
                        (badge, Unread chip, day total) and it counted read rows too; the Unread chip is the one count. */}
                    <span>{group.label}</span>
                  </div>
                  {/* AnimatePresence with initial={false} — only NEW
                      notifications animate in (realtime arrivals slide
                      down + fade). The first render of the sheet stays
                      static so the panel doesn't feel slow to open.
                      Before framer has loaded (see useFramerMotion) the
                      same rows render as plain divs, unwrapped. */}
                  {(() => {
                    const renderRow = (n: Notification, more: Notification[] = [], jobsPosted = false, similar = false) => {
                      /* A row only DRESSES as a control when a tap on it does
                         something (see `isActionable`). When it doesn't, every
                         part of the promise comes off together — the button,
                         the pointer cursor, the press feedback and the
                         handler — because leaving any one of them behind
                         still tells the user "press me".
                         UI-19 (audit 12-25): the control is the TITLE, a real
                         button whose tap area (::after) covers the row. The
                         row used to be the button, with "Read more" and the
                         quick actions as buttons inside it, which a screen
                         reader cannot announce (axe nested-interactive). They
                         are its neighbours now, drawn above the tap area. The row keeps its
                         padding and min-height so the list rhythm is
                         unchanged; only the affordance goes. */
                      const actionable = jobsPosted || isActionable(n);
                      // FTU-0486: the day's "{n} new jobs posted" row is not a stored notice; a tap marks the ones it
                      // holds read and opens Browse.
                      const onTap = jobsPosted
                        ? () => { more.forEach((m) => { if (!m.read) void markAsRead(m.id); }); setOpen(false); navigate(JOBS_POSTED_HREF); }
                        : () => handleClick(n);
                      const rowProps = {
                        "data-record-id": n.id, // press-every-control's row identity
                        // `min-h-[44px]`: the row is the primary tap target in
                        // this panel and must clear the HIG floor even when a
                        // notification is a single short line.
                        className: `relative w-full text-left px-4 py-3 min-h-[44px] transition-colors${
                          actionable ? " active:opacity-80 cursor-pointer" : ""
                        }`,
                        style: {
                          borderBottom: "0.5px solid hsl(var(--olivewood) / 0.08)",
                        },
                      };
                      const title = (
                        <>
                          {!n.read && <span className="sr-only">{t("notif.unreadDot")}, </span>}
                          {sayTitle(n)}
                        </>
                      );
                      const body = (
                        <div className="flex gap-3">
                          <NotificationLeading n={n} face={n.actor_id ? faces.get(n.actor_id) : undefined} photo={itemPhotos.get(declutterNoticeItemId(n) ?? "")} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p
                                className="min-w-0 flex-1 font-sans font-bold leading-tight"
                                style={{
                                  color: !n.read ? "hsl(var(--ink-deep))" : "hsl(var(--olivewood) / 0.8)",
                                  letterSpacing: "-0.012em",
                                }}
                              >
                                {actionable ? (
                                  <RowTitleButton data-notif-open="" title={sayTitle(n)} onClick={onTap}>
                                    <span className="line-clamp-2 [overflow-wrap:anywhere] text-ds-15">{title}</span>
                                  </RowTitleButton>
                                ) : (
                                  <span className="line-clamp-2 [overflow-wrap:anywhere] text-ds-15">{title}</span>
                                )}
                              </p>
                              {/* Colour alone cannot carry "unread": the title says it (sr-only "Unread, " above). FTU-0508:
                                  the dot itself is no live region, so loading rows no longer announce "Unread" over and over. */}
                              {!n.read && (
                                <span
                                  data-notif-unread-dot=""
                                  aria-hidden="true"
                                  className="w-2 h-2 rounded-full flex-shrink-0"
                                  style={{ background: "hsl(var(--bark))" }}
                                />
                              )}
                            </div>
                            {/* V-283: the time shares the "Read more" line, so the title has the whole width on a phone. */}
                            <NotificationMessage text={say(n.message, sendersOwnWords(n.type === "message", n.title))} time={timeAgo(n.created_at)} />
                            {/* Inline quick-action pills — only for actionable
                                types so chat/review/payment rows stay clean. */}
                            {(() => {
                              // MATCHES STORED TEXT written by Postgres (helprCancelCopy.ts says which).
                              // F486 (audit 11-10): the pill is picked in quickActions.ts, so Repost reaches only the poster.
                              const action = quickActionFor(n, destinationOf, t("notif.postAgain"), t("notif.seeApplicants"), t("notif.view"));
                              const actions: { label: string; href: string }[] = action ? [{ ...action, label: action.label === CHOOSE_PICKUP_LABEL ? t("notif.choosePickup") : action.label === SET_UP_PAYOUTS_LABEL ? t("notif.setUpPayouts") : action.label }] : []; // V-281
                              if (actions.length === 0) return null;
                              const pills = (
                                <div className="flex gap-1.5 mt-1.5">
                                  {actions.map((a) => (
                                    <button
                                      key={a.label}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void markAsRead(n.id);
                                        setOpen(false);
                                        navigate(a.href);
                                      }}
                                      className="relative z-[1] min-h-11 px-3 text-ds-12 font-sans font-semibold rounded-full border transition-all active:scale-[0.94]"
                                      style={{
                                        borderColor: "hsl(var(--bark) / 0.35)",
                                        color: "hsl(var(--bark))",
                                        background: "hsl(var(--parchment) / 0.6)",
                                      }}
                                    >
                                      {a.label}
                                    </button>
                                  ))}
                                </div>
                              );
                              // The payout pill is an entry point to payout setup: shown only while setup is offered (PayoutSetupPillGate).
                              return action?.label === SET_UP_PAYOUTS_LABEL ? <PayoutSetupPillGate>{pills}</PayoutSetupPillGate> : pills;
                            })()}
                            <JobFoldToggle more={more} jobsPosted={jobsPosted} similar={similar} open={openFolds.has(n.id)} onToggle={() => setOpenFolds((was) => { const next = new Set(was); if (!next.delete(n.id)) next.add(n.id); return next; })} />
                          </div>
                        </div>
                      );
                      return framer ? (
                        <framer.motion.div
                          key={n.id}
                          {...rowProps}
                          layout={!reducedMotion}
                          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -12 }}
                          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
                          exit={collapseExit}
                          transition={exitTransition}
                        >
                          {body}
                        </framer.motion.div>
                      ) : (
                        <div key={n.id} {...rowProps}>
                          {body}
                        </div>
                      );
                    };
                    const rows = foldByJob(group.items, group.key).flatMap(({ n, more, jobsPosted, similar }) => [renderRow(n, more, jobsPosted, similar), ...(openFolds.has(n.id) ? more.map((m) => renderRow(m)) : [])]);
                    return framer ? (
                      <framer.AnimatePresence initial={false}>{rows}</framer.AnimatePresence>
                    ) : (
                      rows
                    );
                  })()}
                </DaySection>
              ));
              return framer ? (
                <framer.AnimatePresence initial={false}>{sections}</framer.AnimatePresence>
              ) : (
                sections
              );
              })()}
              {/* The list is a page; the badge is a fact. When they differ, say so.
                  The alternative — quietly shrinking the badge to match what was
                  fetched — is what produced a bell reading 47 over a database
                  holding 76. "Mark all read" clears every unread row, not only the
                  ones on screen (F434), which is what this line tells the member.
                  Polish audit 11-27 #13: a 13px line at the END of the list (it scrolls with the rows), not a fixed
                  footer that left white space under a short list. */}
              {hasMoreThanPage && (
                <p
                  data-notif-page-note=""
                  className="px-4 py-4 text-ds-13 font-sans text-center"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                >
                  {/* F434 (whole-app audit 2026-11-10): "Showing 100 · 723 unread in total" left a first-timer with no next
                      step; Mark all read now clears every unread notice, so the footer says so. */}
                  {t("notif.showingNewest", { count: notifications.length, unread: unreadTotal ?? 0 })}
                </p>
              )}
            </div>
          )}
        </PullToRefreshWrapper>

        {/* Push opt-in lives in a footer row, outside the scroll area, rather
            than as a big button inside the empty state — it is relevant
            whether or not the list is empty, and it is the one thing here
            that changes what lands in this panel in future. On the Inbox page it ends the one scroll instead (#13). */}
        {!inline && pushRow}
        </div>
  );
  if (inline) return body;
  return (
    /* `modal` is load-bearing, not decoration — and it is KEPT even though the
       scrim is gone. It is what locks the page (so the FEED can't scroll under
       an open panel — the panel's own list is the only thing that moves),
       traps focus inside the panel, and returns focus to the bell on close.
       None of those were the scrim's doing. Dismissal is still tap-outside /
       Escape via Radix's DismissableLayer, plus the explicit X in the header
       for touch. */
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <NotificationTrigger ref={triggerRef} unreadCount={unreadCount + messagesUnread} withMessages={withMessages} className={triggerClassName} {...prefetchOnIntent} />
      </PopoverTrigger>
      {/* On phone/native, positioned against a measured SCREEN BAND, not
          against the bell: a zero-height rect spanning the viewport at the
          bottom edge of the header the bell sits in. On desktop web
          (2026-09-11 fix) the rect IS the bell's own — a normal anchored
          dropdown, not a band — see `measureScreenPanelBand`'s desktop
          branch. Either way the trigger still opens it; this virtual anchor
          is what decides where it lands. See `useScreenPanelBand`. */}
      <PopoverAnchor virtualRef={anchorRef} />
      {/* NO SCRIM — the page behind is neither dimmed nor blurred (owner,
          2026-08-31: "Same for this. No blur"). What is still mounted is a
          layer that PAINTS NOTHING and exists only to receive the tap that
          dismisses the panel: without it, Radix's deferred outside-dismiss
          lets the very same click land on the job card underneath and open it.
          See `PopoverDismissLayer` in `ui/popover.tsx`. Its own portal, placed
          before the Content's, the way `SheetPortal` stacks `SheetOverlay`
          under `SheetContent`. */}
      <PopoverPortal>
        <PopoverDismissLayer />
      </PopoverPortal>
      <PopoverContent
        {...screenPanelContentProps(band, { roundTopCorners: true, contentMaxWidth: 512 /* the column's max-w-lg */ })}
        aria-labelledby={titleId}
        className={screenPanelContentClass(band)}
        // Park focus on the PANEL, not on its first focusable child. Radix's
        // default would land on "Mark all as read", so opening the panel and
        // pressing Enter — or a screen reader's first move — would silently
        // clear every unread notification. Focusing the container instead
        // announces the panel, starts Tab inside it, and arms nothing. Same
        // fix, same reason, as DialogContent's onOpenAutoFocus.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
        }}
      >
        {/* No caret. The panel spans the screen, so there is no edge for a
            notch to point back at the bell from (owner: "it should be anchored
            to screen").

            The wrapper below is the flex column that holds header + list +
            footer. Its children are left at the outer indent level on purpose:
            re-indenting the whole panel would bury the real change in a
            200-line whitespace diff.

            `mx-auto max-w-lg` is a CONTENT measure, not a side margin: on
            phone/native the SURFACE still runs edge to edge (that is the
            whole point of a screen-anchored band), but the rows inside it
            stop at the app's shared popup measure. Without it the Unread/All
            segmented control stretched to 1440px on the desktop website — one
            pill the width of the window, which is not a control anyone reads
            as a control. Below 512px, which is every phone the owner
            reviewed this on, the measure is wider than the screen and
            changes nothing.

            On desktop web (2026-09-11 fix) this measure is now what decides
            the whole panel's width too, not just the rows' — see
            `screenPanelContentProps`'s desktop branch in `anchoredPanel.tsx`:
            `PopoverContent` carries no forced width there, so it shrinks to
            fit this `max-w-lg` wrapper instead of the 1048px content-column
            band it used to stretch to (Q931: fixed 28rem there, edge holds). */}
        {body}
      </PopoverContent>
    </Popover>
  );
}
