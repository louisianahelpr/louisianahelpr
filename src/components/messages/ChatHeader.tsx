import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enMessages";
import { ListRow } from "@/components/ui/ListRow";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens";
import { useId } from "react";
import { ChevronLeft, ChevronRight, Flag, MoreVertical, Ban, BellOff, Bell, Briefcase } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OnlineIndicator } from "@/components/ChatPresence";
import UserAvatar from "@/components/UserAvatar";
import { threadJobChipLabel } from "@/lib/expiredListingInThread";
import { useDealCardShown, useDealSafetyJob, usePersonFacts } from "./chatView/DealCard";
import { SafetyShieldButton } from "@/components/SosShareButton";
import { messageStatusChipFor } from "./messageStatusChip";
import { snoozeRemainingLabel } from "@/lib/threadMutes";
import type { Conversation } from "./types";

interface ChatHeaderProps {
  activeConvo: Conversation;
  isOtherOnline: boolean;
  /** Leave the thread, back to the inbox. */
  onBack: () => void;
  /** Desktop split keeps the inbox permanently visible to the left, so the
   *  back arrow has nowhere to go — hide it there. Defaults to false
   *  (mobile/native always show it). */
  hideBack?: boolean;
  /**
   * True when the inbox list is on screen NEXT TO this header — the desktop
   * two-pane layout. The selected row over there already carries the job's
   * status chip, so repeating it here puts the same word on screen twice, a
   * few hundred pixels apart (owner). Phone and native are a single pane: the
   * list is not visible, so the header chip is the only one and stays.
   */
  inboxVisible?: boolean;
  /**
   * True when this is the top-most element against the status bar — i.e.
   * standalone/native, where it sits in AppShell's header slot.
   *
   * An open thread no longer renders the app nav bar above it, so the inset
   * that bar used to absorb is now this header's job. AppShell's wrapper is a
   * transparent positioning shell and deliberately does NOT add it: applying
   * it in both places would double-count the notch gap. False when embedded
   * in the desktop two-pane layout, which isn't against the status bar.
   */
  ownsSafeArea?: boolean;
  /** Open the snooze picker (only invoked when the thread is unmuted). */
  onOpenMuteSheet: () => void;
  /** Toggle mute (used as the fast unmute when already muted). */
  onToggleMute: (convo: Conversation) => void;
  onReportUser: () => void;
  onBlockUser: () => void;
  /** Open the other person's profile — fired by the identity block. */
  onViewProfile: () => void;
}

/**
 * ChatHeader — the compact header bar of the active conversation: back
 * button, avatar, name + presence/mute marks, job-title + status chip,
 * and the report / options affordances. Extracted verbatim from ChatView
 * (presentational only — every action is threaded down as a callback).
 */
export function ChatHeader({
  activeConvo,
  isOtherOnline,
  onBack,
  hideBack = false,
  inboxVisible = false,
  ownsSafeArea = false,
  onOpenMuteSheet,
  onToggleMute,
  onReportUser,
  onBlockUser,
  onViewProfile,
}: ChatHeaderProps) {
  // The identity button's accessible NAME is fixed ("View <person>'s
  // profile"), which means an aria-label wipes out its text content for a
  // screen reader — including the job line that now lives inside it. Wiring
  // that line up as the button's description keeps it announced.
  const subtitleId = useId();
  // While the deal card is pinned it carries the job (title, stage), so the
  // header names the person instead (lead, 2026-10-21; board 2).
  const dealPinned = useDealCardShown(activeConvo);
  const personFacts = usePersonFacts(dealPinned ? activeConvo.otherUserId : null);
  // Board 156: the round shield, only while the hired Helpr is on site.
  const safetyJob = useDealSafetyJob(activeConvo);
  // Q262: messages.receiver_id is SET NULL when the other party deletes their
  // account, so the thread is keyed on no one (loadConversations).
  const otherDeleted = activeConvo.otherUserId === null;
  // "Louisiana Helpr Team" thread (src/lib/teamThread.ts). On the user's side
  // the other party is the team, not a person: no profile, no presence. On
  // either side there is no options menu: muting is job-keyed, and there is
  // nobody to report or block.
  const team = activeConvo.teamThread;
  const viewingTeam = !!team && !team.viewerIsStaff;
  const noProfile = otherDeleted || viewingTeam;
  // WHO THEY ARE (owner-approved polish 2026-11-20): the other person's side of this job, then the job. Only what the
  // thread knows for certain: you posted it (they are the Helpr talking to you about it) or you did not (they posted it).
  const role = team ? null : activeConvo.viewerIsPoster ? t("msg.role.helpr") : t("msg.role.poster");
  const subtitle = role ? `${role} · ${activeConvo.jobTitle}` : activeConvo.jobTitle;

  return (
    /* Standard messaging-app header, one row deep: back button, then the
       avatar, then the person's name with the job this thread is about
       directly underneath it, then the safety actions pinned right.

       This replaced a centre-stacked variant (avatar alone on its own line,
       name under it, job under that) — four bands of chrome before the first
       message, measured at 129px tall. Everything is in normal flow now:
       nothing is centred against the header, so nothing needs absolute
       positioning to escape a lopsided column, and the whole bar collapses to
       one 60px row — 69px of thread given back.

       The job title carries the context iMessage doesn't need — a
       conversation here is always ABOUT something — so it takes the subtitle
       slot under the name rather than a row of its own. */
    <div
      className="flex items-center gap-1 px-2 py-1.5"
      style={ownsSafeArea ? { paddingTop: "calc(var(--safe-area-top, 0px) + 0.375rem)" } : undefined}
    >
      {!hideBack && (
        <Button
          variant="ghost"
          size="icon"
          /* Deliberately a BARE chevron — the `liquid-glass glass-press` pair
             that used to be here painted a solid white 40px disc with a
             hairline border and a drop shadow, giving a plain "go back"
             control more visual weight than the name it sits next to. Same
             call already made for `BackButton`, `SheetContent`'s close, and
             `DialogContent`'s close: the header paints its own ground, so the
             disc bought nothing but chrome.

             `.ctl-exit` (src/index.css) shapes the hover wash and the focus
             ring. It replaces a local `rounded-md`, which — on top of
             `ghost`'s own `.ctl-tint` — is precisely the SQUARE GREY
             BACKGROUND the owner reported on 2026-09-19, next to
             `BackButton`'s disc doing the same job one screen away. The class
             is unlayered so it beats `buttonVariants`' `rounded-ds-md`, which
             a ghost Button cannot drop. Guarded by
             src/test/backControlSameness.test.ts.

             The h-10/w-10 box stays: it is the tap target, not the paint. The
             global `button { min-height/min-width: 44px }` rule in index.css
             floors the hit box at 44px regardless of what is drawn inside. */
          className="ctl-exit h-10 w-10 shrink-0"
          onClick={onBack}
          aria-label={t("chat.back")}
        >
          <ChevronLeft className="w-5 h-5" />
        </Button>
      )}

      {/* Identity block — avatar + name + job title, all one tappable control
          opening the other person's profile (the destination the avatar
          already implies). Everything inside is phrasing content: a <button>
          may not legally contain <div>/<p>, and it may not contain the page
          heading either — the thread's <h1> is carried separately, sr-only,
          by ChatView.

          `min-w-0` down the inner chain (column, then each text span) is what
          lets the two `truncate` lines actually clip rather than shove the
          flag and overflow buttons off the right edge at 320px — a flex child
          floors at its content width until you say otherwise. On the button
          itself the global `button { min-width: 44px }` tap-target rule in
          index.css outranks `min-w-0` (0,3,1 beats 0,1,0), so the block
          shrinks to 44px and no further, which is the behaviour we want
          anyway. Measured at 320/375/1440: one line each, zero overflow. */}
      <ListRow variant="flush"
        // Q262: the other party deleted their account, so there is no profile
        // to open. The block stays in place (same layout) but is inert.
        onClick={noProfile ? undefined : onViewProfile}
        disabled={noProfile}
        // Named by content, not aria-label (WCAG 2.5.3, axe 4.14 label-content-name-mismatch, lead 11-04): the drawn
        // avatar and lines are aria-hidden, the sr-only line is the same name the aria-label gave, and the subtitle
        // still reads as the description (aria-describedby reaches hidden text).
        aria-describedby={subtitleId}
        className="w-auto min-h-11 px-0 min-w-0 flex-1 flex items-center gap-2 py-1 pr-1 rounded-ds-sm text-left btn-press disabled:opacity-100"
      >
        {/* The shared primitive, not a hand-rolled <img>. The old <img> had
            no onError path, so a truthy-but-dead `avatar_url` (prod row
            76b07824…: storage answers 400) painted the browser's broken-image
            glyph in every thread header. UserAvatar keeps the hashed gradient
            monogram underneath and only fades the photo in once it loads. */}
        <UserAvatar
          userId={viewingTeam ? null : activeConvo.otherUserId}
          src={activeConvo.otherUserAvatarUrl}
          name={activeConvo.otherUserName}
          pixelSize={40}
          aria-hidden="true"
          className="w-10 h-10 shrink-0"
          fallbackClassName="text-ds-15"
        />

        <span className="sr-only">{noProfile ? activeConvo.otherUserName : `View ${activeConvo.otherUserName}'s profile`}</span>
        <span aria-hidden="true" className="min-w-0 flex-1 flex flex-col">
          {/* Name line — name, presence/mute marks, then the chevron that
              signals this whole block is a link to the profile. */}
          <span className="flex items-center gap-0.5 w-full min-w-0">
            <span
              className="font-display font-bold leading-tight truncate min-w-0 text-ds-16 lg:text-ds-18"
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
              title={activeConvo.otherUserName}
            >
              {activeConvo.otherUserName}
            </span>
            {/* Q262: a deleted account has no presence to show. */}
            {!noProfile && <OnlineIndicator isOnline={isOtherOnline} />}
            {activeConvo.isMuted && (() => {
              const remaining = snoozeRemainingLabel(activeConvo.muteUntil ?? null);
              return (
                <BellOff
                  className="w-3 h-3 shrink-0"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  aria-label={remaining ?? t("msg.muted")}
                />
              );
            })()}
            {!noProfile && (
              <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: "hsl(var(--olivewood) / 0.65)" }} />
            )}
            {activeConvo.jobStatus && !inboxVisible && !dealPinned && (() => {
              const status = activeConvo.jobStatus;
              // Colour: MESSAGE_STATUS_CHIP, one neutral ink for every status here
              // (board 38 review), shared with the inbox row; not jobStatusColor.
              // `assigned` isn't in the job_status enum — it's a legacy alias for
              // the offered-not-yet-confirmed window; it takes the same neutral
              // chip as every other status.
              const palette = messageStatusChipFor(status); // V-259: coloured by meaning; never rust (money only)
              // No "Awarded" special-case. statusLabels.ts is the single source of
              // truth and its own docs say: do NOT introduce synonyms ("Awarded",
              // "Done", "Selected") for an existing enum value. This file and
              // ChatHeader both overrode it anyway, so `accepted` read as "Awarded"
              // in the messages chip and header while every other surface said
              // "Accepted" — the exact three-labels-one-state bug that module was
              // written to close. Owner dislikes "Awarded"; the canonical label is
              // what they get.
              // An expired listing is never "Cancelled": the poster reads Expired, anyone else Closed (owner 10-31).
              const label = threadJobChipLabel(status, activeConvo);
              return (
                <span
                  // Sentence case, same recipe as the messages row chip (Q2001: no ALL-CAPS status pills).
                  className="text-ds-11 font-sans font-semibold px-1.5 py-0.5 rounded-full shrink-0 ml-auto"
                  style={{ color: palette.text, backgroundColor: palette.bg }}
                >
                  {label}
                </span>
              );
            })()}
          </span>

          {/* Subtitle — the job this thread is about, sharing the avatar's
              right-hand column so it reads as one identity block. */}
          <span id={subtitleId} className="flex items-center gap-1.5 w-full min-w-0">
            <span
              className="text-ds-11 truncate min-w-0 leading-tight font-sans"
              style={{ color: "hsl(var(--olivewood) / 0.8)" }}
              title={(dealPinned && personFacts ? personFacts : subtitle) ?? undefined}
            >
              {dealPinned && personFacts ? personFacts : subtitle}
            </span>
          </span>
        </span>
      </ListRow>

      <div className="flex items-center gap-0.5 shrink-0">
      {/* The job this thread is about, one press away (owner-approved polish 2026-11-20). A Team thread has none. */}
      {!team && (
        <Button asChild variant="ghost" size="sm" className="shrink-0 gap-1 px-2 text-ds-13 text-[hsl(var(--bark))] max-lg:w-11 max-lg:px-0">
          <Link to={`/jobs/${encodeURIComponent(activeConvo.jobId)}`} aria-label={t("msg.openJobAria", { title: activeConvo.jobTitle })} data-testid="chat-header-job-link">
            <Briefcase className="w-4 h-4" aria-hidden />
            <span className="max-lg:hidden">{t("msg.openJob")}</span>
          </Link>
        </Button>
      )}
      {safetyJob && <SafetyShieldButton job={safetyJob} crewSlot={safetyJob.crewSlot} />}
      {/* The standalone Flag "report user" shortcut was removed — it
          duplicated "Report user" in the ⋮ menu below, one and the same
          handler behind two icons in the same header. One entry point now. */}
      {/* Q262: mute, report and block all name a person who no longer has an
          account, so a deleted-account thread has no options menu. */}
      {!otherDeleted && !team && (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="iconCompact"
            className="text-muted-foreground shrink-0 self-center"
            aria-label={t("chat.options")}
          >
            <MoreVertical className="w-5 h-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* Mute / unmute — top item so the most-frequent action
              is one tap. When unmuted, opens the snooze picker
              ("1h / 8h / until tomorrow 8 AM / forever"). When
              already muted, this collapses to a fast unmute. */}
          {activeConvo.isMuted ? (
            <DropdownMenuItem onClick={() => onToggleMute(activeConvo)}>
              <Bell className="w-4 h-4 mr-2" /> {wordInLang("msg.mt.unmuteItem", "Unmute notifications")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={onOpenMuteSheet}>
              <BellOff className="w-4 h-4 mr-2" /> {wordInLang("msg.mt.muteItem", "Mute notifications…")}
            </DropdownMenuItem>
          )}
          <div role="separator" className="my-1 h-px bg-border" />
          {/* F429 (audit 11-10): Report says in one line what it does, and Block user is the red item, the way
              Nextdoor colours the harsh option so a thumb does not take it for Report. */}
          {/* Area 08 L1 (design audit 11-18): "Report Eli R." names who is reported, like the Report sheet's title.
              data-menu-name keeps the admin preview's "Report user" step finding it. */}
          <DropdownMenuItem onClick={onReportUser} className="items-start" data-menu-name="Report user">
            <Flag className="w-4 h-4 mr-2 mt-0.5 shrink-0" />
            <span className="flex flex-col">
              <span data-menu-label="">{activeConvo.otherUserName?.trim() ? t("msg.reportName", { name: activeConvo.otherUserName.trim() }) : t("msg.reportUser")}</span>
              <span className="text-ds-12 text-muted-foreground">{t("msg.reportUserBody")}</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onBlockUser} data-chat-block-user="" className="text-[hsl(var(--destructive-ink))] focus:text-[hsl(var(--destructive-ink))]">
            <Ban className="w-4 h-4 mr-2" /> {wordInLang("msg.blockUser", "Block user")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      )}
      </div>
    </div>
  );
}
