import { useCallback, useEffect, useRef, useState } from "react";
import type { Ref } from "react";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import type { Conversation, Message } from "../types";
import { resolveFirstUnreadTargetId } from "./chatViewHelpers";

/**
 * Owns the chat thread's scroll behavior — the scroll-position observer
 * (jump-to-newest + first-unread offscreen tracking), the reset on
 * conversation change, the keyboard-open re-anchor, the pull-to-refresh
 * wiring, and the merged thread ref. Extracted verbatim from ChatView.
 */
/** How long an opened thread is held where it opened (its newest message, or its first unread) while it lays out (#142, MNO-02). */
const LANDING_MS = 1200;

export function useChatScroll({
  activeConvo,
  messages,
  userId,
  keyboardInset,
  onRefreshThread,
  chatContainerRef,
  isOtherTyping = false,
}: {
  activeConvo: Conversation;
  messages: Message[];
  userId: string | null;
  keyboardInset: number;
  onRefreshThread: () => Promise<void>;
  chatContainerRef: Ref<HTMLDivElement>;
  /** The other person is typing: the "typing…" row is appended below the newest message. */
  isOtherTyping?: boolean;
}) {
  // Tracks whether the user is scrolled far enough from the bottom that
  // we should show a "jump to newest" affordance. `true` = show button.
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  // Stable ref to the scroll container for the jump handler and the
  // scroll-position observer.
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  // Live "is the user parked near the newest message" flag, updated by the
  // scroll observer below. Read by the keyboard-open effect so we only
  // re-anchor to the bottom when the user wasn't scrolled up reading
  // history. A ref (not state) so the effect closure always sees the
  // latest value without re-subscribing.
  const nearBottomRef = useRef(true);

  // First unread inbound message — captured ONCE when the conversation
  // opens, BEFORE the openConvo flow optimistically marks rows read.
  // The conversation row's `unread` count tells us how many trailing
  // inbound messages were unread; the first of those is the jump target.
  // Used by the "Jump to new messages" chip when the user is scrolled
  // above the first unread.
  const initialFirstUnreadIdRef = useRef<string | null>(null);
  const initialUnreadCountRef = useRef(0);
  // Snapshot whenever the open conversation changes — the unread count
  // on `activeConvo` is the pre-open count from the inbox refresh.
  useEffect(() => {
    initialFirstUnreadIdRef.current = null;
    initialUnreadCountRef.current = activeConvo.unread ?? 0;
  }, [activeConvo.jobId, activeConvo.otherUserId, activeConvo.unread]);
  // Resolve the first-unread id once messages for this thread arrive. We
  // look at the LAST N inbound (where N == unread count) and take the
  // earliest as the jump target — these are the unread messages the user
  // hasn't seen yet. Subsequent renders skip the lookup until the
  // conversation changes again.
  if (
    initialFirstUnreadIdRef.current === null &&
    initialUnreadCountRef.current > 0 &&
    messages.length > 0 &&
    userId
  ) {
    initialFirstUnreadIdRef.current = resolveFirstUnreadTargetId(
      messages,
      userId,
      initialUnreadCountRef.current,
    );
  }
  /** The position read above, run again when the layout moves without a scroll (MNO-02). */
  const rereadRef = useRef<() => void>(() => {});
  // Tracks whether the first-unread message is currently scrolled off
  // screen (above the viewport). Drives the "Jump to new messages" chip.
  const [firstUnreadOffscreen, setFirstUnreadOffscreen] = useState(false);

  // Pull-to-refresh for the chat thread — reuses the same hook +
  // wrapper every other scrollable surface uses. The hook owns its own
  // `containerRef`; the page also needs a handle on the scroll node
  // (for scroll-position preservation when loading older messages), so
  // a merged callback ref points both at the single thread element.
  const { containerRef, pullDistance, refreshing, isPulling, canTrigger } =
    usePullToRefresh({ onRefresh: onRefreshThread });

  const setThreadRef = useCallback(
    (node: HTMLDivElement | null) => {
      // The hook ref is typed read-only; it is a plain useRef under the
      // hood, so assigning through a mutable cast is safe here.
      (containerRef as { current: HTMLDivElement | null }).current = node;
      if (typeof chatContainerRef === "function") {
        chatContainerRef(node);
      } else if (chatContainerRef) {
        (chatContainerRef as { current: HTMLDivElement | null }).current = node;
      }
      // Keep our own stable reference for the jump-to-bottom handler.
      scrollContainerRef.current = node;
    },
    [containerRef, chatContainerRef],
  );

  // Track scroll position to show/hide the jump-to-newest button.
  // 120px from the bottom is the threshold — any further up and the
  // button appears so the user can get back without scrolling manually.
  // Also tracks whether the first-unread anchor (if any) is above the
  // current viewport, which drives the "Jump to new messages" chip.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onScroll = () => {
      const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      // MNO-02: also when the newest message is not wholly in view, however short the way down is.
      const all = el.querySelectorAll<HTMLElement>("[data-msg-id]");
      const newest = all[all.length - 1];
      const newestCut = !!newest && newest.getBoundingClientRect().bottom > el.getBoundingClientRect().bottom + 8;
      setShowJumpToBottom(distFromBottom > 120 || newestCut);
      nearBottomRef.current = distFromBottom <= 120;
      const firstUnreadId = initialFirstUnreadIdRef.current;
      if (firstUnreadId) {
        const node = el.querySelector<HTMLDivElement>(
          `[data-msg-id="${firstUnreadId}"]`,
        );
        if (node) {
          const containerRect = el.getBoundingClientRect();
          const nodeRect = node.getBoundingClientRect();
          // "Above the viewport" = its bottom is above the container's top.
          setFirstUnreadOffscreen(nodeRect.bottom < containerRect.top);
        } else {
          setFirstUnreadOffscreen(false);
        }
      } else {
        setFirstUnreadOffscreen(false);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    // Initial pass once mounted so the chip can appear without requiring
    // a scroll event first (e.g. when the conversation opens scrolled at
    // the top by an external anchor).
    onScroll();
    rereadRef.current = onScroll;
    return () => el.removeEventListener("scroll", onScroll);
  }, [messages.length]);

  /* LAND ON THE FIRST UNREAD MESSAGE, not the bottom (owner, 2026-09-16:
     "messages should open to the unread messages").

     Opening a thread always scrolled to the newest message — `openConvo`
     (useMessagesData.ts) ends in a double-rAF `scrollToBottom()`. With ten
     unread messages that puts you at the END of what you have not read and
     asks you to scroll UP to find where you left off. The first-unread anchor
     already existed here for the "Jump to new messages" chip; this uses it for
     the landing too.

     Deliberately narrow:
     - Only when the thread HAD unread messages on open. With none, nothing
       runs and the existing bottom landing is untouched — that is still the
       right place for a thread you are caught up on.
     - ONCE per conversation, guarded on `jobId|otherUserId`. A realtime
       inbound message re-renders this hook, and without the guard it would
       yank the reader back up to an anchor they have already passed.
     - `behavior: "auto"` — the thread must already BE at the right place when
       it paints, not animate there from the bottom.

     It leans on one property of `openConvo`: it batches `setActiveConvo` with
     `setMessages([])`, so ChatView always MOUNTS with an empty thread and the
     first page lands a render later. That ordering is what lets the unread
     snapshot effect above run before this effect has anything to anchor to —
     on a mount that already had messages, the snapshot would still read 0 and
     this would burn its one shot doing nothing. Pinned by
     useChatScroll.unreadLanding.test.tsx, which renders in that same order.

     MNO-02 (messages audit 12-27): it was re-applied for 4 frames only, which beats `openConvo`'s double-rAF
     `scrollToBottom()` but not the layout: the job card and the safety note get their height after that, and the chat
     stayed 120-206px short, its one new message under the box, marked read. The landing hold below now keeps
     re-applying it (LANDING_MS, until the reader touches anything), as it does for a caught-up chat. */
  const toFirstUnread = () => {
    scrollContainerRef.current
      ?.querySelector<HTMLElement>(`[data-msg-id="${initialFirstUnreadIdRef.current}"]`)
      ?.scrollIntoView({ behavior: "auto", block: "start" });
  };
  const unreadLandingKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const convoKey = `${activeConvo.jobId}|${activeConvo.otherUserId}`;
    if (unreadLandingKeyRef.current === convoKey) return;
    // Nothing to anchor to yet — wait for the first page of messages.
    if (messages.length === 0) return;
    unreadLandingKeyRef.current = convoKey;
    const targetId = initialFirstUnreadIdRef.current;
    if (!targetId || initialUnreadCountRef.current <= 0) return;

    toFirstUnread();
  }, [activeConvo.jobId, activeConvo.otherUserId, messages.length]);

  /* STAY ON THE NEWEST MESSAGE WHILE THE CHAT LAYS OUT (audit 1122 #142, measured: a 131-message thread with no
     unread opened 214px short of the bottom, behind "Jump to latest", at 375 and 1440; a local build still stopped
     ~100px short with only the resize re-pin below). `openConvo`'s double-rAF `scrollToBottom()` is a SMOOTH scroll
     whose target is fixed when it starts, before the DealCard and the safety banner above the thread (and images inside
     it) have their height; the thread then shrinks or grows and the animation ends short of the bottom.
     - Landing: for LANDING_MS after a caught-up thread's first page arrives, every frame pins it to the bottom (an
       instant scroll also ends the stale smooth one), until the reader touches, wheels, clicks (a scrollbar drag) or presses a key.
     - Landing on a first unread message: the same hold, on that message (MNO-02). A short chat clamps to its bottom.
     - After that, while nearBottomRef says "parked at the bottom", every size change of the thread or of its content
       re-pins it (no scroll event fires for those). A reader scrolled up (more than 120px) is never pulled down. */
  const landingKeyRef = useRef<string | null>(null);
  const landingUntilRef = useRef(0);
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const convoKey = `${activeConvo.jobId}|${activeConvo.otherUserId}`;
    if (messages.length > 0 && landingKeyRef.current !== convoKey) {
      landingKeyRef.current = convoKey;
      landingUntilRef.current = performance.now() + LANDING_MS;
    }
    const landing = () => performance.now() < landingUntilRef.current;
    const pin = () => {
      if (landing() && initialFirstUnreadIdRef.current && initialUnreadCountRef.current > 0) toFirstUnread();
      else if (landing() || nearBottomRef.current) el.scrollTop = el.scrollHeight;
      rereadRef.current();
    };
    const stopLanding = () => { landingUntilRef.current = 0; };
    el.addEventListener("wheel", stopLanding, { passive: true });
    el.addEventListener("touchstart", stopLanding, { passive: true });
    el.addEventListener("keydown", stopLanding);
    el.addEventListener("pointerdown", stopLanding);
    let raf = 0;
    const frame = () => {
      if (!landing()) return;
      pin();
      raf = requestAnimationFrame(frame);
    };
    if (landing()) raf = requestAnimationFrame(frame);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(pin);
    ro?.observe(el);
    for (const child of Array.from(el.children)) ro?.observe(child);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      el.removeEventListener("wheel", stopLanding);
      el.removeEventListener("touchstart", stopLanding);
      el.removeEventListener("keydown", stopLanding);
      el.removeEventListener("pointerdown", stopLanding);
    };
  }, [activeConvo.jobId, activeConvo.otherUserId, messages.length]);

  // Reset the jump button whenever the conversation changes so a stale
  // "scrolled up" state from a previous thread doesn't bleed through.
  useEffect(() => {
    setShowJumpToBottom(false);
    setFirstUnreadOffscreen(false);
  }, [activeConvo.jobId, activeConvo.otherUserId]);

  // Re-anchor to the newest message when the keyboard opens. Tapping the
  // composer raises the keyboard, which adds `keyboardInset` of bottom
  // padding and shrinks the visible thread — without this the latest
  // messages slide up behind the keyboard. We only pull to the bottom if
  // the user was already parked near it (nearBottomRef); if they'd scrolled
  // up to read history, yanking them down would be hostile. We key on the
  // open transition only (>0) — on close the padding shrinks back and the
  // content is already in view.
  //
  // The scroll is re-applied EVERY FRAME until the padding animation has
  // settled, not once on a double-rAF. The wrapper that carries the
  // keyboard padding animates it (`transition-[padding] duration-150` in
  // ChatView), so the thread's height shrinks gradually. A single scroll
  // fired ~2 frames in landed while the container had not shrunk yet —
  // measured at 375x812 with a 291px keyboard: at +16ms the scroller's max
  // scrollTop was still 0, so `scrollTo` clamped to 0 and did nothing; by
  // +100ms the max was 161px and the position was still 0, leaving the
  // newest 161px of the thread — including the whole last message — parked
  // behind the keyboard with no indication it was there. Re-pinning across
  // the animation is what actually keeps the latest message visible.
  const prevKeyboardInsetRef = useRef(keyboardInset);
  useEffect(() => {
    const opened = prevKeyboardInsetRef.current === 0 && keyboardInset > 0;
    prevKeyboardInsetRef.current = keyboardInset;
    if (!opened || !nearBottomRef.current) return;
    let raf = 0;
    // Comfortably past the 150ms padding transition; short enough that a
    // user who starts scrolling right after the keyboard opens isn't fought
    // for long.
    const settleBy = performance.now() + 400;
    const pinToBottom = () => {
      const el = scrollContainerRef.current;
      // Assigning scrollTop (rather than scrollTo) clamps to the current
      // maximum, so this is a no-op on every frame where nothing moved.
      if (el) el.scrollTop = el.scrollHeight;
      if (performance.now() < settleBy) raf = requestAnimationFrame(pinToBottom);
    };
    raf = requestAnimationFrame(pinToBottom);
    return () => cancelAnimationFrame(raf);
  }, [keyboardInset]);

  // Keep the "typing…" row in view (Q2044, measured on prod 2026-11-04): the row is appended BELOW the newest
  // message, so a reader parked at the bottom never saw it; it rendered just under the fold. Same near-bottom
  // rule as the keyboard re-anchor: a reader scrolled up in history is never pulled down.
  useEffect(() => {
    if (!isOtherTyping || !nearBottomRef.current) return;
    const raf = requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(raf);
  }, [isOtherTyping]);

  return {
    scrollContainerRef,
    initialFirstUnreadIdRef,
    initialUnreadCountRef,
    showJumpToBottom,
    firstUnreadOffscreen,
    setThreadRef,
    pullDistance,
    refreshing,
    isPulling,
    canTrigger,
  };
}
