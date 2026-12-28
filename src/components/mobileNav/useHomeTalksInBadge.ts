import { useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { useFeature } from "@/hooks/useFeature";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { getNotificationServerSnapshot, getNotificationSnapshot, subscribeNotifications } from "@/components/notificationPanel/notificationStore";
import { loadModule } from "@/lib/loadModule";
import { HOME_TALKS_UNREAD_EVENT } from "@/lib/rentals/talkUnread";
import { getFront, getFrontServer, subscribeFront } from "./useShopTalksInBadge";
import { stores } from "./navUnreadStore";

/** Lazy: the Homes chat code stays off the first-paint path, and loads only for a member with Homes on. */
const homeTalkModule = () => loadModule(() => import("@/lib/rentals/talk"));

/**
 * HOM-22 (homes audit 12-27): unread Homes chats count in the Messages badge and the app-icon badge, the same chats
 * Messages' Unread chip counts (the shared store's setHomeTalks). Only for a member with the rentals switch, so nobody
 * else's page reads anything. One read is shared by both navs per user and reason (the bell's count, the
 * come-back-to-front count), and Messages hands over its own fresh count (HOME_TALKS_UNREAD_EVENT), so opening a chat
 * clears it at once. A failed read keeps what the badge had. The shape is useOrderTalksInBadge's.
 */
const reads = new Map<string, { key: string; promise: Promise<number> }>();

function sharedHomeUnread(userId: string, bell: number | null, front: number): Promise<number> {
  const key = `${bell ?? "-"}:${front}`;
  const prev = reads.get(userId);
  if (prev && prev.key === key) return prev.promise;
  const promise = (async () => {
    const m = await homeTalkModule();
    if (!m) throw new Error("home chat code unavailable");
    return (await m.fetchMyHomeTalks()).filter((r) => r.unread).length;
  })();
  const entry = { key, promise };
  reads.set(userId, entry);
  promise.catch(() => { if (reads.get(userId) === entry) reads.delete(userId); });
  return promise;
}

/** Test-only reset. Module state outlives a test file otherwise. */
export function __resetHomeTalksBadgeReads() { reads.clear(); }

export function useHomeTalksInBadge(user: User | null | undefined): void {
  const homesOn = useFeature("rentals");
  const mayStart = useChromeReadsMayStart();
  const userId = user?.id;
  const on = !!userId && homesOn && mayStart;
  const [n, setN] = useState(0);
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const bellTotal = bell.userId === userId ? bell.unreadTotal : null;
  const front = useSyncExternalStore(subscribeFront, getFront, getFrontServer);

  useEffect(() => {
    if (!on || !userId) return;
    const onMessages = (e: Event) => {
      const unread = (e as CustomEvent<{ unread?: unknown } | null>).detail?.unread;
      if (typeof unread !== "number") return;
      reads.set(userId, { key: `${bellTotal ?? "-"}:${front}`, promise: Promise.resolve(unread) });
      setN(unread);
    };
    window.addEventListener(HOME_TALKS_UNREAD_EVENT, onMessages);
    return () => window.removeEventListener(HOME_TALKS_UNREAD_EVENT, onMessages);
  }, [on, userId, bellTotal, front]);

  useEffect(() => {
    if (!on || !userId) return;
    let live = true;
    sharedHomeUnread(userId, bellTotal, front).then((unread) => { if (live) setN(unread); }, () => {});
    return () => { live = false; };
  }, [on, userId, bellTotal, front]);

  const shown = on ? n : 0;
  useEffect(() => {
    if (!userId) return;
    const s = stores.get(userId);
    if (s) {
      s.setHomeTalks?.(shown);
      return;
    }
    // The store opens in useNavUnreadCount's effect; if this ran first, set it once the store exists.
    const id = setTimeout(() => stores.get(userId)?.setHomeTalks?.(shown), 0);
    return () => clearTimeout(id);
  }, [userId, shown]);
}
