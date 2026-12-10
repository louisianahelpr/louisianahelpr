import { useEffect } from "react";
import { focusManager, onlineManager } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subscribeUserRealtime } from "@/lib/userRealtimeBus";
import { report } from "@/lib/errorLogger";
import { raceVisibleDeadline } from "@/lib/visibleDeadline";
import type { Notification } from "./types";
import {
  getNotificationSnapshot,
  setNotificationUser,
  setNotifications,
  setUnreadTotal,
  markNotificationsLoaded,
} from "./notificationStore";

/**
 * THE BELL'S FEED, BOUND FOR EVERY SIGNED-IN USER ON EVERY ROUTE (Q756).
 *
 * The load (recency page + unread page + head count) and the realtime
 * `notifications` INSERT binding used to live inside `<NotificationPanel />`.
 * On a phone only DashboardTitleBar mounts a bell, so a cold launch into any
 * other page (a push tap into /messages) left the store unbound, and leaving
 * the dashboard froze it: the app-icon badge (useNavUnreadCount, N-006) could
 * not follow the bell. The feed is now opened by `useNotificationFeed`, which
 * useNavUnreadCount calls, and MobileNav runs that hook on every route before
 * any early return. The panel only renders the store and offers pull-to-refresh.
 *
 * One feed per user, reference-counted (MobileNav + DesktopSidebarNav both
 * mount it): exactly one `notifications:insert` binding however many bells or
 * navs are on screen.
 */

const LOAD_TIMEOUT_MS = 15_000;
// Visible time only: a phone put away mid-load is not a stalled load
// (src/lib/visibleDeadline.ts).
const withLoadTimeout = <T,>(pending: PromiseLike<T>): Promise<T> =>
  raceVisibleDeadline(pending, LOAD_TIMEOUT_MS, `notifications load timed out after ${LOAD_TIMEOUT_MS}ms`);

let inFlight: { userId: string; promise: Promise<void> } | null = null;

/**
 * Load the bell's list and its true unread total into the shared store for
 * `userId`. THROWS on a failed list load (the panel turns that into its error
 * card; the feed reports it). A failed head count leaves `unreadTotal` null so
 * the bell falls back to the page, never to a number invented from an error.
 * Concurrent calls for the same user share one request.
 */
export const loadNotificationFeed = (userId: string): Promise<void> => {
  if (inFlight?.userId === userId) return inFlight.promise;
  // The stamp says "the store holds this user's list as of now": only a load
  // that actually filled the bound user's store sets it, and a failure clears
  // it, so a later mount never reuses a load that failed or went nowhere
  // (lh-silent-failure review of Q1183).
  const promise = loadOnce(userId).then(() => {
    lastLoaded = listHeldFor(userId) ? { userId, at: Date.now() } : null;
  }, (e: unknown) => {
    lastLoaded = null;
    throw e;
  }).finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  inFlight = { userId, promise };
  return promise;
};

let lastLoaded: { userId: string; at: number } | null = null;

/**
 * The feed as of at most `maxAgeMs` ago: joins a load in flight, reuses one
 * that just succeeded, otherwise loads. The panel's mount and the feed's own
 * first load both fire 800 ms after the page mounts; the panel reaches here
 * after its session read, often just AFTER the feed's request finished, so
 * joining only an in-flight load still sent the list twice (Q1183). A forced
 * refresh (pull-to-refresh, Try again) calls loadNotificationFeed directly.
 */
export const ensureFreshNotificationFeed = (userId: string, maxAgeMs = 5_000): Promise<void> => {
  if (inFlight?.userId === userId) return inFlight.promise;
  if (lastLoaded?.userId === userId && Date.now() - lastLoaded.at < maxAgeMs && listHeldFor(userId)) return Promise.resolve();
  return loadNotificationFeed(userId);
};

/** Tests only: forget a load left in flight by a previous test's fake clock. */
export const __resetNotificationFeedLoad = () => { inFlight = null; badgeInFlight = null; lastLoaded = null; };

/* Bumped by forgetNotificationFeed: a load that started before it never writes after it. */
let feedEpoch = 0;

/**
 * Drop the bell's list and every load in flight, so the next open reads afresh. The admin Messages preview's
 * "Job notices" stage (Q2664) calls it as it opens and as it closes: its panel is fed sample notices through the
 * preview backend, and neither those nor the admin's real list may be left in the shared store for the other.
 */
export const forgetNotificationFeed = () => {
  feedEpoch += 1;
  inFlight = null;
  badgeInFlight = null;
  lastLoaded = null;
  setNotificationUser(null);
};

const stillBound = (userId: string) => getNotificationSnapshot().userId === userId;
/** The store is bound to `userId` and holds a loaded list (not one emptied by a sign-out or user switch). */
const listHeldFor = (userId: string) => {
  const snap = getNotificationSnapshot();
  return snap.userId === userId && snap.listLoaded;
};

/* The unread page. `count: "exact"` rides on this read (Content-Range), so
   the badge's total needs no third request (Q104 budget, release gate
   2026-11-01). Shared by the badge load and the full list load. */
/* JOB-544: a chat message is counted once, by Messages (unread threads). Its type 'message' notice (and the
   'Unread message' reminder) stays off the bell's list and count, or one message showed as 2 on the Inbox icon,
   the app badge and the Declutter bell.
   A job status row (is_system, written by insert_job_status_system_message) also lands as type 'message', but
   titled 'Job update' (notify_message_recipient, 20261207173929). Messages leaves system rows out of its count,
   so those stay on the bell (owner rule: the bell stays, never trim Helpr reminders). */
export const BELL_SKIPS_TYPE = "message";
const BELL_KEEPS_MESSAGE_TITLE = "Job update";
/** PostgREST filter: every row except a real chat-message notice. */
const BELL_ROWS_FILTER = `type.neq.${BELL_SKIPS_TYPE},title.eq."${BELL_KEEPS_MESSAGE_TITLE}"`;
/** True for a chat-message notice that Messages counts instead of the bell. */
const bellSkips = (n: Pick<Notification, "type" | "title">): boolean =>
  n.type === BELL_SKIPS_TYPE && n.title !== BELL_KEEPS_MESSAGE_TITLE;

const unreadPage = (userId: string) =>
  supabase
    .from("notifications")
    .select("*", { count: "exact" })
    .eq("user_id", userId)
    .or(BELL_ROWS_FILTER)
    .eq("read", false)
    .order("created_at", { ascending: false })
    .limit(50);

/** Merge pages, dedupe by id (the later page wins), newest first. */
const mergeRows = (...pages: (readonly Notification[] | null | undefined)[]): Notification[] =>
  [...new Map(pages.flatMap((p) => p ?? []).map((n) => [n.id, n])).values()].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

const applyUnreadCount = (count: number | null | undefined) => {
  // Counted, not paged: the list is a page, the badge is a fact. The count
  // comes back with the unread read (every unread row, not the 50 it
  // returns). No count leaves unreadTotal null and the UI falls back to the
  // page-derived count.
  if (typeof count === "number") setUnreadTotal(count);
};

const loadOnce = async (userId: string) => {
  const epoch = feedEpoch;
  // No-op while the same person stays signed in; clears everything the
  // moment the id changes.
  setNotificationUser(userId);
  /* TWO SELECTS, NOT ONE: the recency page ("All") can miss every unread row
     (measured 2026-09-11: 10 unread ranked 53rd-62nd), so a second
     unread-scoped select guarantees they are present whenever there are at
     most 50. Merge, dedupe by id, re-sort. */
  const [recent, unread] = await withLoadTimeout(Promise.all([
    supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .or(BELL_ROWS_FILTER)
      .order("created_at", { ascending: false })
      .limit(50),
    unreadPage(userId),
  ]));
  // Either failing is a failed load: a recency page without its unread rows
  // is the defect above, and unread rows without the page is not a list.
  const error = recent.error ?? unread.error;
  if (error) throw error;
  // Signed out or switched account while the request was out: these rows
  // belong to nobody on screen now. Nor do rows read before the feed was forgotten.
  if (!stillBound(userId) || epoch !== feedEpoch) return;
  setNotifications(mergeRows(recent.data as Notification[] | null, unread.data as Notification[] | null));
  markNotificationsLoaded();
  applyUnreadCount(unread.count);
};

/* THE BADGE LOAD (Q104, lead decision 2026-11-02, option b). A page load with
   the panel shut needs the unread count and nothing else, so the feed reads
   only the unread page (rows + exact count). The recency page ("All") is read
   by loadNotificationFeed when the panel is about to open: hover, focus or a
   touch on the bell (prefetchNotificationList), or the open itself. This load
   never marks the list loaded, so the panel's All view waits for the real
   list instead of showing the unread rows as if they were everything. */
let badgeInFlight: { userId: string; promise: Promise<void> } | null = null;

const loadBadgeOnce = async (userId: string) => {
  const epoch = feedEpoch;
  setNotificationUser(userId);
  const unread = await withLoadTimeout(unreadPage(userId));
  if (unread.error) throw unread.error;
  if (!stillBound(userId) || epoch !== feedEpoch) return;
  // Merged into what the store holds (a realtime arrival, or a full list
  // loaded meanwhile), never replacing it.
  setNotifications((prev) => mergeRows(prev, unread.data as Notification[] | null));
  applyUnreadCount(unread.count);
};

/**
 * Keep the bell's NUMBER current for `userId`: once the full list is held,
 * a refresh reloads the list (it carries the unread page); before that only
 * the unread page is read. Joins a full load already in flight.
 */
const loadBadgeFeed = (userId: string): Promise<void> => {
  if (listHeldFor(userId)) return loadNotificationFeed(userId);
  if (inFlight?.userId === userId) return inFlight.promise;
  if (badgeInFlight?.userId === userId) return badgeInFlight.promise;
  const promise = loadBadgeOnce(userId).finally(() => {
    if (badgeInFlight?.promise === promise) badgeInFlight = null;
  });
  badgeInFlight = { userId, promise };
  return promise;
};

/** The bell's "about to open" events (pointerenter, focus, touchstart): spread on both bells' triggers. */
export const prefetchOnIntent = {
  onPointerEnter: () => prefetchNotificationList(),
  onFocus: () => prefetchNotificationList(),
  onTouchStart: () => prefetchNotificationList(),
};

/** How long a loaded list is reused when the panel opens; realtime keeps it live meanwhile. */
export const LIST_REUSE_MS = 60_000;

/**
 * Start the full list for the bell's bound user BEFORE the panel opens
 * (pointerenter, focus, touchstart on the bell), so a tap opens onto the
 * list, not a spinner. Reuses a fresh list and joins a load in flight. A
 * failure here is not lost: it leaves no stamp, so the open loads again and
 * shows the panel's own error card.
 */
export const prefetchNotificationList = () => {
  const userId = getNotificationSnapshot().userId;
  if (!userId) return;
  ensureFreshNotificationFeed(userId, LIST_REUSE_MS).catch((err: unknown) => {
    // Reported, not shown: nobody opened anything yet; the open retries.
    report(err, { severity: "warning", tags: { source: "notificationFeed.prefetch" } });
  });
};

/** Side effects a mounted bell adds to a live arrival (chime, local push). */
type ArrivalListener = (n: Notification) => void;
const arrivalListeners = new Set<ArrivalListener>();
export const onNotificationArrival = (l: ArrivalListener) => {
  arrivalListeners.add(l);
  return () => { arrivalListeners.delete(l); };
};

/**
 * Result of the reload a realtime reconnect triggers: `null` = it worked,
 * otherwise the error. A mounted panel listens so a failed reconnect reload
 * shows its error card/toast and a good one clears a stale error card, as
 * they did when the panel owned the channel.
 */
type RecoveryListener = (err: unknown) => void;
const recoveryListeners = new Set<RecoveryListener>();
export const onFeedRecoveryLoad = (l: RecoveryListener) => {
  recoveryListeners.add(l);
  return () => { recoveryListeners.delete(l); };
};

/** The same notice again: what the bell shows (type, title, message, link) matches, under a new id. */
const sameNotice = (a: Notification, b: Notification) =>
  a.id !== b.id && a.type === b.type && a.title === b.title && a.message === b.message && a.link === b.link;

type Feed = { refs: number; close: () => void };
const feeds = new Map<string, Feed>();

const INITIAL_LOAD_DELAY_MS = 800;
/** DEC-459: how long a burst of read flips outside the loaded page waits before one count re-read. */
export const UPDATE_RECOUNT_MS = 400;

function openFeed(userId: string): Feed {
  setNotificationUser(userId);
  // Whether the newest load of this feed failed. A failed load used to wait
  // for a realtime reconnect or a pull-to-refresh: with the channel still up,
  // a bell whose one load timed out ("notifications load timed out after
  // 15000ms", Sentry, iOS web) stayed empty for the rest of the visit. Now it
  // loads again when the person comes back to the app or the network returns
  // (TanStack's focusManager / onlineManager: the browser events on the web,
  // Capacitor's appStateChange / Network on native, src/lib/appLifecycle.ts).
  let lastLoadFailed = false;
  // Ids of chat-message notices already announced (chime, vibrate, local notice) on this feed.
  const announcedSkips = new Set<string>();
  // DEC-459: when the newest load of this feed worked. A notice the server deleted (trg_*_drop_notices) sends no
  // event the bell can hear, so coming back to the app after LIST_REUSE_MS re-reads the count.
  let lastLoadedAt = 0;
  const load = (read: (id: string) => Promise<void> = loadBadgeFeed) =>
    read(userId).then(
      () => { lastLoadFailed = false; lastLoadedAt = Date.now(); },
      (err) => {
        lastLoadFailed = true;
        report(err, { tags: { source: "notificationFeed.load" } });
      },
    );
  const reloadIfFailed = () => {
    if (!focusManager.isFocused() || !onlineManager.isOnline()) return;
    if (lastLoadFailed || (lastLoadedAt > 0 && Date.now() - lastLoadedAt >= LIST_REUSE_MS)) void load();
  };
  const unsubscribeFocus = focusManager.subscribe((focused) => { if (focused) reloadIfFailed(); });
  const unsubscribeOnline = onlineManager.subscribe((online) => { if (online) reloadIfFailed(); });
  // Deferred so the first paint is not competing with it. Only the badge's
  // unread page: the All list waits for the panel (Q104). A bell on the page
  // may have loaded the list already (a launch into Declutter opens this feed
  // late), so a fresh list is reused.
  const timer = setTimeout(
    () => void load((id) => (listHeldFor(id) ? ensureFreshNotificationFeed(id) : loadBadgeFeed(id))),
    INITIAL_LOAD_DELAY_MS,
  );
  // The binding (notifications INSERT, user_id=eq.<me>) lives on the ONE
  // shared per-user channel (src/lib/userRealtimeBus.ts, Q105).
  const unsubscribe = subscribeUserRealtime(
    userId,
    "notifications:insert",
    (payload) => {
      if (!stillBound(userId)) return;
      const n = payload.new as Notification;
      // JOB-544: a chat-message notice still chimes, but Messages counts it, not the bell. A row delivered
      // twice (racing the first fetch) chimes once.
      if (bellSkips(n)) {
        if (announcedSkips.has(n.id)) return;
        announcedSkips.add(n.id);
        for (const l of [...arrivalListeners]) l(n);
        return;
      }
      let added = false;
      let repeatOfEarlier = false;
      // A realtime INSERT can race the initial fetch (both carry the row), so
      // dedupe on id; the total moves inside the dedupe branch so a row that
      // arrives twice counts once.
      setNotifications((prev) => {
        if (prev.some((x) => x.id === n.id)) return prev;
        added = true;
        repeatOfEarlier = prev.some((x) => sameNotice(x, n));
        return [n, ...prev];
      });
      if (!added) return;
      if (!n.read) setUnreadTotal((t) => (t === null ? t : t + 1));
      for (const l of [...arrivalListeners]) l(n);
      // JOB-423: a repeat reminder (sweep_backout_notice_reminders) deletes its earlier identical rows on the server.
      // This binding hears INSERTs only, so re-read the server's rows and count rather than keep showing them.
      if (repeatOfEarlier) {
        void loadBadgeFeed(userId).catch((err: unknown) =>
          report(err, { severity: "warning", tags: { source: "notificationFeed.repeatReload" } }));
      }
    },
    {
      // This channel is the bell's only live feed. A drop leaves the badge
      // frozen on a count that is no longer true, so re-read the list rather
      // than resuming from whatever arrives next.
      onRecovered: () =>
        void loadBadgeFeed(userId).then(
          () => {
            lastLoadFailed = false;
            for (const l of [...recoveryListeners]) l(null);
          },
          (err) => {
            lastLoadFailed = true;
            // A mounted panel turns this into its error card / toast (and
            // reports it); with no panel, the feed reports it itself.
            if (recoveryListeners.size === 0) report(err, { tags: { source: "notificationFeed.load" } });
            for (const l of [...recoveryListeners]) l(err);
          },
        ),
    },
  );
  // DEC-459: a notice the server marked read (declutter_retire_ref_notices) lowers the count now, not at the next
  // reload. A row read here first (the bell's own mark) is already read in the store, so it is not counted twice.
  let recount: ReturnType<typeof setTimeout> | undefined;
  const unsubscribeUpdate = subscribeUserRealtime(userId, "notifications:update", (payload) => {
    if (!stillBound(userId)) return;
    const n = payload.new as Partial<Notification> | null;
    if (!n?.id || typeof n.read !== "boolean") return;
    const read = n.read;
    let delta = 0;
    let missing = false;
    setNotifications((prev) => {
      const i = prev.findIndex((x) => x.id === n.id);
      if (i < 0) { missing = true; return prev; }
      if (prev[i].read === read) return prev;
      delta = read ? -1 : 1;
      const next = [...prev];
      next[i] = { ...prev[i], read };
      return next;
    });
    if (delta !== 0) setUnreadTotal((t) => (t === null ? t : Math.max(0, t + delta)));
    // A notice past the loaded page turned read: the store cannot tell if it was counted, so the count is read
    // again (once for a burst of them). Chat-message notices never count on the bell, so they skip this.
    if (missing && read && !(n.type !== undefined && n.title !== undefined && bellSkips({ type: n.type, title: n.title }))) {
      clearTimeout(recount);
      recount = setTimeout(() => void load(), UPDATE_RECOUNT_MS);
    }
  });
  return {
    refs: 0,
    close: () => {
      clearTimeout(timer);
      clearTimeout(recount);
      unsubscribe();
      unsubscribeUpdate();
      unsubscribeFocus();
      unsubscribeOnline();
      // Last consumer out = signed out (or the app unmounted): drop this
      // person's list and count so the next account cannot inherit them.
      if (stillBound(userId)) setNotificationUser(null);
    },
  };
}

/**
 * Keep the bell's store loaded and live for `userId`. Called by
 * useNavUnreadCount, which MobileNav runs on every route; safe to call from
 * any number of components (one feed per user).
 */
export function useNotificationFeed(userId: string | null | undefined) {
  useEffect(() => {
    if (!userId) return;
    let feed = feeds.get(userId);
    if (!feed) {
      feed = openFeed(userId);
      feeds.set(userId, feed);
    }
    const f = feed;
    f.refs += 1;
    return () => {
      f.refs -= 1;
      if (f.refs === 0) {
        f.close();
        if (feeds.get(userId) === f) feeds.delete(userId);
      }
    };
  }, [userId]);
}
