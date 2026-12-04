import { useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { fetchUnreadOrderTalkCount, ORDER_TALKS_UNREAD_EVENT } from "@/lib/declutter/orderTalkBadge";
import { ORDER_TALK_READ_EVENT } from "@/lib/declutter/orderTalkReadEvent";
import { onNotificationArrival } from "@/components/notificationPanel/notificationFeed";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications } from "@/components/notificationPanel/notificationStore";
import { stores } from "./navUnreadStore";
import { getFront, getFrontServer, subscribeFront } from "./useShopTalksInBadge";

/** ONE order chat read per user and per reason, shared by both navs (the shop chat badge's rule). */
interface SharedRead { bell: number | null; front: number; nudge: number; promise: Promise<number> }
const reads = new Map<string, SharedRead>();

function sharedOrderUnread(userId: string, bell: number | null, front: number, nudge: number): Promise<number> {
  const prev = reads.get(userId);
  if (prev && prev.front === front && prev.nudge === nudge && (prev.bell === bell || prev.bell === null || bell === null)) {
    if (prev.bell === null) prev.bell = bell;
    return prev.promise;
  }
  const promise = fetchUnreadOrderTalkCount();
  const entry: SharedRead = { bell, front, nudge, promise };
  reads.set(userId, entry);
  promise.catch(() => { if (reads.get(userId) === entry) reads.delete(userId); });
  return promise;
}

/**
 * One count per user of order chat events seen (a live order chat notice, or this member marking an order chat read).
 * Both navs share ONE listener per user (refs), so each event bumps the count once and makes ONE fresh read.
 */
const nudges = new Map<string, number>();
const nudgeListeners = new Set<() => void>();
const nudgeSubs = new Map<string, { refs: number; off: () => void }>();
function nudge(userId: string) {
  nudges.set(userId, (nudges.get(userId) ?? 0) + 1);
  for (const l of [...nudgeListeners]) l();
}
function holdNudges(userId: string): () => void {
  let sub = nudgeSubs.get(userId);
  if (!sub) {
    const offArrival = onNotificationArrival((note) => {
      if (typeof note.link === "string" && note.link.includes("order_talk=")) nudge(userId);
    });
    const onRead = () => nudge(userId);
    window.addEventListener(ORDER_TALK_READ_EVENT, onRead);
    sub = { refs: 0, off: () => { offArrival(); window.removeEventListener(ORDER_TALK_READ_EVENT, onRead); } };
    nudgeSubs.set(userId, sub);
  }
  sub.refs++;
  const held = sub;
  return () => {
    held.refs--;
    if (held.refs > 0) return;
    held.off();
    if (nudgeSubs.get(userId) === held) nudgeSubs.delete(userId);
  };
}
const subscribeNudges = (l: () => void) => { nudgeListeners.add(l); return () => { nudgeListeners.delete(l); }; };

/** Test-only reset. */
export function __resetOrderTalksBadgeReads() { reads.clear(); nudges.clear(); }

/**
 * DEC-464: unread Declutter order chats count in the Messages badge (the shared store's setOrderTalks), as they do in
 * Messages' Unread chip. Run by the two navs beside useShopTalksInBadge, after the page's own reads. Read again when
 * a new order chat notice arrives live (onNotificationArrival with an order_talk= link: those notices stay off the
 * bell, so the bell's count does not move for them), when this member marks an order chat read anywhere
 * (ORDER_TALK_READ_EVENT, e.g. the chat opened from /declutter?order_talk=), when the bell's count moves, and when the
 * app comes back to the front. Messages' own order chat read is taken straight from it (ORDER_TALKS_UNREAD_EVENT).
 * A failed read keeps what the badge had. No switch gate: a paid sale's chat carries on (row 62).
 */
export function useOrderTalksInBadge(user: User | null | undefined): void {
  const mayStart = useChromeReadsMayStart();
  const userId = user?.id;
  const on = !!userId && mayStart;
  const [n, setN] = useState(0);
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const bellTotal = bell.userId === userId ? bell.unreadTotal : null;
  const front = useSyncExternalStore(subscribeFront, getFront, getFrontServer);
  const nudgeCount = useSyncExternalStore(
    subscribeNudges,
    () => (userId ? nudges.get(userId) ?? 0 : 0),
    () => 0,
  );

  useEffect(() => {
    if (!on || !userId) return;
    return holdNudges(userId);
  }, [on, userId]);

  useEffect(() => {
    if (!on || !userId) return;
    const onMessages = (e: Event) => {
      const unread = (e as CustomEvent<{ unread?: unknown }>).detail?.unread;
      if (typeof unread !== "number") return;
      const prev = reads.get(userId);
      if (prev) prev.promise = Promise.resolve(unread);
      setN(unread);
    };
    window.addEventListener(ORDER_TALKS_UNREAD_EVENT, onMessages);
    return () => window.removeEventListener(ORDER_TALKS_UNREAD_EVENT, onMessages);
  }, [on, userId]);

  useEffect(() => {
    if (!on || !userId) return;
    let live = true;
    sharedOrderUnread(userId, bellTotal, front, nudgeCount).then((unread) => { if (live) setN(unread); }, () => {});
    return () => { live = false; };
  }, [on, userId, bellTotal, front, nudgeCount]);

  const shown = on ? n : 0;
  useEffect(() => {
    if (!userId) return;
    const s = stores.get(userId);
    if (s) {
      s.setOrderTalks?.(shown);
      return;
    }
    // The store opens in useNavUnreadCount's effect; if this ran first, set it once the store exists.
    const id = setTimeout(() => stores.get(userId)?.setOrderTalks?.(shown), 0);
    return () => clearTimeout(id);
  }, [userId, shown]);
}
