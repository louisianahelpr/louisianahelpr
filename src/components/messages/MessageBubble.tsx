import "@/lib/i18n/enMessages";
import { t } from "@/lib/i18n/language";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { Button } from "@/components/ui/button";
import "@/lib/i18n/enScreens";
import { Loader2, RotateCw, MapPin, MoreHorizontal } from "lucide-react";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { MessageAttachment } from "@/components/MessageAttachment";
import { MessageText } from "./MessageText";
import { ReadReceipt } from "@/components/ChatPresence";
import { useLongPress } from "@/hooks/useLongPress";
import { hapticMedium } from "@/lib/haptics";
import type { Conversation, Message } from "./types";
import { REVEAL_WIDTH } from "./chatView/useTimestampReveal";
import { REFUSAL_BUBBLE_LABEL } from "@/lib/messageSendRefusal";
import { chatBubbleShape, chatBubbleStyle } from "./chatView/chatBubbleLook";

/**
 * Message `content` is attacker-controlled free text, and both the photo and
 * location branches inject a URL from it straight into an `href`/`src`. React
 * does NOT strip `javascript:`/`data:` from runtime-computed URL props, so an
 * unvalidated href is a stored-XSS vector (tap "View location on map" runs the
 * sender's script in the recipient's authed session). Only render as an active
 * link/image when the URL is a real `https:` URL; legit senders always are
 * (location → `https://maps.google.com/…`, photos → Supabase storage https).
 */
const isSafeHttpsUrl = (raw: string): boolean => {
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
};

const renderMessageContent = (
  content: string,
  onImageClick: (url: string) => void,
) => {
  // Photo message
  if (content.startsWith("📷 ")) {
    const parts = content.slice(2).trim().split("\n");
    const url = parts[0].trim();
    const caption = parts.slice(1).join("\n").trim();
    // Untrusted scheme → never emit an <img src>; fall back to inert text.
    if (!isSafeHttpsUrl(url)) return <p>{content}</p>;
    return (
      <div className="space-y-1">
        <img
          loading="lazy"
          decoding="async"
          src={url}
          alt={t("msg.sharedPhoto")}
          className="max-w-full max-h-64 object-contain rounded-ds-sm cursor-pointer hover:opacity-90 transition-opacity"
          onClick={() => onImageClick(url)}
        />
        {caption && <p>{caption}</p>}
      </div>
    );
  }
  // Location message
  if (content.startsWith("📍 Location:")) {
    const rest = content.replace("📍 Location: ", "").trim();
    // Since docs/OPEN.md queue #1 residual (2026-09-15) RichMessageInput
    // sends bare "lat,lng" — never a URL in the stored content, so a
    // 3-digit-integer longitude's digit tail can no longer line up with the
    // phone rule (LOCATION_SHARE_PATTERN, contactLeakRules.ts). The Maps
    // link is built HERE, from two regex-validated numbers, which is safer
    // than trusting a URL out of attacker-controlled content ever was.
    // Older rows still carry the pre-fix "https://maps.google.com/?q=…"
    // shape — rendered exactly as before.
    const coords = rest.match(/^(-?[0-9]{1,3}\.[0-9]{1,6}),(-?[0-9]{1,3}\.[0-9]{1,6})$/);
    const url = coords ? `https://maps.google.com/?q=${coords[1]},${coords[2]}` : rest;
    // Untrusted scheme → never emit an <a href>; fall back to inert text.
    if (!isSafeHttpsUrl(url)) return <p>{content}</p>;
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-1.5 underline hover:no-underline tap-44"
      >
        <MapPin className="w-3.5 h-3.5 shrink-0" />
        {t("msg.viewMap")}
      </a>
    );
  }
  return <MessageText text={content} />;
};

/**
 * A single chat message row: the styled bubble (with attachment / photo /
 * location rendering) plus the meta row (timestamp, read receipt, and the
 * inline report/delete affordance). Extracted from the thread map so each
 * row can own a `useLongPress` (hooks can't run inside a map) — a long
 * press opens the shared MessageActionSheet via `onLongPress`.
 */
/** JOB-603: "Hank" from the thread's "Hank H."; the house word when the name is missing. */
const firstNameOf = (name: string | null | undefined): string => name?.trim().split(/\s+/)[0] || t("msg.hidden.them");

export function MessageBubble({
  m,
  mine,
  showReadReceipt,
  reactions,
  onReact,
  replyParent,
  reveal = 0,
  grouped = false,
  hideTime = false,
  activeConvo,
  retryMessage,
  setLightboxPhoto,
  onLongPress,
}: {
  m: Message;
  mine: boolean;
  /** True only for the current user's most recent settled outbound
   *  message — gates the "Read"/"Delivered" indicator so it appears once
   *  at the bottom (iMessage-style) rather than on every bubble. */
  showReadReceipt: boolean;
  /** Grouped tapbacks for this message, or undefined when it has none. */
  reactions?: { counts: { emoji: string; count: number }[]; mine: string | null };
  /** The message this one replies to, already resolved by the timeline.
   *  Undefined when this isn't a reply, or when the parent was deleted —
   *  the FK is ON DELETE SET NULL, so a reply outlives its parent. */
  replyParent?: { content: string; mine: boolean } | null;
  /** px the timeline is dragged left; >0 reveals the absolute time column. */
  reveal?: number;
  /** Toggle the viewer's tapback — used by the chips as a one-tap undo. */
  onReact?: (messageId: string, emoji: string) => void;
  /** True when the previous timeline row is a message from the same
   *  sender — tightens the gap above so a run of consecutive bubbles
   *  reads as one group (iOS convention), with a larger gap on sender
   *  change. */
  grouped?: boolean;
  /** Area 08 L3: the next message comes within 10 minutes, so it carries the time for both. */
  hideTime?: boolean;
  activeConvo: Conversation;
  retryMessage: (clientId: string) => void;
  setLightboxPhoto: (url: string | null) => void;
  /** Kept in the props shape for the thread map; the bubble itself has no delete control (F427). */
  onDelete?: (id: string) => void;
  onLongPress: (m: Message) => void;
}) {
  const isSending = m.sendStatus === "sending";
  const isFailed = m.sendStatus === "failed";
  // Refused for good (the thread closed): no retry, because one cannot work.
  const isRefused = m.sendStatus === "refused";
  // Only settled messages get a long-press menu — there's nothing to
  // copy/report/delete on an in-flight, failed or refused row.
  const actionable = !isSending && !isFailed && !isRefused;
  const longPress = useLongPress({
    onLongPress: () => {
      if (!actionable) return;
      void hapticMedium();
      onLongPress(m);
    },
  });
  const pressHandlers = actionable ? longPress : {};
  // FTU-0465 (audit 12-03): a long press is a phone gesture. On a computer a right-click or the ⋯ beside the bubble
  // (shown on hover or keyboard focus) opens the same sheet: reply, react, edit, delete, report.
  const isWebDesktop = useIsWebDesktop();
  const openOptions = () => {
    if (actionable) onLongPress(m);
  };

  return (
    <div
      data-msg-id={m.id}
      className={`relative flex flex-col ${mine ? "items-end" : "items-start"}`}
      // Inline margin so it wins over the timeline's `space-y-3`: a run of
      // consecutive same-sender bubbles tightens to a hairline gap; a
      // sender change keeps the full spacing.
      //
      // `relative` anchors the revealed time column, and the row shifts left
      // by the drag distance. No transition while dragging — the transform
      // must track the finger 1:1 — but one on release so it springs back.
      style={{
        marginTop: grouped ? "0.125rem" : undefined,
        transform: reveal > 0 ? `translateX(-${reveal}px)` : undefined,
        transition: reveal > 0 ? "none" : "transform 180ms ease-out",
      }}
    >
      {/* Bubble + its tapbacks in one column as wide as the bubble, so the
          chips can hang off the bubble's own bottom corner. */}
      {/* Owner 11-01 (B107): on a computer a bubble is up to 65% of the pane and the text is body size (15px). */}
      <div data-bubble-col="" className={`relative group/msg max-w-[75%] lg:max-w-[65%] flex flex-col ${mine ? "items-end" : "items-start"}`}>
      {isWebDesktop && actionable && (
        // The shared quiet icon button (44px tap area, 40px circle), not a hand-made 28px one (OWN-SHARED).
        <Button
          type="button"
          variant="ghost"
          size="iconCompact"
          data-msg-options=""
          aria-label={t("chat.whatNext")}
          onClick={openOptions}
          className={`absolute top-0 ${mine ? "right-full mr-0.5" : "left-full ml-0.5"} opacity-0 group-hover/msg:opacity-100 group-focus-within/msg:opacity-100 focus-visible:opacity-100`}
          style={{ color: "hsl(var(--olivewood))" }}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      )}
      <div
        {...pressHandlers}
        onContextMenu={actionable ? (e) => { e.preventDefault(); openOptions(); } : undefined}
        data-bubble="" className={`max-w-full ${chatBubbleShape(mine)} group relative space-y-2 transition-opacity ${isSending ? "opacity-60" : ""}`}
        // The shared bubble look (chatBubbleLook.ts, audit 1122 #137): bark for mine, parchment card for theirs.
        style={chatBubbleStyle(mine)}
      >
        {m.attachment_url && m.attachment_mime && (
          <MessageAttachment
            path={m.attachment_url}
            mime={m.attachment_mime}
            size={m.attachment_size}
            duration={m.attachment_duration}
            mine={mine}
          />
        )}
        {/* Quoted parent — inside the bubble and above the content, so the
            reply reads as one unit rather than two stacked messages. Clamped
            to two lines: it is a pointer back, not a re-read. */}
        {replyParent && (
          <div
            className="mb-1.5 pl-2 py-0.5"
            style={{ borderLeft: `2px solid ${mine ? "hsl(var(--parchment) / 0.55)" : "hsl(var(--bark) / 0.45)"}` }}
          >
            <p
              className="text-ds-10 font-sans font-semibold leading-none mb-0.5"
              style={{ color: mine ? "hsl(var(--parchment) / 0.85)" : "hsl(var(--bark))" }}
            >
              {/* V-277 (visual audit 12-3): the quote names the sender ("Hallie H."), not "Them"; a team thread keeps the house word. */}
              {replyParent.mine ? t("msg.you") : !activeConvo?.teamThread && activeConvo?.otherUserName?.trim() ? activeConvo.otherUserName.trim() : t("msg.them")}
            </p>
            <p
              className="text-ds-11 font-sans leading-snug line-clamp-2"
              style={{ color: mine ? "hsl(var(--parchment) / 0.80)" : "hsl(var(--olivewood) / 0.85)" }}
            >
              {replyParent.content?.trim() || t("msg.attachment")}
            </p>
          </div>
        )}
        {m.content && renderMessageContent(m.content, setLightboxPhoto)}
      </div>
      {/* Tapbacks — BELOW the bubble, hanging off its bottom corner on the
          side away from the speaker (bottom-right for an inbound bubble,
          bottom-left for your own), in flow so they reserve their own height.

          They used to be `absolute -top-3` over the bubble's top corner. That
          only worked while a chip was ~16px tall: the global 44px tap floor
          (index.css `:where(button…)`) made every chip a 44px disc sitting on
          the first line of text (owner, 2026-09-14). The chip is now sized to
          its emoji (`min-h-0 min-w-0`) and keeps a 44px finger target through
          a ::before overlay, the same trick as the delete button below. The
          chip is 16-17px tall, so -inset-3 gave only 40-41px; the overlay
          reaches 16px above and below (48px). Measured on prod 11-05 (24x17
          chromium, 23x16 webkit);
          guard: e2e/journeys/messages-thread.spec.ts tap-targets.

          Area 08 L4 (design audit 11-18): it used to tuck 8px into the bubble
          (`-mt-2`) and read as covering it. It now hangs just outside the
          bubble's edge (`mt-0.5`), still on the far corner.
          V-276 (visual audit 12-3): at 10px a red "?" or "!!" read as a failed-send mark; the emoji is 14px in a
          roomier light pill now, so it reads as a reaction.
          Guard: e2e/prod-audit/reaction-chip-clearance.spec.ts. */}
      {reactions && reactions.counts.length > 0 && (
        <div
          data-reaction-chips
          className={`relative z-10 mt-0.5 flex items-center gap-0.5 ${mine ? "self-start -ml-1.5" : "self-end -mr-1.5"}`}
        >
          {reactions.counts.map(({ emoji, count }) => {
            const isMine = reactions.mine === emoji;
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact?.(m.id, emoji)}
                disabled={!onReact}
                // The count shows once two people used it, so the name says it too (WCAG 2.5.3, axe 4.14
                // label-content-name-mismatch: a visible "2" missing from the name).
                aria-label={`${isMine ? t("msg.removeReaction", { emoji }) : t("msg.react", { emoji })}${count > 1 ? t("msg.nReactions", { n: count }) : ""}`}
                aria-pressed={isMine}
                className="relative min-h-0 min-w-0 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-ds-14 leading-none transition-transform active:scale-90 disabled:active:scale-100 before:absolute before:-inset-x-3 before:-inset-y-4 before:content-['']"
                style={{
                  // Always a light chip. Two earlier passes got this wrong
                  // in opposite directions: first a page-coloured ring that
                  // read as a pale disc with a heart lost inside it, then a
                  // solid bark fill for your OWN reaction, which turned a
                  // 20px accent into the darkest object on the screen.
                  // The emoji is the content — the chip is just the card it
                  // sits on, and "mine" is worth a tinted ring, not a
                  // different silhouette.
                  background: "hsl(var(--ivory-sand))",
                  border: `0.5px solid ${isMine ? "hsl(var(--bark) / 0.55)" : "hsl(var(--olivewood) / 0.16)"}`,
                  boxShadow: "0 1px 3px hsl(var(--olivewood) / 0.22)",
                }}
              >
                <span>{emoji}</span>
                {/* Only show a number once more than one person has used it —
                    a lone "1" next to every chip is noise. */}
                {count > 1 && (
                  <span className="tabular-nums font-sans font-semibold text-ds-12" style={{ color: "hsl(var(--olivewood))" }}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      </div>
      {/* Revealed time column — absolutely positioned OUTSIDE the row's right
          edge, so it costs no layout width and slides into the gap the drag
          opens. aria-hidden: the accessible name already carries the time via
          the meta row, and a screen reader user has no drag gesture to make
          this appear. */}
      {reveal > 0 && (
        <span
          aria-hidden
          className="absolute top-1/2 -translate-y-1/2 text-ds-10 tabular-nums whitespace-nowrap"
          style={{
            right: -REVEAL_WIDTH + 6,
            width: REVEAL_WIDTH - 10,
            opacity: reveal / REVEAL_WIDTH,
            color: "hsl(var(--olivewood) / 0.75)",
          }}
        >
          {new Date(m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })}
          {/* No `overflow:hidden` ancestor here, so this is free to spill
              past the narrow reveal column rather than getting clipped —
              matches the meta row's " · Edited" below rather than inventing
              a second, cryptic indicator just for this narrower spot. */}
          {m.edited_at && ` · ${t("msg.edited")}`}
        </span>
      )}
      {/* Meta row — timestamp / read-receipt plus the report (inbound) or
          delete (own) affordance. Kept BELOW the bubble, never overlaid on
          the copy, so the icon can't sit on top of the message text. Faded
          on touch (no hover) so it stays discoverable without dominating
          every row. */}
      <div className={`flex items-center gap-1 mt-1 px-1 text-ds-10 text-muted-foreground ${mine ? "flex-row-reverse" : ""}`}>
        {isSending ? (
          <span className="flex items-center gap-1">
            <Loader2 className="w-2.5 h-2.5 animate-spin" />
            {t("msg.sending")}
          </span>
        ) : isFailed ? (
          <InlineTextButton
            onClick={() => m.clientId && retryMessage(m.clientId)}
            className="flex items-center gap-1 text-destructive-ink font-medium"
            title={t("chat.retry")}
          >
            <RotateCw className="w-2.5 h-2.5" />
            {m.failReason ? REFUSAL_BUBBLE_LABEL[m.failReason] : t("msg.notSentRetry")}
          </InlineTextButton>
        ) : isRefused ? (
          <span className="text-destructive-ink font-medium">
            {m.failReason ? REFUSAL_BUBBLE_LABEL[m.failReason] : t("msg.notSentClosed")}
          </span>
        ) : mine && m.flagged_hidden ? (
          // JOB-603: hidden by the server's scan, so never "Delivered" or a bare time.
          <span className="text-destructive-ink font-medium">
            {t("msg.hidden.notGot", { name: firstNameOf(activeConvo?.otherUserName) })}
          </span>
        ) : (
          <>
            {/* The inline time is hidden on a GROUPED message — one that
                directly follows another from the same sender. A run of five
                replies used to stamp five timestamps a few seconds apart,
                which is noise; the run now reads as one block and the last
                message carries the time. Every hidden time is still one
                left-drag away (see useTimestampReveal), which is exactly the
                trade iMessage makes. */}
            {/* Area 08 L3: the time sits on the LAST message of a stretch (the next one is more than 10 minutes
                later, or there is none); a hidden time keeps its Edited mark. */}
            {!hideTime ? (
              <span>
                {new Date(m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })}
                {m.edited_at && ` · ${t("msg.edited")}`}
              </span>
            ) : m.edited_at ? (
              <span>{t("msg.edited")}</span>
            ) : null}
            {showReadReceipt && (
              <ReadReceipt
                read={m.read}
                readAt={m.read_at}
                sentByMe={mine}
                recipientName={activeConvo?.otherUserName}
                recipientAvatarUrl={activeConvo?.otherUserAvatarUrl}
              />
            )}
            {/* No inline Report flag. Owner: it is "already at the top of the
                page" — the ⋮ menu in the chat header reports the person, and
                a long press on the bubble opens MessageActionSheet, which
                reports THIS message. A third affordance, 10px wide, hung off
                every inbound timestamp for the whole conversation. */}
            {/* No inline trash either (F427, audit 11-10): an unlabelled 44px
                delete sat one tap from a confirm beside every message you sent.
                Delete is in the long-press MessageActionSheet (onDelete there,
                same "Delete this message?" confirm), as iMessage and WhatsApp. */}
          </>
        )}
      </div>
    </div>
  );
}
