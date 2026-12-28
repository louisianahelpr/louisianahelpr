import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { NavigateFunction } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { ARCHIVE_CHANGED_EVENT, isArchived } from "@/lib/archivedConversations";
import { CLEARED_CHANGED_EVENT, clearedBefore } from "@/lib/clearedConversations";
import {
  deriveJobSystemEvents,
  deriveMoneyEvents,
  type JobCharge,
  type PaidTip,
  type JobSystemEvent,
  type JobTimestamps,
} from "@/lib/jobSystemEvents";
import type { Conversation, Message } from "@/components/messages/types";
import { patchThreadForAnnouncement } from "@/components/messages/jobStatusAnnouncement";
import { chatOpenPath, CHAT_PAGE_SIZE, THREAD_OPEN_STATE } from "./constants";
import {
  buildDeepLinkPlaceholder,
  fetchConversations,
} from "./messagesData/loadConversations";
import { createSendHandlers } from "./messagesData/sendHandlers";
import { FIRST_LINK } from "./useMessagesDeepLink";
import { applyUnsentChange, dropUnsentChats, interruptedSends, onlyUnsentWith, onUnsentChange, withUnsent, withUnsentMessages } from "./messagesData/unsent";
import { fetchCounterpartyDeleted, flipToDeletedAccountThread, threadPairFilter } from "@/lib/deletedCounterparty";
import { isTeamThreadKey, normalizeMessageRow, teamThreadKey, teamUserIdFromKey } from "@/lib/teamThread";
import { buildTeamThreadPlaceholder } from "./messagesData/loadConversations";
import { loadModule } from "@/lib/loadModule";
import { fetchDeepLinkPerson, newestThreadWith, type DeepLinkPerson } from "./messagesData/personOnlyLink";
import { readJobGiftCards, readJobTips } from "./messagesData/threadMoneyReads";

/** No jobs (one shared set, so nothing re-reads for it). */
const NO_JOBS: ReadonlySet<string> = new Set();
const userBlocks = () => loadModule(() => import("@/lib/userBlocks"));
/** Stable empty list so a cold cache doesn't hand consumers a new array
    identity on every render (which would defeat the memoized rows). */
const NO_CONVERSATIONS: Conversation[] = [];

/**
 * One open thread's rows. A job thread is one job and one pair of people; a
 * "Louisiana Helpr Team" thread is every row of that user's team thread,
 * whichever staff member wrote it (src/lib/teamThread.ts). The callers add the
 * flagged-hidden mirror, ordering and paging.
 */
function threadRows(uid: string, convo: Pick<Conversation, "jobId" | "otherUserId">) {
  const base = supabase.from("messages").select("*");
  const teamUser = teamUserIdFromKey(convo.jobId);
  if (teamUser !== null) return base.is("job_id", null).eq("team_thread_user_id", teamUser);
  const pair = base.eq("job_id", convo.jobId).or(threadPairFilter(uid, convo.otherUserId));
  // "Delete for me" (20261120201223): only what came after the member cleared this thread.
  const cleared = clearedBefore(uid, convo.jobId, convo.otherUserId);
  return cleared ? pair.gt("created_at", cleared) : pair;
}

/** The same chat: one job and one other person (a team thread is one thread whichever staff member is on it). */
const isSameThread = (a: Pick<Conversation, "jobId" | "otherUserId"> | null, b: Pick<Conversation, "jobId" | "otherUserId">): boolean =>
  !!a && a.jobId === b.jobId && (isTeamThreadKey(a.jobId) || a.otherUserId === b.otherUserId);

/** The notification link fragment that names this thread (for clearing it). */
const threadLinkFragment = (jobId: string): string => {
  const teamUser = teamUserIdFromKey(jobId);
  return teamUser !== null ? `teamThread=${teamUser}` : `jobId=${jobId}`;
};

/**
 * The Messages page data layer — owns the inbox conversations, the active
 * thread, its messages + derived system events, and all the fetch / send /
 * pagination handlers. Extracted verbatim from Messages.tsx: the Supabase
 * queries (including the exact `.or()` thread filters), the optimistic-send
 * reconciliation, the deep-link placeholder logic, and every "why" comment
 * are preserved unchanged.
 *
 * The inbox loader (`loadConversations`) and the outbound-send slice
 * (`sendMessage` / `retryMessage` / `dispatchMessage` /
 * `patchConversationForMessage`) live in the co-located `messagesData/`
 * folder as factories this hook wires with the state it owns; their bodies
 * are byte-identical moves. The thread-fetch handlers (`openConvo`,
 * `refreshActiveThread`, `loadOlderMessages`) stay inline here because they
 * are woven into the hook's `useCallback` / state directly.
 *
 * The orchestrator still owns the shared primitives this hook can't create
 * for itself — `userId`, the cached auth user, the deep-link params, the
 * navigator, `scrollToBottom`, and the refs the realtime handlers read
 * (`activeConvoRef`, `chatContainerRef`, `bottomRef`) — and passes them in.
 * State the hook fully owns (activeConvo, messages, pagination flags) is
 * returned so the page can wire it into the render and into the realtime /
 * mute hooks.
 *
 * The INBOX is React Query, not `useState`. It used to be the one main screen
 * still holding its list in local state with `loading` initialised to `true`,
 * so every navigation to /messages remounted the hook, blanked the list, and
 * refetched 200 rows + five RPCs from scratch — the visible "jumps/loads every
 * time I go on it". Now `queryKeys.messages.conversations(uid)` backs it:
 * re-entering the tab paints the cached inbox on the first frame and
 * revalidates behind it, matching Dashboard / My Jobs / Activity.
 *
 * `setConversations` is kept as a `useState`-shaped setter so every existing
 * caller (archive, batch-archive, block, mute toggles, the optimistic
 * mark-as-read, the realtime single-row patch) is unchanged — it just writes
 * through `queryClient.setQueryData` instead of component state, which is what
 * makes those optimistic edits survive the navigation too.
 */
/**
 * How long the inbox waits for an authenticated user id before it stops
 * rendering a skeleton and shows the retryable error state instead. The
 * conversations query is `enabled: !!resolvedUserId`, and a disabled React
 * Query reports `isPending` forever — without this bound, a session that
 * fails to rehydrate on resume leaves the inbox loading for good.
 */
const IDENTITY_GRACE_MS = 8000;

export function useMessagesData({
  userId,
  cachedUser,
  deepLinkJobId,
  deepLinkUserId,
  deepLinkTeamUserId = null,
  linkTurn = FIRST_LINK,
  navigate,
  scrollToBottom,
  activeConvoRef,
  chatContainerRef,
}: {
  userId: string | null;
  cachedUser:
    | { id?: string; user_metadata?: { full_name?: string } }
    | null
    | undefined;
  deepLinkJobId: string | null;
  deepLinkUserId: string | null;
  /** `?teamThread=<user>`: open that user's "Louisiana Helpr Team" thread. */
  deepLinkTeamUserId?: string | null;
  /** Which arrival those three belong to (useLinkTurn): a new one is a newly tapped link, opened once. */
  linkTurn?: string;
  navigate: NavigateFunction;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  activeConvoRef: MutableRefObject<Conversation | null>;
  chatContainerRef: MutableRefObject<HTMLDivElement | null>;
}) {
  const queryClient = useQueryClient();
  // The page seeds its own `userId` from an effect, so it is null on the very
  // first render. Falling back to the already-cached auth user means the query
  // key is correct on frame ONE of a revisit — waiting a tick for the effect
  // would key the query to `null`, miss the warm cache, and reintroduce the
  // one-frame blank this change exists to remove.
  const resolvedUserId = userId ?? cachedUser?.id ?? null;
  const [activeConvo, setActiveConvo] = useState<Conversation | null>(null);
  // Status-transition events derived from the active job's
  // timestamps — rendered as styled centered <div>s interleaved with
  // the real messages so both participants see what happened on the
  // job ("Helper marked on the way", "Poster confirmed complete") in
  // the same scroll as the conversation. Cleared when the user goes
  // back to the inbox so a stale set never bleeds across threads.
  const [jobSystemEvents, setJobSystemEvents] = useState<JobSystemEvent[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  // Tracks a failed message-thread fetch so the chat surfaces a
  // recoverable error instead of the misleading "Say hello." empty state.
  const [chatLoadError, setChatLoadError] = useState(false);
  // True while a newly-opened conversation's messages are in flight. Lets
  // the chat pane show a skeleton instead of a blank window between
  // selecting a conversation and its first paint of real content.
  const [chatLoading, setChatLoading] = useState(false);
  const [warningShown, setWarningShown] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  // Guards the "couldn't load previews" warning to once per mount, so the
  // inbox poll loop doesn't re-toast on every refresh while previews fail.
  const thumbWarningShown = useRef(false);
  // MNO-03: the links already opened, by their turn (useLinkTurn). Each is opened once, and once any link was, the one
  // the page mounted on is over too: its thread is not opened again when the URL stops naming one.
  const linksHandled = useRef(new Set<string>());
  const linkDone = () => linksHandled.current.has(linkTurn);
  /** Take this link's turn. `opened`: its chat is on screen. Otherwise the chat before it closes while it is looked up,
   *  and `stale` says the member opened something else by hand in the meantime. */
  const takeLink = () => {
    linksHandled.current.add(linkTurn).add(FIRST_LINK);
    setDeepLinkSettled(false);
    setDeepLinkPerson(null);
    return {
      lookUp: () => {
        setActiveConvo(null);
        activeConvoRef.current = null;
        const turn = ++openTurn.current;
        return () => !mounted.current || openTurn.current !== turn;
      },
    };
  };
  // F27: true once a deep link (or a resumed `?chat=<jobId>&with=<userId>`) has opened its thread or
  // given up. Messages keeps a flag that names a thread in the URL until then, instead of stripping it
  // as stale before the inbox has even loaded.
  const [deepLinkSettled, setDeepLinkSettled] = useState(false);
  // V-255: the person a `?userId=` link named when there is no chat with them; the inbox shows it until the page goes.
  const [deepLinkPerson, setDeepLinkPerson] = useState<DeepLinkPerson | null>(null);
  // Whether THIS mount pushed the flagged history entry. A resumed URL (route memory, reload) already
  // carries the flag on an entry nobody here pushed, so a re-open replaces it WITHOUT the marker and
  // the in-app close replaces back to the list instead of popping out of Messages.
  const pushedThreadEntry = useRef(false);
  /** Which opening is the latest, and whether this page is still here (MNO-04, openConvo). */
  const openTurn = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // Put the open thread in the URL — see the contract on chatOpenPath. This PUSHES rather than replaces so the OS/gesture back
  // pops straight back to the list (the old `replace: true` overwrote the
  // `/messages` entry, so back left Messages entirely and the list the user
  // returned to still carried the flag — no bottom nav, no way out).
  //
  // Re-opening while the flag is ALREADY set — the retry-after-failed-fetch
  // button, or switching threads in the desktop split — replaces instead, so
  // one open thread is always exactly one history entry. The current search is
  // read off `window.location` rather than threaded in as state because
  // `openConvo` is memoized for the inbox's memoized rows; taking a value that
  // changes on every thread open as a dependency would re-render all of them.
  const openThreadUrl = useCallback((convo: Conversation) => {
    const alreadyOpen =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("chat");
    if (!alreadyOpen) pushedThreadEntry.current = true;
    navigate(chatOpenPath(convo), {
      state: pushedThreadEntry.current ? THREAD_OPEN_STATE : undefined,
      replace: alreadyOpen,
    });
  }, [navigate]);

  // UI-05 (audit 12-25): jobs I am hired on whose row I cannot read arrive after the list (fetchConversations). They are
  // remembered, so a refetch never locks a chat again while it asks, and marked on the list and on the open thread.
  const hiredUnseen = useRef<{ uid: string | null; jobIds: ReadonlySet<string> }>({ uid: null, jobIds: NO_JOBS });
  const markHiredOn = useCallback((uid: string, ids: ReadonlySet<string>) => {
    const before = hiredUnseen.current.uid === uid ? hiredUnseen.current.jobIds : NO_JOBS;
    hiredUnseen.current = { uid, jobIds: new Set([...before, ...ids]) };
    const mark = (c: Conversation) => (ids.has(c.jobId) && !c.viewerIsAssignedHelper ? { ...c, viewerIsAssignedHelper: true } : c);
    // A tick later: the list itself has reached the cache by then.
    setTimeout(() => {
      queryClient.setQueryData<Conversation[]>(queryKeys.messages.conversations(uid), (list) => list?.map(mark));
      setActiveConvo((open) => (open ? mark(open) : open));
    }, 0);
  }, [queryClient]);

  // The inbox. Cached per user, so re-entering /messages renders the last
  // known list immediately and revalidates behind it. `meta.persist: false`
  // keeps message previews and short-lived signed attachment URLs out of the
  // 24h IndexedDB persister — the in-memory cache is what the fix relies on.
  //
  // Holds the FULL list (archived threads included); the visible inbox is
  // derived below. Deep links have to resolve against locally-archived
  // threads, which is what the pre-cache loader did by matching before the
  // archive filter ran.
  const {
    data: allConversations,
    isPending: conversationsPending,
    isError: conversationsError,
  } = useQuery({
    queryKey: queryKeys.messages.conversations(resolvedUserId),
    queryFn: () => fetchConversations(resolvedUserId!, thumbWarningShown, {
      known: hiredUnseen.current.uid === resolvedUserId ? hiredUnseen.current.jobIds : NO_JOBS,
      found: (ids) => markHiredOn(resolvedUserId!, ids),
    }),
    enabled: !!resolvedUserId,
    // Same SWR window as the Activity feed: a quick tab round-trip serves
    // pure cache with no request at all; anything longer repaints from cache
    // and refetches in the background.
    staleTime: 60 * 1000,
    meta: { persist: false },
  });

  // Bumped whenever a thread is archived/restored (locally, via safeStorage
  // — no query invalidation happens for that) so the memo below re-reads
  // the archive map. Without this, restoring a thread from "Recently
  // Deleted" (ConversationList) would drop it from that view but never
  // bring it back into the main inbox until an unrelated refetch happened.
  const [archiveNonce, setArchiveNonce] = useState(0);
  // MNO-05: an unsent message was kept, sent, deleted or tried again (here, by a page left since, or in another tab).
  const [unsentNonce, setUnsentNonce] = useState(0);
  useEffect(() => onUnsentChange((change) => {
    setUnsentNonce((n) => n + 1);
    setMessages((prev) => applyUnsentChange(prev, change));
  }), []);
  // F3: a chat a block took away (theirs, from any screen or phone, or the other person's) never comes back for a message
  // that was not sent. Asked only when such a message is all that is left of a chat.
  useEffect(() => {
    if (!resolvedUserId || !allConversations) return;
    const left = onlyUnsentWith(resolvedUserId, allConversations);
    if (left.length === 0) return;
    void userBlocks().then((m) => (m ? m.getBlockedUserIds(resolvedUserId) : new Set<string>())).then((blocked) => {
      if (left.some((id) => blocked.has(id))) dropUnsentChats(resolvedUserId, (c) => !isTeamThreadKey(c.jobId) && !!c.otherUserId && blocked.has(c.otherUserId));
    }).catch(() => { /* not known now: the row stays, and the next load asks again */ });
  }, [resolvedUserId, allConversations]);
  useEffect(() => {
    const onArchiveChanged = () => setArchiveNonce((n) => n + 1);
    window.addEventListener(ARCHIVE_CHANGED_EVENT, onArchiveChanged);
    return () => window.removeEventListener(ARCHIVE_CHANGED_EVENT, onArchiveChanged);
  }, []);

  // "Delete for me" changes which messages a thread holds (its preview, its
  // unread count, whether it exists at all), which only the loader's grouping
  // applies (groupThreads). Refetch the inbox when the cleared set changes.
  useEffect(() => {
    if (!resolvedUserId) return;
    const onClearedChanged = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.messages.conversations(resolvedUserId) });
    };
    window.addEventListener(CLEARED_CHANGED_EVENT, onClearedChanged);
    return () => window.removeEventListener(CLEARED_CHANGED_EVENT, onClearedChanged);
  }, [queryClient, resolvedUserId]);

  // Drop locally-archived threads from the inbox. A thread auto-resurfaces
  // once a message newer than the archive moment arrives, so `isArchived`
  // is checked against each conversation's latest-message timestamp.
  const conversations = useMemo(() => {
    if (!allConversations) return NO_CONVERSATIONS;
    if (!resolvedUserId) return allConversations;
    // MNO-05: a chat holding a message that was never sent says so, and has its row even with no other message in it.
    return withUnsent(resolvedUserId, allConversations).filter(
      // Q335: a deleted-account thread (otherUserId null) archives too.
      (c) => !!c.notSent || !isArchived(resolvedUserId, c.jobId, c.otherUserId, c.lastAt),
    );
    // archiveNonce is a dependency even though it's not read in the body —
    // bumping it forces a re-read of the archive map.
  }, [allConversations, resolvedUserId, archiveNonce, unsentNonce]);

  // A DISABLED query reports `isPending` forever. `enabled: !!resolvedUserId`,
  // so if the session never rehydrates — which is exactly what happens when the
  // app is resumed from background and auth comes back empty — the inbox sat on
  // its skeleton indefinitely: no data, no error, no retry, no timeout. Killing
  // and relaunching the app was the only way out. Reproduced on an iPhone 17
  // Pro simulator 2026-08-19.
  //
  // Bound the wait. If identity has not resolved after IDENTITY_GRACE_MS, stop
  // pretending to load and fall through to the existing ErrorState, which
  // already offers a retry.
  const [identityStalled, setIdentityStalled] = useState(false);
  useEffect(() => {
    if (resolvedUserId) {
      setIdentityStalled(false);
      return;
    }
    const t = setTimeout(() => setIdentityStalled(true), IDENTITY_GRACE_MS);
    return () => clearTimeout(t);
  }, [resolvedUserId]);

  // Only true on a genuinely cold cache — a warm cache resolves `data` on the
  // first render, so a revisit never shows the skeleton.
  // IPH-11 (audit 2026-12-27): offline with nothing kept, the read is paused, not on its way. The inbox stayed grey boxes
  // for as long as the phone had no signal; its error card says "You're offline" and reloads by itself.
  const { online } = useOnlineStatus();
  const offlineEmpty = !online && conversationsPending && !allConversations;
  const loading =
    conversationsPending && !allConversations && !identityStalled && !offlineEmpty;
  // A stalled identity is a load failure from the user's point of view.
  const loadError = conversationsError || (identityStalled && !resolvedUserId) || offlineEmpty;

  // `useState`-shaped setter over the query cache, so every existing optimistic
  // caller keeps working verbatim (see the hook doc-comment).
  const setConversations = useCallback<Dispatch<SetStateAction<Conversation[]>>>(
    (update) => {
      queryClient.setQueryData<Conversation[]>(
        queryKeys.messages.conversations(resolvedUserId),
        (prev) => {
          const base = prev ?? [];
          return typeof update === "function"
            ? (update as (p: Conversation[]) => Conversation[])(base)
            : update;
        },
      );
    },
    [queryClient, resolvedUserId],
  );

  // Kept at its original `(uid) => Promise<void>` signature — the pull-to-
  // refresh in ConversationList, the inbox retry button, the post-send
  // re-sort, and the "message for a thread we've never seen" fallback all
  // call it. It now invalidates rather than re-running a setState loader, and
  // the returned promise still resolves once the refetch settles so
  // pull-to-refresh keeps its spinner honest.
  const loadConversations = useCallback(
    async (uid: string) => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.messages.conversations(uid),
      });
    },
    [queryClient],
  );

  /**
   * What the inbox's "Try again" button must call. NOT `loadConversations`.
   *
   * `loadError` has TWO branches (see above): a genuine query failure, and a
   * stalled identity — `identityStalled && !resolvedUserId`. The retry used to
   * be `() => { if (userId) loadConversations(userId) }`, which is dead in
   * precisely the second one, because that branch is DEFINED by the user id
   * being null. So the state the grace-window timeout was added to rescue —
   * app resumed from background, auth came back empty — swapped an infinite
   * skeleton for an error screen whose only button silently did nothing, and
   * killing the app remained the only way out. The comment above still claimed
   * the ErrorState "already offers a retry".
   *
   * The two branches need different retries, because they failed at different
   * things: refetch the CONVERSATIONS when we have an id, and re-attempt the
   * SESSION when we don't. Refreshing the session is what makes the second one
   * recoverable in place — it repopulates `useCurrentUser`, which feeds
   * `cachedUser`, which is half of `resolvedUserId`.
   *
   * Clearing `identityStalled` first is load-bearing in both branches: it drops
   * the UI back to the skeleton and restarts the IDENTITY_GRACE_MS window, so a
   * retry that is still in flight cannot immediately re-render the same error,
   * and a second failure re-errors honestly 8s later rather than instantly.
   */
  const retryInbox = useCallback(async () => {
    setIdentityStalled(false);
    if (resolvedUserId) {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.messages.conversations(resolvedUserId),
      });
      return;
    }
    // No id to refetch WITH — the session itself is what is missing.
    const { data, error } = await supabase.auth.refreshSession();
    if (error) {
      // Don't drop it: a refresh that fails here is the difference between
      // "retry did nothing" and "you are signed out", and only one of those
      // is worth the user tapping again.
      report(error, { severity: "warning", tags: { source: "useMessagesData.retryIdentity" } });
    }
    if (data?.user) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.currentUser.all });
    }
  }, [queryClient, resolvedUserId]);


  // Stable reference so the memoized ConversationRow in the inbox list
  // skips re-rendering unchanged rows on parent state changes.
  const openConvo = useCallback(async (convo: Conversation) => {
    // Conversations only exist once the identity resolved (the inbox query is
    // enabled on it), so this is unreachable without one; the thread filter
    // needs a real id rather than the string "null".
    if (!resolvedUserId) return;
    // MNO-04 (audit 12-27): the reads below can come back after another chat was opened, or after Back. Their answer is
    // dropped then: one person's messages never show under another person's name, and a chat nobody saw stays unread.
    // The ref is set here, not only by the page's effect, so a second tap in the same moment counts too.
    const opening = ++openTurn.current;
    activeConvoRef.current = convo;
    const stillOpen = () => mounted.current && openTurn.current === opening && isSameThread(activeConvoRef.current, convo);
    setLoadingMore(false);
    setActiveConvo(convo);
    setHasMoreMessages(false);
    setChatLoadError(false);
    setMessages([]);
    setJobSystemEvents([]);
    setChatLoading(true);
    openThreadUrl(convo);
    // Fetch the job's transition timestamps alongside the message
    // thread so the system-event rows ("Helper marked on the way",
    // "Poster confirmed complete", …) can render in the same paint as
    // the messages. The job select is narrow — only the fields the
    // event deriver reads.
    const isTeam = isTeamThreadKey(convo.jobId);
    const [messagesRes, jobRes, tipsRes, giftRes] = await Promise.all([
      threadRows(resolvedUserId, convo)
        // Defense-in-depth: mirror the RLS SELECT policy's flagged clause
        // (visible if I'm the sender OR the row isn't hidden) so a scanner-hidden
        // message never surfaces to its receiver even if that policy regresses.
        // This is an exact RLS mirror — the sender still sees their own flagged
        // message (matching current behavior), so it changes nothing today.
        .or(`sender_id.eq.${resolvedUserId},flagged_hidden.eq.false`)
        .order("created_at", { ascending: false })
        .limit(CHAT_PAGE_SIZE),
      // A team thread has no job, so no job events.
      isTeam
        ? Promise.resolve({ data: null, error: null })
        : supabase
            .from("jobs")
            .select(
              "cancelled_at, cancelled_by, cancellation_reason, customer_id, helper_arrived_at, helper_completed_at, helper_id, helper_on_the_way_at, poster_completed_at, revision_requested_at, disputed_at, disputed_by, status, payment_status, budget, urgent_fee, customer_fee_amount, sales_tax_amount, onboarding_fee_amount, poster_fee_flat_cents, platform_fee_percent, stripe_payment_intent_id",
            )
            .eq("id", convo.jobId)
            .maybeSingle(),
      // Board 181: paid tips, and whether a gift card touched the job (fails closed on error).
      isTeam ? Promise.resolve({ data: [], error: null }) : readJobTips(convo.jobId),
      isTeam ? Promise.resolve({ data: [], error: null }) : readJobGiftCards(convo.jobId),
    ]);
    if (!stillOpen()) return;
    const { error } = messagesRes;
    const data = messagesRes.data?.map(normalizeMessageRow) ?? null;
    // Job lookup is best-effort: a failure here just means no system
    // events render. We don't surface it — the message thread still works.
    if (!jobRes.error && jobRes.data) {
      // A failed tips read drops only the money pills and receipt (reported), never the thread.
      if (tipsRes.error) report(tipsRes.error, { severity: "warning", tags: { source: "Messages.openConvo.tips" } });
      // Only this thread's two people: on a crew job a tip to another member is not this chat's.
      const tips = tipsRes.error ? [] : ((tipsRes.data ?? []) as (PaidTip & { helper_id: string })[])
        .filter((t) => t.helper_id === resolvedUserId || t.helper_id === convo.otherUserId);
      const giftOrUnknown = !!giftRes.error || (giftRes.data ?? []).length > 0;
      const otherFirst = (convo.otherUserName ?? "").trim().split(/\s+/)[0] ?? "";
      setJobSystemEvents([
        ...deriveJobSystemEvents(jobRes.data as JobTimestamps, convo.jobId, resolvedUserId, { id: convo.otherUserId ?? null, first: otherFirst }),
        ...(tipsRes.error ? [] : deriveMoneyEvents(jobRes.data as unknown as JobCharge, tips, resolvedUserId, otherFirst, convo.jobId, { giftOrUnknown })),
      ]);
    }

    // Surface a failed thread fetch instead of falling through to the
    // "Say hello." empty state, which would wrongly imply 0 messages.
    if (error) {
      console.error("[Messages] openConvo failed:", error);
      report(error, { tags: { source: "Messages.openConvo" } });
      setChatLoadError(true);
      setChatLoading(false);
      return;
    }

    if (data) {
      // Optimistic read: flip the read flag locally now so the unread
      // badge clears immediately, then persist in the background. The
      // optimistic-send flow keys off clientId/sendStatus, not `read`,
      // so toggling `read` here cannot collide with it.
      const unreadIds = data.filter((m) => m.receiver_id === resolvedUserId && !m.read).map((m) => m.id);
      const sorted = [...data]
        .reverse()
        .map((m) => (unreadIds.includes(m.id) ? { ...m, read: true } : m));
      // MNO-05: what never reached the server is still here, and so is a message that arrived while this was loading.
      const withKept = withUnsentMessages(resolvedUserId, convo, sorted);
      const have = new Set(sorted.map((m) => m.id));
      setMessages((live) => {
        const arrived = live.filter((m) => !m.sendStatus && !m.clientId && !have.has(m.id));
        return arrived.length > 0 ? [...sorted, ...arrived, ...withKept.slice(sorted.length)] : withKept;
      });
      setHasMoreMessages(data.length === CHAT_PAGE_SIZE);
      if (unreadIds.length > 0) {
        // Clear the conversation-list unread count optimistically too.
        setConversations((prev) =>
          prev.map((c) =>
            c.jobId === convo.jobId && c.otherUserId === convo.otherUserId
              ? { ...c, unread: 0 }
              : c,
          ),
        );
        // Persist in the background — do NOT block the UI on the round-trip.
        // `read` ONLY. This wrote `{ read, read_at }` and every call was a
        // 403: 20260824180000 (R11) locked the table to column-level
        // `GRANT UPDATE (read)` so a recipient cannot rewrite a sender's
        // message, and 20260830233932 added `read_at` six days later
        // without extending the grant. Postgres refuses the whole
        // statement when any named column is unprivileged, so from
        // 2026-08-30 no client could mark a message read through this
        // path — reproduced live 2026-09-07 as the poster: PATCH
        // {read,read_at} → 42501, PATCH {read} → 200. The optimistic flag
        // then reverted and the unread badge came straight back.
        // `read_at` belongs to the database (a trigger stamping it when
        // `read` flips, or the grant widened); the client never needs to
        // send it.
        void supabase
          .from("messages")
          .update({ read: true })
          .in("id", unreadIds)
          .then(({ error: markError }) => {
            if (markError) {
              // Revert the optimistic read flags so the badge re-appears.
              console.error("[Messages] mark-as-read failed:", markError);
              report(markError, { severity: "warning", tags: { source: "Messages.markRead" } });
              const unreadSet = new Set(unreadIds);
              setMessages((prev) =>
                prev.map((m) => (unreadSet.has(m.id) ? { ...m, read: false } : m)),
              );
              setConversations((prev) =>
                prev.map((c) =>
                  c.jobId === convo.jobId && c.otherUserId === convo.otherUserId
                    ? { ...c, unread: unreadIds.length }
                    : c,
                ),
              );
            }
          });
      }
    }
    // Reconcile the bell badge with the messages badge. A new chat message
    // fires the notify_message_recipient trigger, which inserts a
    // type='message' notifications row (link `/messages?job=<id>`). Marking
    // the thread's messages read above clears the messages/nav badge but
    // leaves that notifications row unread — so the bell would keep counting
    // a message the user has already seen. Clear it here on thread open.
    if (resolvedUserId) {
      // Limitation: the trigger's link (`/messages?jobId=<id>`) carries no
      // sender, and the notifications row has no sender column — so for a
      // job with several counterparties (poster ↔ multiple applicants) the
      // link alone can't say WHICH thread a notification belongs to. Scope
      // the clear by time instead: the trigger inserts the notification in
      // the same transaction as the message (identical created_at), so only
      // rows no newer than the latest loaded message from THIS thread's
      // counterparty can have been seen by opening this thread.
      // (`data` is newest-first, so find() returns the newest from them.)
      // A team thread's other side is whichever staff member wrote.
      const newestFromOther = data?.find((m) =>
        isTeam ? m.sender_id !== resolvedUserId : m.sender_id === convo.otherUserId,
      );
      if (newestFromOther) {
        // `void <builder>` never issues the request — PostgrestBuilder
        // fetches inside then(). The bell kept counting messages already read.
        void supabase
          .from("notifications")
          .update({ read: true })
          .eq("user_id", resolvedUserId)
          .eq("type", "message")
          .eq("read", false)
          .like("link", `%${threadLinkFragment(convo.jobId)}%`)
          .lte("created_at", newestFromOther.created_at)
          .then(({ error }) => {
            if (error) report(error, { tags: { source: "useMessagesData.clearThreadNotifs" } });
          });
      }
    }
    setChatLoading(false);
    scrollToBottom();
  }, [resolvedUserId, openThreadUrl, scrollToBottom, setConversations, activeConvoRef]);

  // Auto-open conversation from deep link. Ran inside the old loader; now it
  // waits on the query's first successful result. `linkDone` keeps it to once
  // per tapped link, so a background refetch never yanks the user back into a
  // thread they navigated away from.
  //
  // THE ONE LOADER. A deep link opens its thread through `openConvo`, the same
  // call an inbox tap makes — never `setActiveConvo` + `openThreadUrl` by hand.
  // It used to do exactly that, which set the thread and the URL flag but never
  // fetched the messages: every message notification, push tap and job-card
  // "Message" button (all of which land here as `?jobId=&userId=`) painted
  // "Say hello. Send the first message…" over a thread with real history
  // (owner, 2026-09-14: 38 messages). Declared below `openConvo` because it
  // depends on it. Guarded by src/test/threadOpenSingleLoader.test.ts.
  useEffect(() => {
    if (linkDone()) return;
    if (!resolvedUserId || !allConversations) return;
    // jobId alone is enough. Every message notification produced in prod
    // carries ONLY `?jobId=` (notify_message_recipient, migration
    // 20260510032531) — verified against live rows — while this required BOTH
    // params, so tapping a new-message notification always landed on the inbox
    // and never opened the thread. The trigger now also sends `userId`, but
    // requiring it here would still strand every notification already sitting
    // in someone's list.
    // A team-thread key is not a job: those links are `?teamThread=` (below).
    if (!deepLinkJobId || isTeamThreadKey(deepLinkJobId)) return;
    const link = takeLink();
    const settle = () => setDeepLinkSettled(true);

    const openIfMatch = (list: Conversation[]) => {
      // With both params, match exactly. With jobId alone, open it only when
      // that job has exactly ONE conversation — a group job can have several,
      // and guessing which counterparty the user meant would be worse than
      // leaving them on the inbox.
      const candidates = list.filter((c) => c.jobId === deepLinkJobId);
      const match = deepLinkUserId
        ? candidates.find((c) => c.otherUserId === deepLinkUserId)
        : candidates.length === 1
          ? candidates[0]
          : undefined;
      if (!match) return false;
      void openConvo(match);
      return true;
    };

    if (openIfMatch(allConversations)) {
      settle();
      return;
    }

    const stale = link.lookUp();
    void (async () => {
      // Not in the cached inbox — but the cache may simply predate the thread
      // this link points at (the common case: the user just applied and was
      // sent straight here). The pre-cache code always resolved deep links off
      // a fresh 200-row fetch, so confirm against the server before opening a
      // placeholder, or a real thread would open as an empty one.
      //
      // The placeholder is BUILT alongside that refetch, not after it (Q380).
      // Serially they were two full round-trip chains, and a thread with no
      // messages yet — every "Message Helpr" right after a hire — can never
      // come back from the refetch, so the user always paid for both: on the
      // slow profile the thread had not opened 30s after the tap.
      //
      // This awaits the refetch and then reads the cache directly rather than
      // waiting for re-rendered query state: a refetch that returns
      // structurally identical rows changes neither `data`'s identity nor any
      // render-visible flag, so an effect watching those could never fire
      // again and the deep link would be dropped on the floor.
      //
      // A placeholder needs to know WHO the thread is with. On a jobId-only
      // link (every message notification produced before the trigger started
      // sending userId) we don't know, and guessing would open a thread with
      // the wrong person. Leave them on the inbox — the conversation they want
      // is in the list, just not auto-opened.
      const placeholderP = deepLinkUserId
        ? buildDeepLinkPlaceholder(resolvedUserId, deepLinkJobId, deepLinkUserId)
        : null;
      // Unused when the refetch finds the thread; never an unhandled rejection.
      void placeholderP?.catch(() => {});
      await loadConversations(resolvedUserId);
      if (stale()) return; // the member opened another chat by hand meanwhile: never swap it under them (MNO-03)
      const refreshed = queryClient.getQueryData<Conversation[]>(
        queryKeys.messages.conversations(resolvedUserId),
      );
      if (refreshed && openIfMatch(refreshed)) return;
      if (!placeholderP) return;
      const placeholder = await placeholderP;
      if (stale()) return;
      // A dead thread (deleted user AND deleted job) or a failed lookup: say
      // so, and leave the inbox untouched.
      if ("problem" in placeholder) {
        toast.error(placeholder.problem);
        return;
      }
      // Q333: the person behind the link deleted their account. Their
      // messages to me went with them and mine now have no receiver, so the
      // thread lives under this job's deleted-account row. Open that when the
      // inbox has one; otherwise the read-only placeholder below.
      if (placeholder.otherUserId === null) {
        const deletedThread = (refreshed ?? []).find(
          (c) => c.jobId === deepLinkJobId && c.otherUserId === null,
        );
        if (deletedThread) {
          void openConvo(deletedThread);
          return;
        }
      }
      setConversations((prev) => [placeholder, ...prev]);
      void openConvo(placeholder);
    })().finally(settle);
  }, [
    allConversations,
    resolvedUserId,
    deepLinkJobId,
    deepLinkUserId,
    linkTurn,
    openConvo,
    setConversations,
    loadConversations,
    queryClient,
  ]);

  // `?teamThread=<user>`: the "Louisiana Helpr Team" thread for that user —
  // the link notify_message_recipient writes for a team row, and the admin
  // dialog's "Open conversation". Same single loader and same confirm-against-
  // a-refetch as the job deep link above; only staff ever get a placeholder.
  useEffect(() => {
    if (linkDone()) return;
    if (!resolvedUserId || !allConversations) return;
    if (!deepLinkTeamUserId) return;
    const link = takeLink();
    const settle = () => setDeepLinkSettled(true);
    const key = teamThreadKey(deepLinkTeamUserId);
    const find = (list: Conversation[] | undefined) => list?.find((c) => c.jobId === key);
    const cached = find(allConversations);
    if (cached) {
      void openConvo(cached);
      settle();
      return;
    }
    const stale = link.lookUp();
    void (async () => {
      const placeholderP = buildTeamThreadPlaceholder(resolvedUserId, deepLinkTeamUserId);
      void placeholderP.catch(() => {});
      await loadConversations(resolvedUserId);
      if (stale()) return;
      const refreshed = find(
        queryClient.getQueryData<Conversation[]>(queryKeys.messages.conversations(resolvedUserId)),
      );
      if (refreshed) {
        void openConvo(refreshed);
        return;
      }
      const placeholder = await placeholderP;
      if (stale()) return;
      if ("problem" in placeholder) {
        toast.error(placeholder.problem);
        return;
      }
      setConversations((prev) => [placeholder, ...prev]);
      void openConvo(placeholder);
    })().finally(settle);
  }, [
    allConversations,
    resolvedUserId,
    linkTurn,
    deepLinkTeamUserId,
    openConvo,
    setConversations,
    loadConversations,
    queryClient,
  ]);

  // V-255: `?userId=<person>` with no job opened the bare inbox ("No messages yet", no name, no box). It opens the
  // newest chat with that person now, confirmed against a refetch like the links above; with none, the inbox keeps a
  // notice with their name and photo saying how a chat starts (deepLinkPerson), never a box no message could go through.
  useEffect(() => {
    if (linkDone()) return;
    if (!resolvedUserId || !allConversations) return;
    if (deepLinkJobId || deepLinkTeamUserId || !deepLinkUserId || deepLinkUserId === resolvedUserId) return;
    const link = takeLink();
    const settle = () => setDeepLinkSettled(true);
    const cached = newestThreadWith(allConversations, deepLinkUserId);
    if (cached) {
      void openConvo(cached);
      settle();
      return;
    }
    const stale = link.lookUp();
    void (async () => {
      await loadConversations(resolvedUserId);
      if (stale()) return;
      const refreshed = newestThreadWith(
        queryClient.getQueryData<Conversation[]>(queryKeys.messages.conversations(resolvedUserId)) ?? [],
        deepLinkUserId,
      );
      if (refreshed) {
        void openConvo(refreshed);
        return;
      }
      setDeepLinkPerson(await fetchDeepLinkPerson(deepLinkUserId));
    })().finally(settle);
  }, [allConversations, resolvedUserId, deepLinkJobId, deepLinkUserId, deepLinkTeamUserId, linkTurn, openConvo, loadConversations, queryClient]);

  // Pull-to-refresh for the open chat thread: re-fetch the most recent
  // page of messages without the navigate / clear churn that openConvo
  // does, so the thread quietly reconciles to the server's latest state.
  const refreshActiveThread = async () => {
    if (!activeConvo || !userId) return;
    const res = await threadRows(userId, activeConvo)
      // Defense-in-depth mirror of the RLS flagged clause (see openConvo).
      .or(`sender_id.eq.${userId},flagged_hidden.eq.false`)
      .order("created_at", { ascending: false })
      .limit(CHAT_PAGE_SIZE);
    if (!isSameThread(activeConvoRef.current, activeConvo)) return; // another chat is open now (MNO-04)
    const { error } = res;
    const data = res.data?.map(normalizeMessageRow) ?? null;

    if (error) {
      console.error("[Messages] refreshActiveThread failed:", error);
      report(error, { severity: "warning", tags: { source: "Messages.refreshThread" } });
      toast.error(t("msg.refreshFailed"));
      return;
    }

    if (data) {
      const sorted = [...data].reverse();
      setMessages((prev) => {
        // Keep any still-in-flight optimistic bubbles the refetch
        // doesn't yet know about so a pull-to-refresh never drops a
        // message the user is mid-send on.
        const pending = prev.filter((m) => m.sendStatus !== undefined);
        const arrived = new Set(sorted.map((m) => m.client_id).filter(Boolean));
        return [...sorted, ...pending.filter((m) => !m.clientId || !arrived.has(m.clientId))];
      });
      setHasMoreMessages(data.length === CHAT_PAGE_SIZE);
    }
  };

  const loadOlderMessages = async () => {
    if (!activeConvo || !userId || loadingMore || messages.length === 0) return;
    setLoadingMore(true);
    const oldestMsg = messages[0];
    const res = await threadRows(userId, activeConvo)
      // Defense-in-depth mirror of the RLS flagged clause (see openConvo).
      .or(`sender_id.eq.${userId},flagged_hidden.eq.false`)
      .lt("created_at", oldestMsg.created_at)
      .order("created_at", { ascending: false })
      .limit(CHAT_PAGE_SIZE);
    // Another chat is open now (MNO-04): its own opening already reset the "Load earlier" button.
    if (!isSameThread(activeConvoRef.current, activeConvo)) return;
    const { error } = res;
    const data = res.data?.map(normalizeMessageRow) ?? null;

    // A failed page fetch: keep the already-loaded thread visible and
    // leave the "Load earlier" affordance so the user can retry.
    if (error) {
      console.error("[Messages] loadOlderMessages failed:", error);
      report(error, { severity: "warning", tags: { source: "Messages.loadOlder" } });
      toast.error(t("msg.olderFailed"));
      setLoadingMore(false);
      return;
    }

    if (data && data.length > 0) {
      const sorted = [...data].reverse();
      // Preserve scroll position
      const container = chatContainerRef.current;
      const scrollHeightBefore = container?.scrollHeight || 0;
      setMessages((prev) => [...sorted, ...prev]);
      setHasMoreMessages(data.length === CHAT_PAGE_SIZE);
      // Restore scroll position after DOM update
      requestAnimationFrame(() => {
        if (container) {
          container.scrollTop = container.scrollHeight - scrollHeightBefore;
        }
      });
    } else {
      setHasMoreMessages(false);
    }
    setLoadingMore(false);
  };

  /**
   * CLOSE THE THREAD IN PLACE WHEN THE JOB MOVES — before anybody taps Send.
   *
   * Called for every `is_system` row the realtime channel delivers, on both
   * sides of a thread (the trigger writes the announcement with the poster as
   * sender and the other participant as receiver, so the poster's copy arrives
   * on the `sender_id` listener and the helpr's on the `receiver_id` one —
   * this has to be wired into both or it fixes the defect for exactly one of
   * the two people in the conversation).
   *
   * The patch is derived from the announcement row itself — a server-written,
   * server-stamped EVENT — never from the `jobStatus` already in hand, which
   * is precisely the field that is stale in the case this exists for (the
   * other party cancelled while this one was typing, so the local copy still
   * says `in_progress`). See components/messages/jobStatusAnnouncement.ts.
   *
   * `messagingClosesAt` is only ever WRITTEN, never cleared: a transition that
   * puts no clock on the thread (awarded, started, disputed) must not wipe a
   * deadline an earlier one set.
   *
   * No refetch, no poll. `activeConvo.messagingClosesAt` is what ChatView's
   * `threadClosed` reads and what ChatHeader's chip follows, so patching the
   * conversation swaps the composer for the read-only notice and flips the
   * chip in the same commit — and ChatView's `draft` state is untouched, which
   * is what puts the half-typed message into ChatComposer's dashed "Not sent"
   * box instead of into a failed bubble.
   */
  const applyJobStatusAnnouncement = useCallback((msg: Message) => {
    const apply = (c: Conversation) => patchThreadForAnnouncement(c, msg);
    setConversations((prev) => prev.map(apply));
    setActiveConvo((prev) => (prev ? apply(prev) : prev));
  }, [setConversations]);

  /**
   * Q510: has the other party of the OPEN thread deleted their account? Asked of
   * the server (a null receiver_id on my row, or a reconnect, is only a hint),
   * and if so the thread flips to its read-only notice in place and the inbox
   * regroups it, instead of waiting for the viewer's next send to be refused
   * (Q334). Same flip as that refusal path (`flipToDeletedAccountThread`).
   * Every orphaned message of a deleted thread fires its own UPDATE, so
   * concurrent asks for one thread share a single RPC.
   */
  const counterpartyChecks = useRef(new Set<string>());
  const checkCounterpartyDeleted = useCallback(
    async (jobId: string, otherUserId: string) => {
      // A team thread is not tied to one counterparty's account; its rows go
      // with the thread's user (FK cascade). Nothing to ask.
      if (isTeamThreadKey(jobId)) return;
      const key = `${jobId}_${otherUserId}`;
      if (counterpartyChecks.current.has(key)) return;
      counterpartyChecks.current.add(key);
      try {
        if ((await fetchCounterpartyDeleted(jobId, otherUserId)) !== true) return;
        setActiveConvo((prev) => flipToDeletedAccountThread(prev, jobId, otherUserId));
        if (userId) void loadConversations(userId);
      } finally {
        counterpartyChecks.current.delete(key);
      }
    },
    [userId, loadConversations],
  );

  const {
    patchConversationForMessage,
    sendMessage,
    retryMessage,
    discardUnsent,
    dispatchMessage,
  } = createSendHandlers({
    userId,
    cachedUser,
    activeConvo,
    messages,
    warningShown,
    setWarningShown,
    setMessages,
    setConversations,
    scrollToBottom,
    activeConvoRef,
    loadConversations,
    setActiveConvo,
  });

  // MNO-05: a send that a refresh or a closed tab cut short a moment ago goes on by itself (never twice: same client_id).
  const resumed = useRef<string | null>(null);
  useEffect(() => {
    if (!resolvedUserId || resumed.current === resolvedUserId) return;
    resumed.current = resolvedUserId;
    for (const m of interruptedSends(resolvedUserId)) void dispatchMessage(m);
  });

  return {
    conversations,
    /** Full inbox including locally-archived threads — for surfacing a real
     *  "Recently Deleted" view (see ConversationList's `recentlyDeleted`
     *  filter branch) rather than a stub toast. */
    allConversations,
    setConversations,
    activeConvo,
    setActiveConvo,
    jobSystemEvents,
    messages,
    setMessages,
    loading,
    loadError,
    retryInbox,
    chatLoadError,
    chatLoading,
    hasMoreMessages,
    loadingMore,
    loadConversations,
    openConvo,
    /** F27: a deep link / resumed thread URL has opened its thread or given up. */
    deepLinkSettled,
    /** V-255: who a `?userId=` link named when the member has no chat with them (null otherwise). */
    deepLinkPerson,
    refreshActiveThread,
    loadOlderMessages,
    patchConversationForMessage,
    applyJobStatusAnnouncement,
    checkCounterpartyDeleted,
    sendMessage,
    retryMessage,
    discardUnsent,
  };
}
