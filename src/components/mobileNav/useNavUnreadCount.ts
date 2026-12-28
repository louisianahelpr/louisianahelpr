import { report } from "@/lib/errorLogger";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { User } from "@supabase/supabase-js";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { subscribeUserRealtime } from "@/lib/userRealtimeBus";
import { getBlockedUserIds } from "@/lib/userBlocks";
import { ARCHIVE_CHANGED_EVENT } from "@/lib/archivedConversations";
import { unreadConversationCount, unreadRowsQuery } from "@/lib/unreadConversations";
import { setAppIconBadge } from "@/lib/appBadge";
import { readCachedUnread, writeCachedUnread } from "./mobileNavHelpers";
import {
  subscribeNotifications,
  getNotificationSnapshot,
  getNotificationServerSnapshot,
  bellUnreadCount,
} from "@/components/notificationPanel/notificationStore";
import { useNotificationFeed } from "@/components/notificationPanel/notificationFeed";
import { useChromeReadsMayStart } from "@/hooks/usePageReadsSettled";
import { stores, notifyUnreadWatchers, type UnreadListener, type UnreadStore } from "./navUnreadStore";

/**
 * Owns the Messages badge unread count for the bottom nav: the durable-cache
 * seeded state, the live count query, its realtime `messages` subscription + the
 * local archive-changed listener that recompute it, the native app-icon badge
 * mirror, and the best-effort mark-all-read action. Extracted verbatim from
 * MobileNav — hook call order, `useEffect` dep arrays and the query's error
 * handling are unchanged; the realtime binding moved onto the shared user bus.
 */

/**
 * ONE unread count per user, shared by every nav that shows it (Q103, the
 * Q53 treatment of useActivityBadgeCounts). MobileNav and DesktopSidebarNav
 * both mount on every page, and each ran its own copy of this query and its
 * own realtime channel: 24,549 `messages` requests from CI in 24 h. The store
 * is reference-counted; the last consumer out closes the channel.
 */
// `stores` lives in navUnreadStore.ts, so the top bar's Messages button reads it without this module.

function openStore(userId: string): UnreadStore {
  // S2-016: the badge is unread message threads plus unread shop chats; the cache holds the message part only.
  let shop = 0;
  let orders = 0; // DEC-464: unread Declutter order chats, filled by useOrderTalksInBadge
  let homes = 0; // HOM-22: unread Homes chats, filled by useHomeTalksInBadge
  const emit = () => {
    store.count = store.messages + shop + orders + homes;
    store.listeners.forEach((l) => l(store.count));
    notifyUnreadWatchers();
  };
  const seeded = readCachedUnread(userId);
  const store: UnreadStore = {
    count: seeded,
    messages: seeded,
    listeners: new Set(),
    publish: (n) => {
      store.messages = n;
      emit();
    },
    setShop: (n) => {
      if (n === shop) return;
      shop = n;
      emit();
    },
    setOrderTalks: (n) => {
      if (n === orders) return;
      orders = n;
      emit();
    },
    setHomeTalks: (n) => {
      if (n === homes) return;
      homes = n;
      emit();
    },
    close: () => {},
  };

  const loadCounts = async () => {
    // NOID-20 (lead 2026-10-31): the badge counts UNREAD CONVERSATIONS, the threads the inbox shows with at least one
    // unread message to you, read through the inbox's own rules (src/lib/unreadConversations.ts): its hide rules
    // (system rows, rows the server hid, blocked senders, Team rows through a block), its thread key and the local
    // archive (LH-54: archived threads are client-only, so they are dropped in JS).
    // getBlockedUserIds THROWS on a failed read rather than returning an
    // empty set, because an empty set reads as "nobody is blocked" and would
    // put blocked people back in the badge. Skip the update instead — a
    // slightly stale count is strictly better than surfacing blocked users.
    let blockedSet: Set<string>;
    try {
      blockedSet = await getBlockedUserIds(userId);
    } catch (err) {
      report(err, { severity: "warning", tags: { source: "useNavUnreadCount.unreadCount" } });
      return;
    }
    const { data, error } = await unreadRowsQuery(userId);
    // Only overwrite the seeded value on a successful response —
    // a failed query (offline, transient) must NOT zero the badge
    // and surprise the user. The cache stays the floor.
    if (error) return;
    const next = unreadConversationCount((data ?? []) as unknown as Parameters<typeof unreadConversationCount>[0], userId, blockedSet);
    store.publish(next);
    writeCachedUnread(userId, next);
  };

  loadCounts();

  // Every change to a message I receive recounts. The binding lives on the
  // shared per-user channel (src/lib/userRealtimeBus.ts, topic
  // `messages:inbound`), which the Messages page reads too, so an open inbox
  // no longer doubles the subscription (Q105).
  // A frozen unread badge is the single most misleading stale surface in
  // the app — it is the thing people check INSTEAD of opening Messages —
  // so recount the moment the channel is back.
  const unsubscribe = subscribeUserRealtime(userId, "messages:inbound", () => void loadCounts(), {
    onRecovered: () => void loadCounts(),
  });

  // Archiving/unarchiving a thread changes which unread messages the badge
  // should count, but it's a local action with no `messages` write — so the
  // realtime channel above never fires. Recompute on the archive event too
  // (LH-54).
  const onArchiveChanged = () => loadCounts();
  window.addEventListener(ARCHIVE_CHANGED_EVENT, onArchiveChanged);

  store.close = () => {
    unsubscribe();
    window.removeEventListener(ARCHIVE_CHANGED_EVENT, onArchiveChanged);
  };
  return store;
}

export function useNavUnreadCount(user: User | null | undefined) {
  // Seed the badge from the durable cache so a navigation/cold-start
  // without network still paints the last-known count on the first frame —
  // no flicker-to-0 while the live query resolves. The shared store's live
  // query overwrites this on success and also writes back to the cache so
  // the next session is up to date.
  const [unreadCount, setUnreadCount] = useState<number>(() => readCachedUnread(user?.id));
  // On a launch into Declutter, blocks, unread messages and the bell's feed start
  // after the page's own reads (the cached count above holds the badge until then;
  // no Declutter screen reads the block list on the client); the realtime bindings
  // open with their first load, so nothing that arrives in between is missed.
  const chromeReadsMayStart = useChromeReadsMayStart();

  useEffect(() => {
    if (!user || !chromeReadsMayStart) return;
    const userId = user.id;
    let store = stores.get(userId);
    if (!store) {
      store = openStore(userId);
      stores.set(userId, store);
      notifyUnreadWatchers();
    }
    const s = store;
    const listener: UnreadListener = (n) => setUnreadCount(n);
    s.listeners.add(listener);
    setUnreadCount(s.count);
    return () => {
      s.listeners.delete(listener);
      if (s.listeners.size === 0) {
        s.close();
        if (stores.get(userId) === s) stores.delete(userId);
        notifyUnreadWatchers();
      }
    };
  }, [user?.id, chromeReadsMayStart]);

  /** Set the count for every nav showing it (optimistic mark-all-read). */
  const setSharedCount = useCallback((n: number) => {
    const s = user ? stores.get(user.id) : undefined;
    if (s) s.publish(n);
    else setUnreadCount(n);
  }, [user]);

  // The bell's number, read from the SAME shared store every bell renders
  // (notificationStore / bellUnreadCount), never re-derived here. The feed
  // that fills that store (load + realtime) is bound HERE, so it runs on every
  // route for every signed-in user, not only where a bell is mounted (Q756:
  // a cold launch into /messages used to leave it unbound, and the icon never
  // followed a new notification off the dashboard). Only this user's number,
  // and only once the feed has answered: before that the store holds nothing
  // for us, and a messages-only number would overwrite the correct sum the
  // push just put on the icon. So leave the icon alone until then.
  useNotificationFeed(chromeReadsMayStart ? user?.id : null);
  const bell = useSyncExternalStore(subscribeNotifications, getNotificationSnapshot, getNotificationServerSnapshot);
  const bellCounted = !!user && bell.userId === user.id && (bell.listLoaded || bell.unreadTotal !== null);
  const notificationsUnread = bellCounted ? bellUnreadCount(bell) : null;

  // Mirror onto the native springboard (app-icon) badge. Owner decision
  // 2026-09-27 (N-006): the icon counts unread MESSAGES plus unread
  // NOTIFICATIONS, so it agrees with the Messages tab + bell the app shows.
  // No-op on web and best-effort on native (see setAppIconBadge). A
  // signed-out/guest user has nothing to badge, so force it to zero.
  useEffect(() => {
    if (user && notificationsUnread === null) return; // bell not counted yet: no partial badge
    void setAppIconBadge(user ? unreadCount + (notificationsUnread ?? 0) : 0); // N-006
  }, [user, unreadCount, notificationsUnread]);

  // Messages — best-effort mark-all-read. Optimistically zero the badge
  // (so the dot disappears in the same frame as the tap); on error the
  // realtime subscription will flip it back when the next live count
  // lands. Doesn't touch individual thread state — we run the same
  // update predicate the inbox uses.
  const markAllRead = useCallback(async () => {
    if (!user) return;
    // The message part only: mark-all-read never touches shop chats (S2-016).
    const prevCount = stores.get(user.id)?.messages ?? unreadCount;
    setSharedCount(0);
    writeCachedUnread(user.id, 0);
    const { error } = await supabase
      .from("messages")
      .update({ read: true })
      .eq("receiver_id", user.id)
      .eq("read", false);
    if (error) {
      // Roll the badge back so the user sees the unread state honestly.
      setSharedCount(prevCount);
      writeCachedUnread(user.id, prevCount);
      toast.error("Couldn’t mark messages read. Try again.");
      return;
    }
    // Keep the bell in sync with the messages badge: each chat message also
    // spawned a type='message' notifications row, so clear those too or the
    // bell would keep counting messages the user just marked read.
    // This never ran — `void <builder>` discards the thenable without
    // calling then(), so the request was never sent while the UI toasted
    // "All messages marked read."
    void supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", user.id)
      .eq("type", "message")
      .eq("read", false)
      .then(({ error }) => {
        if (error) report(error, { tags: { source: "useNavUnreadCount.clearMessageNotifs" } });
      });
  }, [user, unreadCount, setSharedCount]);

  return { unreadCount, markAllRead };
}
