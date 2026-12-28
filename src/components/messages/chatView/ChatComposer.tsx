import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import "@/lib/i18n/enScreens";
import "@/lib/i18n/enMessages";
import type { Dispatch, SetStateAction } from "react";
import { Lock, X } from "lucide-react";
import { ChatQuickReplies } from "./ChatQuickReplies";
import { chatDraftKey } from "./useChatDraft";
import { RichMessageInput, type SendAttachment } from "@/components/RichMessageInput";
import { assertWritable } from "@/hooks/useImpersonation";
import { Link } from "react-router-dom";
import { hoursUntilThreadCloses, threadClosedCopy } from "@/lib/messagingLockout";
import { expiredCopyFor } from "@/lib/expiredListingInThread";
import { recipientRestrictedNotice } from "@/lib/recipientGate";
import { offJobNotice, type OffJobState } from "@/lib/offJobGate";
import { deletedAccountNotice } from "@/lib/deletedCounterparty";
import type { Conversation, Message } from "../types";

/**
 * Bottom inset for the composer dock — the ONE place the chat screen accounts
 * for the home indicator, applied to the dock itself because AppShell is
 * mounted `scrollable={false}` here and so reserves nothing.
 *
 * Two things were wrong with the `env(safe-area-inset-bottom, 12px)` this
 * replaces, and both produced the same symptom on device: the input row sat
 * flush on the bottom edge with the dock's white material running underneath
 * it, clipped by the screen ("the bottom doesn't fit the screen", owner).
 *
 *  1. An env() FALLBACK is only used when env() is unsupported — not when the
 *     inset is zero. So every device without a home indicator (and every
 *     browser) got `0px`, never the intended 12px of breathing room.
 *  2. WebKit reports 0 for env(safe-area-inset-*) inside a `position: fixed`
 *     descendant of a transformed ancestor, which is what this dock is. The
 *     project already hit this at the top of the screen and solved it by
 *     resolving the inset at `:root` and reading it back through a var —
 *     `--safe-area-bottom` is the bottom half of that pair (see index.css).
 *
 * `max(...)` rather than `calc(... + 12px)` deliberately: a home-indicator
 * phone keeps exactly its 34px inset (unchanged from what shipped, no fatter
 * white band), while everything else gets a 12px floor instead of nothing.
 *
 * With the keyboard up, the home indicator is covered by the keyboard and the
 * wrapper in ChatView has already lifted the dock by `keyboardInset`, so the
 * inset must NOT be added again — a flat 8px gap is all that's wanted.
 */
function dockPaddingBottom(keyboardInset: number): string {
  return keyboardInset > 0 ? "8px" : "max(var(--safe-area-bottom, 0px), 12px)";
}

/**
 * Edge-to-edge bleed for the dock.
 *
 * The dock is a child of the chat column, which sits inside the shell's
 * horizontal gutter (`px-5 / lg:px-6 / xl:px-6` standalone, `px-4` embedded —
 * see ChatPaneShell). Inheriting that gutter left the frosted panel and its top
 * hairline stopping 20px short of each screen edge, so the composer read as a
 * floating card that had missed its margins rather than a bar attached to the
 * bottom of the thread — AND, because the dock had no padding of its own, the
 * "+" and Send buttons sat flush against that panel's own edges, which is what
 * "the send button is cut off" actually was (measured: at 375 the dock spanned
 * x=20→355 and Send's right edge was 355.0 — exactly the panel edge, 20px of
 * screen still to its right).
 *
 * So: cancel the inherited gutter with a negative inline margin, then re-apply
 * the SAME value as the dock's own padding. Net effect — the material runs
 * screen edge to screen edge, while every control keeps the gutter it had and
 * stays aligned with the message bubbles above it.
 *
 * `--chat-gutter` is declared on the same element that owns the `px-*`, so the
 * two can never drift; the `0px` fallback makes this a no-op for any future
 * host that doesn't set it.
 */
const CHAT_GUTTER_BLEED = {
  marginInline: "calc(var(--chat-gutter, 0px) * -1)",
  paddingInline: "var(--chat-gutter, 0px)",
} as const;

/**
 * The draft that was mid-sentence when a thread closed under an open keyboard
 * (see the thread-closed notice below). Rendered, selectable, beside a
 * read-only notice; nothing when the draft is empty.
 */
function UnsentDraft({ draft }: { draft: string }) {
  if (draft.trim().length === 0) return null;
  return (
    <div
      className="mt-2 rounded-ds-md px-3.5 py-2.5"
      style={{
        background: "hsl(var(--olivewood) / 0.04)",
        border: "0.5px dashed hsl(var(--olivewood) / 0.22)",
      }}
      data-testid="thread-closed-unsent-draft"
    >
      {/* 0.7, was 0.6 (3.70:1 against a 4.5:1 AA floor); 0.7 is the
          lowest alpha on this token that clears (4.90:1). Still clearly
          the label rather than the content: the draft body below it is
          0.85 at ds-13, this is 0.7 at ds-11 uppercase. */}
      <p
        className="font-sans text-ds-11 uppercase tracking-wide mb-1"
        style={{ color: "hsl(var(--olivewood) / 0.7)" }}
      >
        {t("msg.notSent")}
      </p>
      <p
        className="font-sans text-ds-13 leading-relaxed whitespace-pre-wrap break-words select-text"
        style={{ color: "hsl(var(--olivewood) / 0.85)" }}
      >
        {draft}
      </p>
    </div>
  );
}

/**
 * The composer dock — the poster-first lock card, the status-aware quick
 * replies, and the rich message input.
 */
export function ChatComposer({
  composerLocked,
  threadClosed = false,
  offJobState = null,
  recipientRestricted = false,
  chatLoadError,
  keyboardInset,
  activeConvo,
  messages,
  userId,
  draft,
  setDraft,
  sendMessage,
  broadcastTyping,
  replyTo,
  onCancelReply,
}: {
  composerLocked: boolean;
  /** True once this thread has passed its closing instant — 24h after the
      job completed, or IMMEDIATELY on cancellation (migration
      20260919220233). Replaces the composer with a read-only notice, whose
      wording follows which of the two it was. See lib/messagingLockout.ts. */
  threadClosed?: boolean;
  /** Set when someone in this thread is no longer on the job ('self' = the
      viewer, 'other' = the person they are talking to): owner decision
      2026-09-25, messaging closes both ways. Replaces the composer with a
      read-only notice. See lib/offJobGate.ts. */
  offJobState?: OffJobState | null;
  /** True when the server's receiver gate refuses this recipient for this
      viewer (src/lib/recipientGate.ts). Replaces the composer with a notice. */
  recipientRestricted?: boolean;
  chatLoadError: boolean;
  keyboardInset: number;
  activeConvo: Conversation;
  messages: Message[];
  userId: string | null;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  sendMessage: (
    content: string,
    attachment?: SendAttachment,
    replyToId?: string | null,
    opts?: { isLocationShare?: boolean },
  ) => Promise<boolean>;
  broadcastTyping: () => void;
  /** Message being replied to, or null. Owned by ChatView. */
  replyTo?: Message | null;
  onCancelReply?: () => void;
}) {
  if (activeConvo.otherUserId === null) {
    /* Q262: the other party deleted their account. messages.receiver_id is
       ON DELETE SET NULL, so what you sent them is kept and readable here,
       but there is nobody to deliver a new message to (sendHandlers refuses
       it too). Checked first: every other notice is about a person who still
       exists. Role-neutral on purpose. */
    return (
      <div
        className="pt-2 pb-3 glass-dock sticky bottom-0"
        style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
        data-testid="thread-other-deleted-notice"
      >
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-ds-md px-3.5 py-3"
          style={{
            background: "hsl(var(--olivewood) / 0.06)",
            border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            {deletedAccountNotice()}
          </p>
        </div>
      </div>
    );
  }
  // JOB-547: a finished job's chat (not cancelled, not an expired listing) gets the help pointer and the View job link.
  const closedAfterFinish = !activeConvo.teamThread && !expiredCopyFor(activeConvo) && activeConvo.jobStatus !== "cancelled";
  if (threadClosed) {
    /* Thread closed — applies to everyone on the job. TWO ways in:
         - completed, 24h after completion (can_message_in_job, 20260914201350);
         - cancelled, IMMEDIATELY (20260919220233; before that migration a
           cancelled job's thread stayed open forever).
       The server refuses new messages from the same instant either way, so
       this replaces the whole composer with a read-only notice rather than
       offering a send that would bounce — the fail-on-tap pattern this
       codebase rejects. Checked before the poster-first lock: once the thread
       is closed, who may open it is moot.

       The WORDING is chosen from the job's status, because the completed copy
       names a rule ("messaging ends 24 hours after a job is completed") that
       is simply untrue of a cancellation. */
    return (
      <div
        className="pt-2 pb-3 glass-dock sticky bottom-0"
        style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
        data-testid="thread-closed-notice"
      >
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-ds-md px-3.5 py-3"
          style={{
            background: "hsl(var(--olivewood) / 0.06)",
            border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            {closedAfterFinish ? t("msg.closed.notice") : (expiredCopyFor(activeConvo) ?? threadClosedCopy(activeConvo.jobStatus)).notice}
          </p>
        </div>
        {/* JOB-547: a finished job's closed chat points to the job, where the help icon is. */}
        {closedAfterFinish && activeConvo.jobId && (
          <Link
            to={`/jobs/${activeConvo.jobId}`}
            data-testid="thread-closed-view-job"
            className="mt-2 inline-flex min-h-[44px] items-center px-1 font-sans text-ds-13 font-semibold underline underline-offset-2"
            style={{ color: "hsl(var(--olivewood))" }}
          >
            {t("msg.closed.viewJob")}
          </Link>
        )}
        {/* ── THE DRAFT THAT WAS MID-SENTENCE ──────────────────────────────
            Cancelling is something a HUMAN does in the moment, and the other
            party may be typing when it happens — the thread can close under
            an open keyboard. Before this, the composer simply vanished and
            took the text with it: `draft` lives in ChatView's `useState`,
            which is still mounted, so the string was not lost, merely
            unreachable, which is worse than losing it.

            So the unsent text is rendered, selectable, beside the notice. No
            Send (there is nothing to send it to) and no promise to keep it —
            it is exactly as durable as it was a second ago, which is "until
            you leave this screen". It is here so the reader can copy it,
            re-read it, or paste it somewhere that is still open.

            Only when there IS one: an empty draft gets no empty box. */}
        <UnsentDraft draft={draft} />
      </div>
    );
  }
  if (offJobState) {
    /* Off the job — owner decision 2026-09-25: once either person in this
       thread is no longer on the job (rejected, removed from the crew, offer
       declined or expired), neither may start a new message here. The server
       refuses both directions (can_message_in_job + can_send_message_to_in_job,
       20260925175953 + 20260925230845); this is its read-only face, asked of
       the server (get_off_job_thread_state), never derived on the client.
       Before the poster-first lock: someone off the job is not waiting to be
       contacted. Copy names what happened, not a role. */
    return (
      <div
        className="pt-2 pb-3 glass-dock sticky bottom-0"
        style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
        data-testid="thread-off-job-notice"
      >
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-ds-md px-3.5 py-3"
          style={{
            background: "hsl(var(--olivewood) / 0.06)",
            border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            {offJobNotice(offJobState)}
          </p>
        </div>
        {/* FTU-0483: a way forward for the one who is off the job. */}
        {offJobState === "self" && (
          <Link to="/jobs" className="mt-2 inline-block px-1 text-ds-13 font-medium text-primary underline underline-offset-2">
            {wordInLang("msg.offJob.browse", "Browse jobs")}
          </Link>
        )}
        <UnsentDraft draft={draft} />
      </div>
    );
  }
  if (composerLocked) {
    /* Poster-first lock — the applicant waits for the poster to
       open the conversation. Replaces chips + quick replies +
       composer so there's no disabled control to fight with. The
       backend RLS policy enforces the same rule server-side. */
    return (
      <div
        className="pt-2 pb-3 glass-dock sticky bottom-0"
        style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
      >
        <div
          className="flex items-start gap-2.5 rounded-ds-md px-3.5 py-3"
          style={{
            background: "hsl(var(--amber-tint) / 0.10)",
            border: "0.5px solid hsl(var(--amber-tint) / 0.30)",
          }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood))" }} aria-hidden="true" />
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            {t("msg.appliedWait")}
          </p>
        </div>
      </div>
    );
  }
  if (recipientRestricted) {
    /* Receiver gate — only the poster may message applicants and an offered
       Helpr, and nobody may message someone who is no longer anyone on the
       job, the poster included (can_send_message_to_in_job, 20260914210443 +
       20260914215014; A3-B3).
       Server-derived, same read-only notice as the lockout, so an existing
       thread never offers a send RLS will refuse. */
    return (
      <div
        className="pt-2 pb-3 glass-dock sticky bottom-0"
        style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
        data-testid="thread-recipient-restricted-notice"
      >
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-ds-md px-3.5 py-3"
          style={{
            background: "hsl(var(--olivewood) / 0.06)",
            border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          }}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
          <p className="font-sans text-ds-13 leading-relaxed" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            {recipientRestrictedNotice(activeConvo.viewerIsPoster === true)}
          </p>
        </div>
      </div>
    );
  }
  if (chatLoadError) {
    /* Thread failed to load — suppress the whole composer dock
       (quick replies + rich input + voice recorder). Sending into a
       conversation that never loaded would post into an unknown
       state; the error card above is the only action: Retry. */
    return null;
  }
  /* Composer dock — quick-reply chips and the input share ONE
     frosted glass panel so they read as a single sticky unit.
     The chips used to sit in a transparent wrapper above the
     dock, leaving a seam where scrolling message bubbles bled
     up behind them; folding them inside the glass closes that
     gap and keeps the backdrop consistent. */
  return (
    <div
      className="pt-2 pb-3 glass-dock sticky bottom-0"
      style={{ ...CHAT_GUTTER_BLEED, paddingBottom: dockPaddingBottom(keyboardInset) }}
    >
      {/* The empty-thread ice-breaker chips ("When can you start?", "Do you
          have your own tools?", …) were removed at the owner's request: a
          canned opener is not what the sender actually wants to say, and a row
          of pre-written questions above the input makes a real conversation
          between two neighbours read like a support ticket form. The blank
          composer is the better prompt. `FirstMessageChips` had no other
          call site and was deleted with them. */}

      {/* Reply strip — the quoted message sits directly above the input, so
          what you are answering is visible while you type it. Dismissible,
          because deciding mid-sentence not to make it a reply is common. */}
      {(() => {
        // JOB-547: warn before the 24-hour close, not only after it.
        const hoursLeft = activeConvo.teamThread ? null : hoursUntilThreadCloses(activeConvo.messagingClosesAt);
        if (hoursLeft === null) return null;
        return (
          <p data-testid="thread-closes-soon" className="mb-1.5 px-1 font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {hoursLeft <= 1 ? t("msg.closes.soon") : t("msg.closes.inHours", { n: hoursLeft })}
          </p>
        );
      })()}
      {replyTo && (
        <div
          className="flex items-start gap-2 mb-1.5 px-3 py-2 rounded-ds-md"
          style={{ background: "hsl(var(--olivewood) / 0.07)", borderLeft: "2.5px solid hsl(var(--bark))" }}
        >
          <div className="min-w-0 flex-1">
            <p className="text-ds-10 font-sans font-semibold" style={{ color: "hsl(var(--bark))" }}>
              {replyTo.sender_id === userId ? t("msg.replyingSelf") : activeConvo?.otherUserName ? t("msg.replyingTo", { name: activeConvo.otherUserName }) : t("msg.replyingThem")}
            </p>
            <p className="text-ds-11 truncate font-sans" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
              {replyTo.content?.trim() || t("msg.dc.attachment")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="iconCompact"
            onClick={onCancelReply}
            aria-label={t("chat.cancelReply")}
            className="shrink-0 -mr-1 -mt-1 ctl-exit"
            style={{ color: "hsl(var(--olivewood))" }}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
      )}

      <RichMessageInput
        // Quick replies live in the "+" sheet now, not in their own strip
        // above the input — the third chip was permanently clipped mid-word by
        // the scroll fade, and iPhone keeps this class of shortcut one tap
        // deeper. Gating is unchanged: suppressed on an empty thread — a
        // thread with nothing in it has no context to reply TO, so a canned
        // reply there is a guess — when the user typed the last real message,
        // or while they are mid-draft.
        quickReplies={(() => {
          // Job quick replies ("On my way", …) mean nothing to the team.
          if (activeConvo.teamThread) return null;
          const realMessages = messages.filter((m) => !m.is_system);
          if (realMessages.length === 0) return null;
          const lastReal = realMessages[realMessages.length - 1];
          if (draft.trim() || lastReal?.sender_id === userId) return null;
          return (
            <ChatQuickReplies
              jobId={activeConvo.jobId}
              onSelect={(msg) => setDraft(msg)}
              // Same read-only-impersonation guard the typed-send path runs.
              onSend={(msg) => { if (!assertWritable()) return; void sendMessage(msg).then((ok) => { if (!ok) setDraft(msg); }); }}
              audience={activeConvo?.viewerIsPoster ? "poster" : "helper"}
              jobStatus={activeConvo.jobStatus}
              // JOB-537: the job-step chips are for the Helpr hired on this job (not one only offered it), on its day.
              hiredHelpr={!!activeConvo.viewerIsAssignedHelper && !activeConvo.viewerIsOfferedHelper && !activeConvo.viewerIsPoster}
              jobDateNeeded={activeConvo.jobDateNeeded}
              // FTU-0463: the poster's door and address chips only for the hired Helpr.
              otherIsHired={!!activeConvo.otherIsHiredHelper}
              // NOT `wrap`: the attach ("+") sheet these render in is a fixed
              // `w-[300px]` popover (AttachSourceSheet), not a roomy surface —
              // `wrap` there was overflowing into 3+ rows of chips. The
              // horizontally-scrolling default (fade-masked) fits the narrow
              // sheet as a single row.
            />
          );
        })()}
        value={draft}
        onChange={setDraft}
        onSend={async (content, attachment, opts) => {
          // RichMessageInput clears its (controlled) text right
          // after onSend returns. If the content scan in the page
          // blocks the message (`sendMessage` resolves `false`),
          // restore the typed text so a blocked message isn't
          // silently lost — the user keeps what they wrote and a
          // toast explains why it didn't send.
          const accepted = await sendMessage(content, attachment, replyTo?.id ?? null, opts);
          // Only clear the reply once the message was actually accepted. If the
          // content scan blocked it, the user keeps both their text AND the
          // message they were replying to, so retrying is one tap.
          if (accepted) onCancelReply?.();
          // Raw map numbers from "Send my location" are not something the member typed.
          if (!accepted && content.trim() && !opts?.isLocationShare) setDraft(content);
        }}
        onTyping={broadcastTyping}
        // A team thread is text only: attachment storage paths are job-scoped
        // and the team RPCs take text (migration 20261011161100).
        textOnly={!!activeConvo.teamThread}
        jobId={activeConvo.jobId}
        senderId={userId || undefined}
        boxKey={chatDraftKey(userId, activeConvo.jobId, activeConvo.otherUserId)}
        recipientName={activeConvo.otherUserName}
      />
    </div>
  );
}
