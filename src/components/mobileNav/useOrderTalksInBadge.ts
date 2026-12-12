import { useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications } from "@/components/notificationPanel/notificationStore";
import { ORDER_TALKS_UNREAD_EVENT, unreadOrderTalks } from "@/lib/declutter/orderTalkUnread";
import { getFront, getFrontServer, subscribeFront } from "./useShopTalksInBadge";
import { stores } from "./navUnreadStore";
import { loadModule } from "@/lib/loadModule";

/** Lazy: the order chat code stays off the first-paint path. */
const orderTalkModule = () => loadModule(() => import("@/lib/declutter/orderTalk"));

/**
 * DEC-464 (Declutter audit 12-03): unread Declutter order chats count in the Messages badge and the app-icon badge,
 * the same chats Messages' Unread chip already counts (the shared store's setOrderTalks; useNavUnreadCount fills the
 * message part). Run by both navs next to useShopTalksInBadge, so one read is shared per user and reason (the bell's
 * count, the come-back-to-front count). Read again when the bell's count moves (a new chat message also writes a
 * notice), when the app comes back to the front, and taken straight from Messages whenever its own order chat read
 * answers (ORDER_TALKS_UNREAD_EVENT), and read again when a chat is opened and marked read (the same event, bare).
 * No React Query here: the navs mount in places without a query client. A failed read keeps what the badge had.
 */
const reads = new Map<string, { key: string; promise: Promise<number> }>();

function sharedOrderUnread(userId: string, bell: number | null, front: number, force: boolean): Promise<number> {
  const key = `${bell ?? "-"}:${front}`;
  const prev = reads.get(userId);
  if (!force && prev && prev.key === key) return prev.promise;
  // The module alone, then the read (no read inside Vite's import() wrapper; null while a recovery reload runs).
  const promise = (async () => {
    const m = await orderTalkModule();
    if (!m) throw new Error("order chat code unavailable");
    return unreadOrderTalks(await m.fetchMyOrderTalks()).length;
  })();
  const entry = { key, promise };
  reads.set(userId, entry);
  promise.catch(() => { if (reads.get(userId) === entry) reads.delete(userId); });
  return promise;
}

/** Test-only reset. Module state outlives a test file otherwise. */
export function __resetOrderTalksBadgeReads() { reads.clear(); }

export function useOrderTalksInBadge(user: User | null | undefined): void {
  const mayStart = useChromeReadsMayStart();
  const userId = user?.id;
  const on = !!userId && mayStart;
  const [n, setN] = useState(0);
  const [again, setAgain] = useState(0);
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const bellTotal = bell.userId === userId ? bell.unreadTotal : null;
  const front = useSyncExternalStore(subscribeFront, getFront, getFrontServer);

  useEffect(() => {
    if (!on || !userId) return;
    const onChat = (e: Event) => {
      const unread = (e as CustomEvent<{ unread?: unknown } | null>).detail?.unread;
      if (typeof unread === "number") {
        reads.set(userId, { key: `${bellTotal ?? "-"}:${front}`, promise: Promise.resolve(unread) });
        setN(unread);
      } else {
        reads.delete(userId);
        setAgain((x) => x + 1);
      }
    };
    window.addEventListener(ORDER_TALKS_UNREAD_EVENT, onChat);
    return () => window.removeEventListener(ORDER_TALKS_UNREAD_EVENT, onChat);
  }, [on, userId, bellTotal, front]);

  useEffect(() => {
    if (!on || !userId) return;
    let live = true;
    sharedOrderUnread(userId, bellTotal, front, false).then((unread) => { if (live) setN(unread); }, () => {});
    return () => { live = false; };
  }, [on, userId, bellTotal, front, again]);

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
