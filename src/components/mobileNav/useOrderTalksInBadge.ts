import { useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { fetchUnreadOrderTalkCount, ORDER_TALKS_UNREAD_EVENT } from "@/lib/declutter/orderTalkBadge";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications } from "@/components/notificationPanel/notificationStore";
import { stores } from "./navUnreadStore";
import { getFront, getFrontServer, subscribeFront } from "./useShopTalksInBadge";

/** ONE order chat read per user and per reason, shared by both navs (the shop chat badge's rule). */
interface SharedRead { bell: number | null; front: number; promise: Promise<number> }
const reads = new Map<string, SharedRead>();

function sharedOrderUnread(userId: string, bell: number | null, front: number): Promise<number> {
  const prev = reads.get(userId);
  if (prev && prev.front === front && (prev.bell === bell || prev.bell === null || bell === null)) {
    if (prev.bell === null) prev.bell = bell;
    return prev.promise;
  }
  const promise = fetchUnreadOrderTalkCount();
  const entry: SharedRead = { bell, front, promise };
  reads.set(userId, entry);
  promise.catch(() => { if (reads.get(userId) === entry) reads.delete(userId); });
  return promise;
}

/** Test-only reset. */
export function __resetOrderTalksBadgeReads() { reads.clear(); }

/**
 * DEC-464: unread Declutter order chats count in the Messages badge (the shared store's setOrderTalks), as they do in
 * Messages' Unread chip. Run by the two navs beside useShopTalksInBadge, after the page's own reads. Read again when
 * the bell's count moves (a new order chat message writes a notice), when the app comes back to the front, and taken
 * straight from Messages whenever its own order chat read answers (ORDER_TALKS_UNREAD_EVENT, so opening a chat clears
 * it at once). A failed read keeps what the badge had. No switch gate: a paid sale's chat carries on (row 62).
 */
export function useOrderTalksInBadge(user: User | null | undefined): void {
  const mayStart = useChromeReadsMayStart();
  const userId = user?.id;
  const on = !!userId && mayStart;
  const [n, setN] = useState(0);
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const bellTotal = bell.userId === userId ? bell.unreadTotal : null;
  const front = useSyncExternalStore(subscribeFront, getFront, getFrontServer);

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
    sharedOrderUnread(userId, bellTotal, front).then((unread) => { if (live) setN(unread); }, () => {});
    return () => { live = false; };
  }, [on, userId, bellTotal, front]);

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
