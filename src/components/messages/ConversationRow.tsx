import { t } from "@/lib/i18n/language";
import { storedSystemPreview } from "./storedSystemLabel";
import "@/lib/i18n/enMessages";
import { memo } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { BellOff, Briefcase, Check } from "lucide-react";
import { PinnedChip } from "./PinnedChip";
import { isAudioMime, isImageMime } from "@/lib/messageAttachments";
import { LastMessageImageThumb } from "./LastMessageImageThumb";
import { threadJobChipLabel } from "@/lib/expiredListingInThread";
import { messageStatusChipFor } from "./messageStatusChip";
import UserAvatar from "@/components/UserAvatar";
import { OptimizedImage } from "@/components/ui/optimized-image";
import type { Conversation } from "./types";
import { rowAge } from "./rowAge";
import { threadRoleCaption } from "./messageSections";
import { wordInLang } from "@/lib/i18n/inLang";

/** MNO-24: "Send my location" is stored as bare map numbers (useShareLocation.tsx); a preview says what it is. */
const isLocationMessage = (body: string): boolean => body.startsWith("📍 Location: ");

/** What an attachment with no words is called in a preview. */
const attachmentWord = (mime: string | null | undefined): string =>
  isImageMime(mime) ? t("msg.photo") : isAudioMime(mime) ? t("msg.att.voice") : mime ? "PDF" : "—";

interface ConversationRowProps {
  convo: Conversation;
  /** Logged-in user id — used to detect when the last message was sent by
      the current user, which triggers the iMessage-style "You: " prefix. */
  currentUserId: string | null;
  /** Opens this conversation into the chat view. */
  openConvo: (convo: Conversation) => void;
  /** Highlighted as the open thread in the desktop list+thread split, so
   *  the inbox tracks which conversation fills the right pane. Defaults to
   *  false — on mobile (screen-swap) no row is ever the persistent active
   *  one. */
  isActive?: boolean;
  /** Multi-select mode — the row shows a leading checkbox, a tap toggles
   *  its selection instead of opening the thread, and the swipe gestures
   *  are suppressed by the list. Defaults to false. */
  selectMode?: boolean;
  /** Whether this row is currently selected (select mode only). */
  selected?: boolean;
  /** Toggle this row's selection (select mode only). */
  onToggleSelect?: () => void;
  /** Pinned chip beside the timestamp (Q1090; see PinnedChip). */
  pinned?: boolean;
  /** A control at the row's end (Recently Deleted's Restore), laid out IN
   *  the row as a flex sibling so the text column shrinks around it. Q1465:
   *  as an absolute overlay it covered the end of the job line at 375. */
  trailing?: ReactNode;
  /** FTU-0466 (audit 12-03): the poster has more than one thread on this job, so the rows share a photo and a title;
   *  the other person's face rides the photo's corner and their name reads stronger. */
  sharedJob?: boolean;
}

/* ── THE UNREAD SIGNAL ──────────────────────────────────────────────────────
   The Unread TAB was removed on 2026-09-19, which made whatever this row
   paints the ONLY way to tell a read thread from an unread one. Measured on
   prod the same day, the row it left behind carried almost no signal:

     - the 8px dot resolved to rgb(156,65,22) — the EXACT ink of the
       `IN PROGRESS` chip sitting 91px to its left on the same line, because
       the dot took --burnt-sienna and the chip takes --sienna-ink, which are
       byte-identical in light mode. It read as a bullet separating the chip
       from the date, not as a state;
     - it sat at x=187 of a 231px row — 81% across, the TRAILING edge — while
       the only other unread cue (the bolder preview) starts at the LEADING
       edge. At 1440 those two halves of one signal are ~1400px apart;
     - the NAME, the first thing anyone scans, was font-weight 600 on read and
       unread rows alike.

   So: the mark moves to where the scan starts and where the bold text is (the
   avatar's leading corner), the name joins the preview in carrying weight, and
   the mark stops borrowing a status chip's ink.

   COLOUR. The olive ACTION token (--bark: #5E6544 light, #A9AD86 dark), the
   spec v2 §1.1 / board 13 unread dot (lead, 2026-10-20). It was --info-tint
   blue, the one hue in the app the rule book does not have. The row's status
   chip is neutral ink since board 38 (MESSAGE_STATUS_CHIP), so olive no longer
   collides with a chip beside it: src/test/unreadRowIsLegible.test.tsx
   resolves both out of index.css and keeps them more than SAME_INK apart.

   SIZE. 10px, not the 8px that shipped: iOS uses ~10 and the audit was
   explicit that 8 was not the defect. Ringed in the surface tone so it reads
   as a badge ON the avatar rather than a hole punched in it.
   ─────────────────────────────────────────────────────────────────────────── */
export const UNREAD_MARK = {
  background: "hsl(var(--bark))",
  boxShadow: "0 0 0 2px hsl(var(--ivory-sand))",
} as const;

/**
 * This row's geometry, in ONE place, exported for its loading placeholder.
 *
 * Owner, 2026-09-19: loading states "jump and are not consistent with their
 * info". This row was one of them. `MessageThreadSkeleton` had been hand-drawn
 * beside this file as `p-3 rounded-ds-md liquid-glass` inside a `space-y-2`
 * list — a raised glass CARD per row, 12px of padding and an 8px gap — while
 * the real row is a flat `px-3 py-2.5` strip with no card, no rounding and no
 * gap, separated only by the inset hairline below. Measured on the built app at
 * 375 against prod: four bones at a 76px pitch gave way to rows at a 64px
 * pitch, so every row below the first slid up, and where four bones stood, ten
 * rows arrived. The skeleton's own doc comment claimed it sat "on the same
 * liquid-glass surface as the real row" — it never did; trust the declaration,
 * never the comment beside it.
 *
 * Exported rather than copied so the two CANNOT drift again: change the padding
 * here and the placeholder changes with it in the same commit.
 */
export const CONVERSATION_ROW_FRAME =
  "relative w-full text-left px-3 py-2.5 flex items-center gap-2.5";
/** 44px — the avatar box, and the floor under the row's height. */
export const CONVERSATION_ROW_AVATAR = "w-11 h-11";
/** Where the inset hairline starts: row padding + avatar + gap. */
export const CONVERSATION_ROW_HAIRLINE_INSET = "calc(0.75rem + 2.75rem + 0.625rem)";

/** Name weight: unread rows are heavier than read ones. Two values, and the
 *  guard asserts they DIFFER — a single weight is the bug this replaces. */
const NAME_WEIGHT_UNREAD = 700;
const NAME_WEIGHT_READ = 600;

/**
 * ConversationRow — a single row in the virtualized inbox list: avatar,
 * iMessage-style preview ("You: " prefix when you sent it, photo
 * thumbnail when the last message was an image attachment), and a job-title
 * subtitle. The name line carries the job-status chip beside the name (same
 * placement as ChatHeader) and the relative timestamp in the top-right
 * corner. The unread mark is NOT up there — it rides the avatar's leading
 * corner, beside the bold name it agrees with (see UNREAD_MARK).
 *
 * The row carries no per-row ⋮ overflow menu. Everything it used to hold
 * is reachable elsewhere: mute / report / block from the thread header,
 * pin from the right swipe, delete (local archive) from the left swipe
 * and from the list's Select mode.
 */
const ConversationRowBase = ({
  convo: c,
  currentUserId,
  openConvo,
  isActive = false,
  selectMode = false,
  selected = false,
  onToggleSelect,
  pinned = false,
  trailing,
  sharedJob = false,
}: ConversationRowProps) => {
  const when = rowAge(c.lastAt);
  // Status chip — inline next to the job title. Labels come from the
  // canonical `jobStatusLabel` (#46); the colour is MESSAGE_STATUS_CHIP (neutral; it was the
  // `jobStatusColor` map, whose in_progress sienna broke rust = money only). The chat
  // header and this row share it.
  //
  // `assigned` isn't in the job_status enum — it's a legacy
  // conversation-row alias for the offered-not-yet-confirmed window. It
  // takes the same neutral MESSAGE_STATUS_CHIP as every status here; its
  // label no longer says "Awarded".
  const statusChip = c.jobStatus && (() => {
    const s = c.jobStatus;
    const allowed: Record<string, true> = {
      open: true, accepted: true, in_progress: true, completed: true,
      cancelled: true, revision_requested: true, disputed: true, assigned: true,
      // `pending_approval` was missing here — a real job_status enum value
      // (see statusLabels.ts / statusColors.ts) — so any conversation on a
      // job awaiting business-poster approval silently rendered no chip at
      // all, even though it counts as an "Active" thread (LIVE_JOB_STATUSES
      // in ConversationList.tsx includes it).
      pending_approval: true,
    };
    if (!allowed[s]) return null;
    const palette = messageStatusChipFor(s); // V-259: coloured by meaning; never rust (money only)
    // No "Awarded" special-case. statusLabels.ts is the single source of
    // truth and its own docs say: do NOT introduce synonyms ("Awarded",
    // "Done", "Selected") for an existing enum value. This file and
    // ChatHeader both overrode it anyway, so `accepted` read as "Awarded"
    // in the messages chip and header while every other surface said
    // "Accepted" — the exact three-labels-one-state bug that module was
    // written to close. Owner dislikes "Awarded"; the canonical label is
    // what they get.
    // An expired listing is never "Cancelled": the poster reads Expired, anyone else Closed (owner 10-31).
    // Design audit r2 #34: the chip word in the reader's language (keyed by the English word, which stays canonical).
    const english = threadJobChipLabel(s, c);
    const label = wordInLang(`msg.st.${english}`, english);
    return { label, color: palette.text, bg: palette.bg };
  })();

  // Rich-preview derivations.
  // - `sentByMe`: did the current user send the last message? Drives the
  //   muted-italic "You: " prefix (iMessage convention) so the participant
  //   sees at a glance whether they sent or received last.
  // - `lastIsImage`: was the last message an image attachment? Renders a
  //   32×32 thumbnail to the left of the preview and swaps the text body
  //   for "Photo" (no emoji — house brand voice).
  // - `hasUnreadFromOther`: there's an inbound message we haven't read
  //   yet. Drives the LEADING unread badge on the avatar, the name's
  //   heavier weight, and the preview's weight + ink (see UNREAD_MARK).
  const sentByMe = !!currentUserId && c.lastMessageSenderId === currentUserId;
  const lastIsImage =
    !!c.lastMessageAttachmentPath && isImageMime(c.lastMessageAttachmentMime);
  const hasUnreadFromOther = c.unread > 0;
  // MNO-05: a message that never went out is the first thing to know about this chat.
  const notSent = c.notSent ? c.notSent.text.trim() || attachmentWord(c.notSent.mime) : null;
  const previewBody = lastIsImage
    ? t("msg.photo")
    : c.lastMessageIsSystem
      ? storedSystemPreview(c.lastMessage) || "—"
      : isLocationMessage(c.lastMessage)
        ? t("msg.sharedLocation")
        : (c.lastMessage || attachmentWord(c.lastMessageAttachmentMime));

  // F421/F437/F439 (owner 11-11): TITLE FIRST. The job is the headline with its photo, the other person's
  // name is line 2, and the "Active today" presence label is gone (it read the same on every row).
  // A Team thread has no job: its headline is the team name and line 2 keeps the team badge (F131).
  const headline = c.teamThread ? c.otherUserName : c.jobTitle;
  const roleCaption = c.teamThread ? null : threadRoleCaption(c);
  return (
    <div
      className={`${CONVERSATION_ROW_FRAME} transition-colors`}
      onClick={selectMode ? onToggleSelect : undefined}
      role={selectMode ? "button" : undefined}
      aria-pressed={selectMode ? selected : undefined}
      // The row wrapper can't be a real <button> — it CONTAINS buttons (the
      // select checkbox and the open-thread hit area), and nesting
      // interactive controls is invalid. So `role="button"` has to
      // carry its own keyboard contract: focusable, and Enter/Space activate.
      // Browsers only synthesize that for native <button>/<a>.
      tabIndex={selectMode ? 0 : undefined}
      onKeyDown={
        selectMode
          ? (e: KeyboardEvent<HTMLDivElement>) => {
              // Only act when the wrapper ITSELF has focus. The inner native
              // buttons already activate on Enter/Space, and their keydown
              // bubbles up here — without this guard a key press on the
              // checkbox would toggle twice (net no-op).
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
                // Space would otherwise scroll the list.
                e.preventDefault();
                onToggleSelect?.();
              }
            }
          : undefined
      }
      style={{
        // Flat iOS-Messages row — no per-row card. The only fill is the
        // calm active tint on the desktop split (this thread is open in the
        // right pane); transparent/inert on mobile (isActive is false).
        // Row separation comes from the inset hairline divider below, not a
        // card edge — so consecutive rows read as one continuous list.
        backgroundColor: isActive ? "hsl(var(--bark) / 0.06)" : "transparent",
        cursor: selectMode ? "pointer" : undefined,
      }}
    >
      {/* Inset bottom hairline — begins at the text column (after the
          avatar), the iOS list convention. Absolute so it never adds row
          height. Hidden on the active (selected) row so its tint reads as
          one clean block. */}
      {!isActive && (
        <span
          aria-hidden="true"
          className="absolute bottom-0 right-0 h-px"
          style={{
            // 0.75rem row padding + 2.75rem avatar (w-11) + 0.625rem gap.
            left: CONVERSATION_ROW_HAIRLINE_INSET,
            background: "hsl(var(--olivewood) / 0.10)",
          }}
        />
      )}
      {/* Leading selection checkbox — multi-select mode only. Circular,
          44px tap target; filled with bark when checked. */}
      {selectMode && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? t("msg.deselect") : t("msg.select")}
          onClick={(e) => { e.stopPropagation(); onToggleSelect?.(); }}
          className="shrink-0 min-h-[44px] min-w-[44px] inline-flex items-center justify-center self-center"
        >
          <span
            className="w-[18px] h-[18px] rounded-full flex items-center justify-center transition-colors"
            style={
              selected
                ? { background: "hsl(var(--bark))", border: "1px solid hsl(var(--bark))" }
                : { background: "transparent", border: "1.5px solid hsl(var(--olivewood) / 0.45)" }
            }
          >
            {selected && (
              <Check className="w-3 h-3" style={{ color: "hsl(var(--parchment))" }} />
            )}
          </span>
        </button>
      )}
      {/* Avatar — uses real photo when available, otherwise a per-person
          deterministic warm gradient (hashed off the other user's id) so
          threads read as visually distinct at a glance rather than a stack
          of identical bark circles. */}
      {/* The shared primitive, not a hand-rolled <img>. The old <img> had no
          onError path, so a truthy-but-dead `avatar_url` (prod row 76b07824…:
          storage answers 400) painted the browser's broken-image glyph on
          every row of the inbox. UserAvatar keeps the hashed gradient
          monogram underneath and only fades the photo in once it loads. */}
      {/* `relative` so the unread badge can be pinned to the avatar's leading
          corner without costing the row any layout — a reserved gutter would
          have shifted every READ row sideways, and in select mode the leading
          space already belongs to the checkbox. */}
      <div className="relative shrink-0 self-center">
        {/* F421 (owner 11-11): the job's photo leads the row, so a member finds "my Pressure wash" by its
            picture; a job with no photo (or a Team thread) keeps the person's avatar. */}
        {c.jobPhotoUrl && !c.teamThread ? (
          <OptimizedImage
            data-testid="row-job-photo"
            src={c.jobPhotoUrl}
            width={44}
            height={44}
            alt=""
            fadeIn
            className={`${CONVERSATION_ROW_AVATAR} rounded-ds-md object-cover bg-muted`}
          />
        ) : (
          <UserAvatar
            userId={c.otherUserId}
            src={c.otherUserAvatarUrl}
            name={c.otherUserName}
            pixelSize={44}
            className={CONVERSATION_ROW_AVATAR}
            fallbackClassName="text-ds-13"
          />
        )}
        {sharedJob && c.jobPhotoUrl && !c.teamThread && (
          <span data-row-person-badge="" className="absolute -bottom-1 -right-1 rounded-full ring-2 ring-[hsl(var(--card))]" aria-hidden>
            <UserAvatar userId={c.otherUserId} src={c.otherUserAvatarUrl} name={c.otherUserName} pixelSize={20} className="w-5 h-5" fallbackClassName="text-ds-10" />
          </span>
        )}
        {hasUnreadFromOther && (
          // The words are in the row's own button below (SPQ-18): beside it they were a separate mark, not the row's name.
          <span
            aria-hidden
            data-testid="unread-mark"
            className="absolute -top-0.5 -left-0.5 w-2.5 h-2.5 rounded-full"
            style={UNREAD_MARK}
          />
        )}
      </div>
      <button
        onClick={(e) => {
          // In select mode a tap toggles selection instead of opening the
          // thread; stop it bubbling so the row's onClick doesn't re-toggle.
          if (selectMode) { e.stopPropagation(); onToggleSelect?.(); return; }
          openConvo(c);
        }}
        className="flex-1 min-w-0 text-left self-center"
      >
        {hasUnreadFromOther && <span className="sr-only">{c.unread === 1 ? wordInLang("msg.row.unreadOne", "1 unread message") : wordInLang("msg.row.unreadN", "{n} unread messages", { n: c.unread })}. </span>}
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 min-w-0">
            {/* Name line — name, then the job-status pill, then the
                relative time pinned to the corner.

                The pill sits beside the NAME, not on the job-title line below,
                so this row and the thread header it opens agree: ChatHeader
                paints the identical chip beside the name (same size, weight,
                tracking, and canonical `jobStatusColor` palette). `ml-auto`
                lives on the time cluster here rather than on the pill, because
                the top-right corner is the timestamp's. */}
            {/* `flex-wrap` + a real basis on the NAME, because the name is the
                row's identity and it was losing the line to its own
                annotations. Measured at 320: the line is 176px, and the status
                chip alone took 68.7px of it ("Accepted" at ds-9) against 45.4px
                left for the name — so the name read "A ne…". At the Senior rung
                the chip and the timestamp grow ~27% and the name's box fell to
                20px: "A..", two characters of a ten-character name.

                A basis says "the name gets this much before anything else
                is considered". Wrapping is decided on hypothetical main sizes
                (i.e. the basis), before shrinking, so when 88 + chip + time no
                longer fit, the chip and time drop to a second line together and
                the name grows into the full width — `ml-auto` still pins the
                timestamp right, so the second line reads chip-left/time-right.
                `min-w-0` is kept so `truncate` still works if the row is ever
                narrower than the basis itself.

                AUD31-40 (audit 10-31): 88px still cut the deleted-person label to
                "Former memb…" at 375 (and "Former mem…" in the 1440 inbox pane)
                beside a "Completed" chip. The basis is now 7.5rem (120px, about
                14 characters at ds-15), so a two-word name keeps its last
                letters and the chip drops under it when both don't fit. */}
            {/* LINE 1 = name (+ status chip) on the left, pin + time pinned to
                the TOP-RIGHT corner (owner, 2026-10-19: an IN PROGRESS chip used
                to push the pin and "30m" down to a second line, unlike every
                other row). Only the LEFT group wraps: when name + chip do not
                fit, the chip drops under the name and the time stays on line 1.
                Guard: src/test/messagesRowTimeStaysTopRight.test.tsx. */}
            <div className="flex items-start gap-x-1.5" data-testid="row-line-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 flex-1">
              {/* The name carries weight too. It is the first thing the eye
                  lands on, and it used to be 600 whether or not the thread had
                  anything in it — so the one cue that DID move (the preview)
                  was three lines down. `font-semibold` is gone from the
                  className because an inline fontWeight and a Tailwind weight
                  class on the same element is one declaration fighting
                  another; the value is set in exactly one place. */}
              <p
                data-testid="row-title"
                title={headline}
                className="font-sans truncate min-w-0 basis-[7.5rem] grow text-ds-15"
                style={{
                  color: "hsl(var(--ink-deep))",
                  letterSpacing: "-0.012em",
                  fontWeight: hasUnreadFromOther ? NAME_WEIGHT_UNREAD : NAME_WEIGHT_READ,
                }}
              >
                {headline}
              </p>
              {statusChip && (
                // Plain inert label for every status, cancelled included.
                // The chip lives inside the row's open-thread <button>, so a
                // tap anywhere on the row — chip included — opens the thread.
                // (A cancelled thread is still fully readable/replyable, and
                // the thread itself renders a "Job cancelled" system event,
                // so the chip doesn't need to intercept taps to explain it.)
                <span
                  data-testid="row-status-chip"
                  // Sentence case, readable size (audit #53): no tiny uppercase.
                  className="text-ds-11 font-sans font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                  style={{ color: statusChip.color, backgroundColor: statusChip.bg }}
                >
                  {statusChip.label}
                </span>
              )}
            </div>
              {/* Right cluster: the relative timestamp in the row's TOP-RIGHT
                  corner, on the name line (as iOS Messages), still inside the
                  open-thread button. The unread dot used to sit here and was
                  read as punctuation (UNREAD_MARK); it lives on the avatar now,
                  and only the Pinned chip (Q1090) shares this corner. */}
              <span data-testid="row-time-cluster" className="ml-auto shrink-0 flex items-center gap-1.5 min-h-[1.36rem]">
                {pinned && !selectMode && <PinnedChip />}
                {/* F432 (audit 11-10): a first-timer could not tell which rows were unread from the weight
                    alone; the count rides the right edge as a bark pill ("2"), the way Vinted and
                    WhatsApp do. The dot on the avatar stays (UNREAD_MARK) and announces the count. */}
                {hasUnreadFromOther && (
                  <span
                    aria-hidden="true"
                    data-testid="row-unread-count"
                    className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-ds-11 font-sans font-semibold tabular-nums"
                    style={{ background: "hsl(var(--bark))", color: "hsl(var(--parchment))" }}
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </span>
                )}
                <span
                  className="text-ds-11 whitespace-nowrap"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                >
                  {when}
                </span>
              </span>
            </div>
            {/* Job title + its quiet annotations.

                `flex-wrap` and a generous basis on the title stay, for the
                same reason they were added: every sibling here is `shrink-0`
                and `truncate` sets the title's automatic minimum size to zero,
                so annotations used to win space from the thing they annotate
                ("Crawfish boil setup and teardown" collapsing to "Crawfi…").
                The status chip, which was the widest of them at ~76px, has
                moved up to the name line — so in practice this row now wraps
                far less often than it did. */}
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
              {/* `senior-clamp-2` (index.css): a job title is a sentence, and
                  its column is the same 176px at 320 in both modes — there is
                  no space to hand back, so the only way to show more of it at
                  the larger rung is a second line. Safe to clamp because the
                  utility also sets `overflow-wrap: anywhere`; see the note in
                  index.css for why that declaration is the difference between
                  an ellipsis and a word sliced in half. */}
              {/* Board 13: the section's icon + which side you are on, then the job
                  ("You're working · Mow the yard"). Support threads have no section. */}
              {/* F131 (owner UI audit 11-09): a support thread's caption said the same "Louisiana Helpr Team
                  conversation" on every row; it is a small team badge instead (owner: "a small 'Helpr team' badge";
                  the site name stays whole, siteNameInTeamSignoffs). */}
              {c.teamThread ? (
                <p data-thread-caption className="flex-1 min-w-0 basis-[9rem] text-ds-12 font-sans">
                  <span
                    data-team-badge=""
                    className="inline-flex items-center rounded-full px-2 py-0.5 text-ds-11 font-semibold"
                    style={{ background: "hsl(var(--bark) / 0.12)", color: "hsl(var(--bark))" }}
                  >
                    Louisiana Helpr Team
                  </span>
                </p>
              ) : (
              <p
                title={roleCaption ? `${c.otherUserName} · ${roleCaption}` : c.otherUserName}
                data-thread-caption
                className="flex-1 min-w-0 basis-[9rem] text-ds-12 truncate senior-clamp-2 font-sans"
                style={{ color: "hsl(var(--muted-foreground))" }}
              >
                <Briefcase aria-label={t("nav.jobs")} className="inline w-3.5 h-3.5 mr-1 -mt-0.5 align-middle" />
                {/* Line 2 = who (F421, owner 11-11): the name first, so a long role caption is what truncates. */}
                <span data-testid="row-name" className={sharedJob ? "font-semibold" : "font-medium"} style={{ color: "hsl(var(--ink-deep))" }}>
                  {c.otherUserName}
                </span>
                {roleCaption ? ` · ${roleCaption}` : null}
              </p>
              )}
              {/* Muted bell-slash — quiet visual mark that this thread
                  has notifications off for the current user. iMessage
                  convention: small icon next to the title/subtitle row,
                  not a full pill, so a muted row reads as "still here,
                  just quiet". */}
              {c.isMuted && (
                <BellOff
                  className="w-3 h-3 shrink-0"
                  style={{ color: "hsl(var(--olivewood) / 0.8)" }}
                  aria-label={t("msg.muted")}
                />
              )}
            </div>
            {/* iMessage-style rich preview row. The image thumbnail (when
                present) sits to the LEFT of the text. The "You: " prefix
                is muted/italic so it doesn't compete with the actual
                content. Bold-ish weight when there's an unread inbound
                message, regular otherwise. */}
            {/* `items-start`, not `items-center`: the preview becomes two lines
                at the Senior rung (see `senior-clamp-2` below), and a centred
                44px thumbnail against a two-line block floats away from the
                first line it belongs to. Top-aligned it reads the same at
                either height. */}
            <div className="flex items-start gap-1.5 mt-0.5 min-w-0">
              {lastIsImage && !notSent && c.lastMessageAttachmentPath && (
                <LastMessageImageThumb
                  path={c.lastMessageAttachmentPath}
                  preResolvedUrl={c.lastMessageAttachmentSignedUrl}
                />
              )}
              {/* Same reasoning as the job title above — a message preview is
                  prose in a fixed-width column, so the Senior rung buys it a
                  second line rather than showing less of the sentence. iOS
                  Messages shows two lines here as well. */}
              <p
                data-testid="row-preview"
                title={notSent ?? (sentByMe ? t("msg.youSaid", { body: previewBody }) : previewBody)}
                className="text-ds-12 truncate senior-clamp-2 min-w-0 flex-1"
                style={{
                  color: hasUnreadFromOther ? "hsl(var(--ink-deep))" : "hsl(var(--olivewood) / 0.8)",
                  fontWeight: hasUnreadFromOther ? 600 : 400,
                }}
              >
                {notSent && <span data-testid="row-not-sent" className="mr-1 font-semibold text-destructive-ink">{t("msg.notSent")}:</span>}
                {sentByMe && !notSent && (
                  <span
                    className="mr-1"
                    style={{ color: "hsl(var(--olivewood) / 0.8)", fontWeight: 400 }}
                  >
                    {t("msg.youPrefix")}
                  </span>
                )}
                {notSent ?? previewBody}
              </p>
            </div>
          </div>
        </div>
      </button>
      {trailing && <div data-row-trailing className="shrink-0 self-center">{trailing}</div>}
    </div>
  );
};

export const ConversationRow = memo(ConversationRowBase);
ConversationRow.displayName = "ConversationRow";
