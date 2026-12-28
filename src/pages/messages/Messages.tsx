import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enScreens";
import { useCallback, useEffect, useState, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { BlockUserDialog, type BlockTarget } from "@/components/BlockUserDialog";
import { hapticHeavy, hapticSuccess, hapticError } from "@/lib/haptics";
import { MESSAGE_MAX_LENGTH } from "@/lib/messageLimits";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { DeleteMessageConfirm, UNSENT_ID } from "./DeleteMessageConfirm";
import { toast } from "sonner";
import ReportDialog from "@/components/ReportDialog";
import { useChatPresence } from "@/hooks/useChatPresence";
import { chatRoomName } from "./chatRoomName";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useKeyboardInset } from "@/hooks/useKeyboardInset";
import { withInbox } from "@/components/inbox/withInbox";
import { archiveConversation } from "@/lib/archivedConversations";
import { useDeleteForMe } from "./useDeleteForMe";
import { ChatOpeningPane } from "@/components/messages/chatView/ChatOpeningPane";
import type { Conversation, Message } from "@/components/messages/types";
import { ChatView } from "@/components/messages/ChatView";
import { chatDraftKey } from "@/components/messages/chatView/useChatDraft";
import { dropUnsentChats } from "./messagesData/unsent";
import { ConversationList } from "@/components/messages/ConversationList";
import { SectionBoundary } from "@/components/SectionBoundary";
import { wordInLang } from "@/lib/i18n/inLang";
import {
  MESSAGES_LIST_PATH,
  THREAD_OPEN_STATE,
  chatOpenPath,
  isThreadOpenEntry,
} from "./constants";
import { useMessagesData } from "./useMessagesData";
import { useLinkTurn, useMessagesDeepLink } from "./useMessagesDeepLink";
import { useMessagesRealtime } from "./useMessagesRealtime";
import { useThreadMuteActions } from "./useThreadMuteActions";
import { useMessageSections } from "./useMessageSections";
import { removeMessageAttachment } from "@/lib/storageCleanup";
import { report } from "@/lib/errorLogger";
import { useMessagesTwoPane } from "./useTwoPane";
import { MessagesTwoPane } from "./MessagesTwoPane";
import { setOpenChat, useMessagesPageSetup } from "./useMessagesPageSetup";

const Messages = () => {
  useMessagesPageSetup(); // tab title + Q2705 B: removes index.html's #lh-messages-shell once painted
  const navigate = useNavigate();
  // Board 38: the list and the open chat side by side, only where the chat keeps >= 480px.
  const twoPane = useMessagesTwoPane();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { resumedThread, deepLinkJobId, deepLinkUserId, deepLinkTeamUserId } = useMessagesDeepLink(searchParams);
  const { linkTurn, freshLink } = useLinkTurn(searchParams);
  // The URL's "a thread is open" flag — MobileNav hides the entire bottom
  // dock while it is set. See the contract on chatOpenPath in
  // ./messages/constants; the effect below is what keeps it honest.
  const threadFlagInUrl = searchParams.has("chat");
  const { user: cachedUser } = useCurrentUser();
  const [userId, setUserId] = useState<string | null>(null);
  // Mirror of `activeConvo` for the realtime handlers to read. Keeping it
  // in a ref (kept current by the effect below) lets the subscription
  // effect depend only on the stable `userId` — so opening or switching a
  // conversation no longer tears down and re-subscribes the whole
  // 3-listener channel (a websocket handshake + a window where inbound
  // messages can be missed on every thread switch).
  const activeConvoRef = useRef<Conversation | null>(null);
  const [reportTarget, setReportTarget] = useState<{ type: "message" | "user"; id: string } | null>(null);
  const [blockTarget, setBlockTarget] = useState<BlockTarget | null>(null);
  const [deleteConvoConfirm, setDeleteConvoConfirm] = useState<Conversation | null>(null);
  const [deleteMessageConfirm, setDeleteMessageConfirm] = useState<string | null>(null);
  // Multi-select batch delete: the threads staged for the combined
  // "Hide N conversations?" confirm, and a nonce bumped after a batch
  // archive resolves so the inbox list drops out of select mode.
  const [batchArchiveConfirm, setBatchArchiveConfirm] = useState<Conversation[] | null>(null);
  const [selectionResetNonce, setSelectionResetNonce] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useKeyboardInset();

  // Scroll the thread to its bottom sentinel. Uses a double rAF rather
  // than a fixed setTimeout: the first frame lets React commit the new
  // message node, the second runs after layout so the element exists
  // and has its final height — reliable across slow renders, where a
  // hard-coded 100ms timeout could fire before the DOM settled.
  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior });
      });
    });
  }, []);

  // The Messages page data layer — owns the inbox conversations, the active
  // thread, its messages + derived system events, and all the fetch / send /
  // pagination handlers. See useMessagesData. The Supabase queries (including
  // the exact `.or()` thread filters) are preserved verbatim there.
  const {
    conversations,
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
    deepLinkSettled, deepLinkPerson,
    refreshActiveThread,
    loadOlderMessages,
    patchConversationForMessage,
    applyJobStatusAnnouncement,
    checkCounterpartyDeleted,
    sendMessage,
    retryMessage, discardUnsent,
  } = useMessagesData({
    userId,
    cachedUser,
    deepLinkJobId,
    deepLinkUserId,
    deepLinkTeamUserId, linkTurn,
    navigate,
    scrollToBottom,
    activeConvoRef,
    chatContainerRef,
  });

  // ── The bottom-nav invariant ────────────────────────────────────────────
  // `?chat=1` is present  ⟺  a thread is actually open. Both directions are
  // enforced here, because MobileNav returns null on `/messages` whenever the
  // flag is set: a flag left over the LIST is a dead end with no bottom nav
  // and no way out of Messages (owner, on device: "Where is the bottom nav?
  // I'm stuck here").
  //
  // The flag is in the URL and the thread is in component state, so the two
  // desync every time the page remounts with the flag still set. Two real
  // paths did it:
  //   - open a thread → ⋮ → View profile → back. Same route, fresh mount:
  //     `activeConvo` is null again, `?chat=1` is not.
  //   - native resume. RouteMemory records `pathname + search`, so a WKWebView
  //     jetsam-reload restores `/messages?chat=1` into a fresh app process.
  //
  // Two effects, not one, and each reads a DIFFERENT source of truth for the
  // flag. That is load-bearing, not fussiness — a single effect comparing
  // `activeConvo` against react-router's `searchParams` oscillates and closes
  // the thread the instant you open it. React Router commits its location in a
  // transition, so `searchParams` lags `activeConvo` by a render: the pair goes
  // (convo, no flag) → (convo, flag), and an effect reading the first frame as
  // "the flag was removed" nulls the thread, which then reads as "a flag with
  // no thread" and strips the URL. Measured, not theorised: opening a thread
  // pushed `/messages?chat=1` and replaced it back to `/messages` in the same
  // tick, and the thread never opened.
  //
  // STATE → URL. Fires only when the open thread itself changes, and reads
  // `window.location` — which `history.pushState` updates synchronously — so it
  // can never see a stale search string and never fights the router.
  //
  // F27: a flag that NAMES a thread (a resume) is not stale until the deep-link
  // loader has tried to open that thread: it is kept until `deepLinkSettled`
  // (opened, or gave up and left the list) or the inbox failed to load, then
  // stripped as before. Legacy `?chat=1` names nothing and is stripped at once.
  const resumePending = !!resumedThread && !deepLinkSettled && !loadError;
  useEffect(() => {
    const flagged = new URLSearchParams(window.location.search).has("chat");
    if (activeConvo && !flagged) {
      // openConvo already pushes the thread's URL; this is the backstop, and it
      // is a push for the same reason (the back gesture closes the thread).
      navigate(chatOpenPath(activeConvo), { state: THREAD_OPEN_STATE });
      return;
    }
    if (!activeConvo && flagged && !resumePending) {
      // The stale-flag case: a mount that inherited the flag without the
      // thread. Strip it before the user can notice the nav is missing.
      navigate(MESSAGES_LIST_PATH, { replace: true });
    }
  }, [activeConvo, navigate, resumePending]);

  // URL → STATE, on the FALLING EDGE of the flag only. A flag that goes from
  // present to absent is the back gesture / hardware back popping the entry
  // `openConvo` pushed, so close the thread — otherwise the nav reappears over
  // an open conversation. Edge-triggered rather than level-triggered so the
  // (convo, flag-not-yet-committed) frame above is not mistaken for a close.
  const prevThreadFlag = useRef(threadFlagInUrl);
  useEffect(() => {
    const wasFlagged = prevThreadFlag.current;
    prevThreadFlag.current = threadFlagInUrl;
    // MNO-03: a tapped alert for another chat takes the flag away too, and useMessagesData has just opened that chat.
    if (wasFlagged && !threadFlagInUrl && !freshLink) setActiveConvo(null);
  }, [threadFlagInUrl, freshLink, setActiveConvo]);

  // Leave the open thread. `openConvo` PUSHED the flagged entry, so the honest
  // close is a history pop — identical to the swipe-back / hardware back, and
  // it leaves no duplicate `/messages` entry behind to swallow the next back
  // press. A thread we did not push (a `?jobId=…&userId=…` deep link opened
  // before this component owned the history entry) has no marker, so it falls
  // back to replacing the flag away. Either way the effect above guarantees
  // the end state: no flag, thread closed, nav visible.
  const closeThread = useCallback(() => {
    if (isThreadOpenEntry(location.state)) {
      navigate(-1);
      return;
    }
    setActiveConvo(null);
    navigate(MESSAGES_LIST_PATH, { replace: true });
  }, [location.state, navigate, setActiveConvo]);

  // Chat presence
  const { isOtherOnline, isOtherTyping, broadcastTyping } = useChatPresence({
    channelName: chatRoomName(activeConvo, userId),
    userId: userId || "",
    otherUserId: activeConvo?.otherUserId || "",
  });

  // Keep the realtime-handler mirror of `activeConvo` current. The subscription effect closes over `activeConvoRef`,
  // not `activeConvo`, so it stays mounted for the page's lifetime instead of churning.
  useEffect(() => {
    activeConvoRef.current = activeConvo;
    return setOpenChat(activeConvo); // JOB-607: the open chat's own messages never chime (arrivalGate.ts)
  }, [activeConvo]);

  // Seed from cache for instant render. No explicit fetch here any more —
  // the inbox is a React Query query keyed on the user id (see
  // useMessagesData), so it loads (or serves cache) the moment the id is
  // known. Kicking off a manual load from an effect is what forced a cold
  // refetch on every visit.
  useEffect(() => {
    if (cachedUser && !userId) setUserId(cachedUser.id);
  }, [cachedUser]);

  // Fallback auth check only if useCurrentUser hasn't loaded yet
  useEffect(() => {
    if (userId || cachedUser) return;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) setUserId(session.user.id);
    });
  }, [userId, cachedUser]);

  // Realtime subscription — see useMessagesRealtime. The channel's
  // server-side filters and channel-name nonce are preserved verbatim
  // there; it depends only on the stable `userId`.
  useMessagesRealtime({
    userId,
    activeConvoRef,
    setMessages,
    scrollToBottom,
    patchConversationForMessage,
    // A job-status announcement closes the open thread IN PLACE — see
    // useMessagesData.applyJobStatusAnnouncement. Without this the composer
    // stayed enabled after the other party cancelled and only the Send tap
    // discovered it, which is the fail-on-tap pattern this app rejects.
    onJobStatusAnnouncement: applyJobStatusAnnouncement,
    // The other party deleting their account flips the open thread to its
    // read-only notice at once, not on the viewer's next send (Q510).
    onOwnMessageOrphaned: checkCounterpartyDeleted,
    // Backfill the outage. The realtime channel is the only thing that
    // delivers an inbound message, so anything sent while it was down exists
    // only in the database — reconnecting alone would leave a silent hole in
    // the middle of the thread. Refresh both surfaces: the open thread, and
    // the inbox whose previews and unread counts are just as stale.
    onRecovered: () => {
      if (userId) void loadConversations(userId);
      void refreshActiveThread();
      // A deletion during the outage left no event behind (Q510).
      const open = activeConvoRef.current;
      if (open && open.otherUserId !== null) void checkCounterpartyDeleted(open.jobId, open.otherUserId);
    },
  });

  // Hide a conversation from this user's inbox.
  //
  // The old "delete conversation" only deleted the user's OWN sent
  // messages (RLS forbids deleting the other person's) — so the thread
  // stayed fully visible to the other person and half-visible here. That
  // partial delete was misleading and irreversible. This instead does an
  // honest local archive: nothing is deleted, the thread is just hidden
  // from this user's list, and it resurfaces automatically if a new
  // message arrives. See `src/lib/archivedConversations.ts`.
  const archiveConversationLocal = (convo: Conversation) => {
    // Q335 (owner, 2026-09-26): a deleted-account thread (otherUserId null)
    // archives too, as thread_archives' other_user_id NULL row.
    if (!userId) return;
    hapticHeavy();
    // No manual setConversations filter here (there used to be one): it
    // stripped the thread from the shared `allConversations` query cache
    // permanently, not just the visible `conversations` — which broke the
    // "Recently Deleted" view (ConversationList), which needs that thread
    // to still be findable there to restore it. archiveConversation's own
    // ARCHIVE_CHANGED_EVENT already drives useMessagesData's archiveNonce,
    // which re-filters `conversations` on the same tick — no extra state
    // write needed for the inbox to update.
    archiveConversation(userId, convo.jobId, convo.otherUserId);
    hapticSuccess();
    setDeleteConvoConfirm(null);
  };

  // Batch variant of `archiveConversationLocal` — hides up to 3 selected
  // threads at once. Same honest local archive per thread (nothing is
  // deleted; each resurfaces on a new message), one combined haptic +
  // toast, then bumps the reset nonce so the list exits select mode.
  const confirmBatchArchive = () => {
    if (!batchArchiveConfirm || !userId) return;
    hapticHeavy();
    // See archiveConversationLocal above for why there's no manual
    // setConversations filter here — it would strip these threads from
    // `allConversations` too, breaking Recently Deleted's restore path.
    for (const convo of batchArchiveConfirm) {
      archiveConversation(userId, convo.jobId, convo.otherUserId);
    }
    hapticSuccess();
    setBatchArchiveConfirm(null);
    setSelectionResetNonce((x) => x + 1);
  };

  // Mute-state actions (toggle / snooze / unmute) — see
  // useThreadMuteActions. All optimistic with rollback; `patchMuteState`
  // keeps the list and the active-thread mirror coherent.
  const { handleToggleMute, handleSnoozeMute, handleUnmute } = useThreadMuteActions({
    userId,
    activeConvoRef,
    setConversations,
    setActiveConvo,
  });

  const deleteMessage = async (messageId: string) => {
    hapticHeavy();
    if (messageId.startsWith(UNSENT_ID)) { // MNO-05: it only ever was on this phone
      discardUnsent(messageId.slice(UNSENT_ID.length));
      setDeleteMessageConfirm(null);
      return;
    }
    // The attachment goes FIRST: storage RLS only lets the sender remove it
    // while a message row still names the object, and after the row delete
    // nothing names it at all (2026-09-14 storage audit). Never blocks the
    // delete; a failure is reported inside and the weekly sweep is the net.
    const filesRemoved = await removeMessageAttachment(messages.find((m) => m.id === messageId)?.attachment_url, messageId);
    const { data, error } = await supabase.from("messages").delete().eq("id", messageId).select("id");
    if (error || !data || data.length === 0) {
      // The accepted cost of file-first ordering: report it when it happens.
      if (filesRemoved > 0) {
        report(error ?? new Error("Message delete matched 0 rows after its attachment was removed"), {
          tags: { source: "Messages.deleteMessage", kind: "attachment_removed_row_kept" },
          context: { message_id: messageId },
        });
      }
      hapticError();
      // Messages audit M2: a closed, reported or disputed conversation keeps its messages.
      toast.error(error && /message_locked/.test(error.message) ? t("msg.lockedDelete") : t("msg.deleteFailed"));
    } else {
      const remaining = messages.filter((m) => m.id !== messageId);
      setMessages((now) => now.filter((m) => m.id !== messageId)); // MNO-04: never this chat's list over one opened since
      // If the deleted row was the thread's latest, the inbox row would
      // keep previewing the deleted text — re-derive the preview from
      // what's left (empty preview when nothing human remains).
      if (activeConvo) {
        const lastReal = [...remaining].reverse().find((m) => !m.is_system && !m.sendStatus);
        setConversations((prev) =>
          prev.map((c) =>
            c.jobId === activeConvo.jobId && c.otherUserId === activeConvo.otherUserId
              ? {
                  ...c,
                  lastMessage: lastReal?.content ?? "",
                  lastAt: lastReal?.created_at ?? c.lastAt,
                  lastMessageSenderId: lastReal?.sender_id ?? null,
                  lastMessageAttachmentPath: lastReal?.attachment_url ?? null,
                  lastMessageAttachmentMime: lastReal?.attachment_mime ?? null,
                  lastMessageAttachmentSignedUrl: null,
                }
              : c,
          ),
        );
      }
      hapticSuccess();
    }
    setDeleteMessageConfirm(null);
  };

  // Sender-only, 15-minute-window edit — the same constraints the RLS
  // policy enforces server-side (see
  // supabase/migrations/20260831003117_add_message_editing.sql). The
  // trigger stamps `edited_at`; we optimistically mirror it here rather
  // than round-tripping a re-fetch.
  const editMessage = async (messageId: string, newContent: string) => {
    const trimmed = newContent.trim();
    if (!trimmed) return;
    if (trimmed.length > MESSAGE_MAX_LENGTH) {
      hapticError();
      toast.error(t("chat.limit", { count: MESSAGE_MAX_LENGTH.toLocaleString() }));
      return;
    }
    const { data, error } = await supabase
      .from("messages")
      .update({ content: trimmed })
      .eq("id", messageId)
      .select("id, edited_at, flagged_hidden");
    if (error || !data || data.length === 0) {
      hapticError();
      toast.error(t("msg.editFailed"));
      return;
    }
    const editedAt = data[0].edited_at ?? new Date().toISOString();
    const edit = (list: Message[]) => list.map((m) =>
      m.id === messageId ? { ...m, content: trimmed, edited_at: editedAt, flagged_hidden: data[0].flagged_hidden ?? m.flagged_hidden } : m,
    );
    const updated = edit(messages);
    setMessages(edit); // MNO-04, as in deleteMessage
    // Mirror deleteMessage: only the thread's latest real message drives
    // the inbox preview, so re-derive it the same way.
    if (activeConvo) {
      const lastReal = [...updated].reverse().find((m) => !m.is_system && !m.sendStatus);
      if (lastReal?.id === messageId) {
        setConversations((prev) =>
          prev.map((c) =>
            c.jobId === activeConvo.jobId && c.otherUserId === activeConvo.otherUserId
              ? { ...c, lastMessage: trimmed }
              : c,
          ),
        );
      }
    }
    hapticSuccess();
  };

  // The two panes. `embedded={twoPane}`: side by side (board 38) each drops its
  // own full-viewport shell and fills its pane inside the one PageScaffold below;
  // otherwise each keeps its own shell, because only one is on screen.
  // Section tabs: each tab lists only its own section's threads (+ support).
  const inbox = useMessageSections(conversations, allConversations, deepLinkPerson);
  const { requestDeleteForMe, deleteForMeDialog } = useDeleteForMe({ userId, activeConvo, closeThread }); // Delete for me (11-20)

  const listEl = (
    <ConversationList
      conversations={inbox.conversations}
      allConversations={inbox.allConversations}
      sectionTabs={inbox.strip}
      sectionEmpty={inbox.sectionEmpty}
      mainEmptyBody={inbox.mainEmptyBody} browseDeclutter={inbox.browseDeclutter} orderTalks={inbox.orderTalks} inboxLead={inbox.inboxLead}
      archivedView={inbox.archivedView} onArchivedViewChange={(on) => inbox.setSection(on ? "archived" : "all")} onDeleteForMe={requestDeleteForMe} rowMute={{ snooze: handleSnoozeMute, unmute: handleUnmute }}
      loading={loading}
      loadError={loadError}
      retryInbox={retryInbox}
      userId={userId}
      loadConversations={loadConversations}
      openConvo={openConvo}
      setDeleteConvoConfirm={setDeleteConvoConfirm}
      onBatchArchive={(convos) => setBatchArchiveConfirm(convos)}
      resetSelectionNonce={selectionResetNonce}
      embedded={twoPane}
      activeKey={
        activeConvo
          ? `${activeConvo.jobId}_${activeConvo.otherUserId}`
          : null
      }
    />
  );

  const chatEl = activeConvo ? (
    <ChatView
      key={chatDraftKey(userId, activeConvo.jobId, activeConvo.otherUserId)} // MNO-01: each chat has its own box, menus and scroll place
      activeConvo={activeConvo}
      onCloseThread={closeThread}
      keyboardInset={keyboardInset}
      isOtherOnline={isOtherOnline}
      isOtherTyping={isOtherTyping}
      broadcastTyping={broadcastTyping}
      messages={messages}
      userId={userId}
      chatLoadError={chatLoadError}
      chatLoading={chatLoading}
      onRetryLoad={() => openConvo(activeConvo)}
      hasMoreMessages={hasMoreMessages}
      loadingMore={loadingMore}
      loadOlderMessages={loadOlderMessages}
      onRefreshThread={refreshActiveThread}
      sendMessage={sendMessage}
      retryMessage={retryMessage}
      chatContainerRef={chatContainerRef}
      bottomRef={bottomRef}
      setReportTarget={setReportTarget}
      setBlockTarget={setBlockTarget}
      setDeleteMessageConfirm={setDeleteMessageConfirm}
      onEditMessage={editMessage}
      onToggleMute={handleToggleMute}
      onSnoozeMute={handleSnoozeMute}
      onUnmute={handleUnmute}
      jobSystemEvents={jobSystemEvents}
      embedded={twoPane}
    />
  ) : deepLinkJobId && deepLinkUserId && !deepLinkSettled && !loadError ? <ChatOpeningPane embedded={twoPane} /> : null; // FTU-0456: never the empty inbox while a tapped thread opens

  return (
    <>
      {/* TWO PANES ON A WIDE DESKTOP, ONE THREAD AT A TIME EVERYWHERE ELSE (owner,
          2026-10-20, board 38). This overrides the 2026-09-11 rule ("when a message
          is selected, i think it should be the full page ... its being cut off"),
          which removed an older 340px split. The owner's condition stands: the chat
          is NEVER cut off. So the split only exists where the chat keeps >= 480px
          (useTwoPane: sidebar and padding 298 + list 360 + 480 => from 1140px); below that,
          desktop and phone alike keep the list -> full chat swap, and back returns
          to the list. The list pane is 360px; the open deal room takes the rest. */}
      {twoPane ? (
        <MessagesTwoPane list={listEl} chat={chatEl} hasConversations={conversations.length > 0} empty={!loading && !loadError && allConversations?.length === 0} />
      ) : !chatEl ? (
        <SectionBoundary label={wordInLang("sys.sect.conversations", "conversations")} alone>{listEl}</SectionBoundary>
      ) : (
        <SectionBoundary label={wordInLang("sys.sect.thisConversation", "this conversation")} alone>{chatEl}</SectionBoundary>
      )}

      {reportTarget && (
        <ReportDialog
          open={!!reportTarget}
          onClose={() => setReportTarget(null)}
          reportedType={reportTarget.type}
          reportedId={reportTarget.id}
        />
      )}

      {blockTarget && (
        <BlockUserDialog
          open={!!blockTarget}
          onClose={() => setBlockTarget(null)}
          blockedUserId={blockTarget.id}
          blockedUserName={blockTarget.name}
          onMuteInstead={blockTarget.muteInstead} // F428: the first button, where the chat can be muted instead
          onBlocked={() => {
            // Drop the conversation locally and exit chat view
            setConversations((prev) => prev.filter((c) => c.otherUserId !== blockTarget.id));
            if (userId) dropUnsentChats(userId, (c) => c.otherUserId === blockTarget.id); // F3: or an unsent message brings the row back
            // The same single exit as the back button, or the `?chat=1` flag outlives the thread again.
            if (activeConvo?.otherUserId === blockTarget.id) closeThread();
          }}
          // Block-and-report combo: after the block succeeds, open the multi-step Report dialog so the trust team
          // gets a flag in the same gesture. Captures the user id before clearing `blockTarget` (stable report target).
          onReportAndBlock={() => {
            const id = blockTarget.id;
            setBlockTarget(null);
            setReportTarget({ type: "user", id });
          }}
        />
      )}

      {/* Archive confirmation (renamed from "Hide", 2026-11-20): nothing is removed; the thread moves to Archived and comes back on a new message.
          Deep audit 11-22 #147: so its button is the olive one (bark), never the red of Delete for me or Block. */}
      <BrandConfirmDialog
        open={!!deleteConvoConfirm}
        onOpenChange={(o) => { if (!o) setDeleteConvoConfirm(null); }}
        title={t("msg.hideConvoTitle")}
        description={
          // Q335: a deleted account can never send again, so "it'll come back
          // if they send you a new message" would be false for that thread.
          deleteConvoConfirm?.otherUserId === null
            ? t("msg.hideDeletedBody")
            : t("msg.hideBody", { name: deleteConvoConfirm?.otherUserName ?? t("msg.thisPerson") })
        }
        primaryLabel={t("msg.hide")}
        primaryTone="bark"
        onPrimary={() => deleteConvoConfirm && archiveConversationLocal(deleteConvoConfirm)}
        secondaryLabel={t("msg.cancel")}
      />

      {/* Batch archive confirmation: the multi-select variant of the one above, one combined confirm. */}
      <BrandConfirmDialog
        open={!!batchArchiveConfirm}
        onOpenChange={(o) => { if (!o) setBatchArchiveConfirm(null); }}
        title={(batchArchiveConfirm?.length ?? 0) === 1 ? t("msg.hideOneTitle") : t("msg.hideNTitle", { n: batchArchiveConfirm?.length ?? 0 })}
        description={
          // Q335: a deleted account can never send again, so "comes back if
          // that person sends you a new message" was false for its thread
          // (measured on prod 2026-10-07: the batch dialog promised it for a
          // "Former member" thread; the single-hide dialog already said
          // Recently Deleted).
          batchArchiveConfirm?.every((c) => c.otherUserId === null)
            ? t("msg.batchDeleted")
            : batchArchiveConfirm?.some((c) => c.otherUserId === null)
              ? t("msg.batchMixed")
              : t("msg.batchBody")
        }
        primaryLabel={t("msg.hide")}
        primaryTone="bark"
        onPrimary={confirmBatchArchive}
        secondaryLabel={t("msg.cancel")}
      />

      {deleteForMeDialog}{inbox.talkSheet}
      <DeleteMessageConfirm messageId={deleteMessageConfirm} otherUserName={activeConvo?.otherUserName} onClose={() => setDeleteMessageConfirm(null)} onDelete={deleteMessage} />
    </>
  );
};
// /messages is the Inbox (owner 11-15): ?tab=notifications draws Notifications, anything else this page.
export default withInbox(Messages);
