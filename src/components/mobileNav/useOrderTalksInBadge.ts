import { useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications, unreadNoticeSince } from "@/components/notificationPanel/notificationStore";
import { ORDER_TALKS_UNREAD_EVENT, unreadOrderTalks } from "@/lib/declutter/orderTalkUnread";
import { getFront, getFrontServer, subscribeFront } from "./useShopTalksInBadge";
import type { OrderTalkListRow } from "@/lib/declutter/orderTalk";
import { stores } from "./navUnreadStore";
import { dropFirstRows, offerFirstRows, takeFirstRows } from "@/lib/firstRowsHandoff";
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
interface SharedRead { bell: number | null; front: number; at: number; promise: Promise<number> }
const reads = new Map<string, SharedRead>();

function sharedOrderUnread(userId: string, bell: number | null, front: number, force: boolean): Promise<number> {
  const prev = reads.get(userId);
  // A read started before the bell had counted (null) also answers the bell's first count: on every signed-in page the
  // bell counts about a second later, and that used to read the whole chat list a second time (useShopTalksInBadge's rule).
  // Not when that count brings an unread notice newer than the read: its message may have landed just after it.
  if (!force && prev && prev.front === front && (prev.bell === bell || prev.bell === null || bell === null)
    && !(prev.bell === null && bell !== null && unreadNoticeSince(prev.at))) {
    if (prev.bell === null) prev.bell = bell;
    return prev.promise;
  }
  // The module alone, then the read (no read inside Vite's import() wrapper; null while a recovery reload runs).
  // Messages may be reading the same list already. Only for the badge's first read: a later one has a reason (a new
  // notice, back to the front) that rows from before it would miss.
  const first = prev || force ? null : takeFirstRows<OrderTalkListRow[]>("order", "badge", userId);
  const promise = (async () => {
    const m = await orderTalkModule();
    if (!m) throw new Error("order chat code unavailable");
    return unreadOrderTalks(await (first ?? offerFirstRows("order", "badge", userId, m.fetchMyOrderTalks()))).length;
  })();
  const entry: SharedRead = { bell, front, at: Date.now(), promise };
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
        reads.set(userId, { bell: bellTotal, front, at: Date.now(), promise: Promise.resolve(unread) });
        setN(unread);
      } else {
        reads.delete(userId);
        dropFirstRows("order");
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
