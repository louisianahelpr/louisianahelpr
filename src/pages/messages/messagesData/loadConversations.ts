import { readOlderConversations } from "@/lib/olderConversations";
import { jobIsExpiredListing } from "@/lib/expiredListingInThread";
import type { MutableRefObject } from "react";
import { formatName } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { report } from "@/lib/errorLogger";
import { toast } from "sonner";
import { wordInLang } from "@/lib/i18n/inLang";
import { getMessageAttachmentSignedUrls, isImageMime } from "@/lib/messageAttachments";
import { getMutedThreadMap, threadMuteKey } from "@/lib/threadMutes";
import { fetchMessagingClosesAt } from "@/lib/messagingLockout";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import { fetchMessageThreadJobTitles } from "@/lib/messageThreadJobTitles";
import type { Conversation, Message } from "@/components/messages/types";
import { FORMER_MEMBER_LABEL } from "@/lib/deletedPerson";
import { fetchCounterpartyDeleted } from "@/lib/deletedCounterparty";
import {
  TEAM_THREAD_AVATAR,
  TEAM_THREAD_NAME,
  isTeamThreadKey,
  normalizeMessageRow,
  teamThreadKey,
  teamUserIdFromKey,
} from "@/lib/teamThread";
import { groupThreads, inboxShowsRow, threadUnread, unreadRowsQuery } from "@/lib/unreadConversations";
import { loadModule, untilReload } from "@/lib/loadModule";
import { fetchActiveBands } from "@/lib/activeBand";

// Loaded alone, then called: work chained straight onto import() runs inside Vite's preload wrapper, where a
// failure reads as a broken chunk (dynamicImportThenDoesNoWork).
const userBlocks = () => loadModule(() => import("@/lib/userBlocks"));

/**
 * The inbox row for a "Louisiana Helpr Team" thread. On the user's side it is
 * the team (name, app icon, no presence); on the staff side it is the person.
 * None of the job fields exist: no status chip, no lockout, no mute.
 */
function teamConversation({
  uid,
  teamUser,
  otherUserId,
  staffSideProfile,
  messages,
}: {
  uid: string;
  teamUser: string;
  otherUserId: string | null;
  staffSideProfile: ResolvedProfile | undefined;
  messages: Message[];
}): Conversation {
  const viewerIsStaff = teamUser !== uid;
  const last = messages[0];
  return {
    otherUserId,
    otherUserName: viewerIsStaff ? staffSideProfile?.name || UNRESOLVED_PERSON : TEAM_THREAD_NAME,
    otherUserAvatarUrl: viewerIsStaff ? staffSideProfile?.avatarUrl ?? null : TEAM_THREAD_AVATAR,
    jobTitle: viewerIsStaff ? `${TEAM_THREAD_NAME} conversation` : "Direct message",
    jobId: teamThreadKey(teamUser),
    jobStatus: null,
    lastMessage: last?.content ?? "",
    lastAt: last?.created_at ?? new Date().toISOString(),
    unread: threadUnread(messages, uid),
    lastMessageSenderId: last?.sender_id ?? null,
    lastMessageAttachmentPath: null,
    lastMessageAttachmentMime: null,
    lastMessageAttachmentSignedUrl: null,
    isMuted: false,
    muteUntil: null,
    otherUserActiveBand: null,
    teamThread: { userId: teamUser, viewerIsStaff },
  };
}

/**
 * The thread a `?teamThread=<user>` link opens when the inbox has no such
 * thread yet: only ever the STAFF side starting one (a user has no team thread
 * until staff writes, and the send RPC is admin-only server-side).
 */
export async function buildTeamThreadPlaceholder(
  uid: string,
  teamUser: string,
): Promise<Conversation | { problem: string }> {
  // Audit 12-1 #66: a notification's dead thread link says so in the member's language.
  if (teamUser === uid) return { problem: wordInLang("dl.noTeamMsg", "There's no message from the Louisiana Helpr Team yet.") };
  // Only staff can read another person's profile row (RLS), so "no row" here
  // means either a gone account or a caller who is not staff: say neither.
  // A direct profiles read, not get_safe_profiles: staff may need to reach a
  // banned or unverified account, which the safe view leaves out. Admin RLS
  // reads every profile; anyone else simply gets no row.
  const res = await supabase
    .from("profiles")
    .select("user_id, full_name, avatar_url")
    .eq("user_id", teamUser)
    .maybeSingle();
  if (res.error) {
    report(res.error, { severity: "warning", tags: { source: "buildTeamThreadPlaceholder" } });
    return { problem: wordInLang("dl.threadFailed", "Couldn’t open that conversation. Try again.") };
  }
  if (!res.data) return { problem: wordInLang("dl.threadGone", "This conversation isn't available.") };
  const profile = indexProfiles([res.data]).get(teamUser);
  return teamConversation({ uid, teamUser, otherUserId: teamUser, staffSideProfile: profile, messages: [] });
}

/**
 * One person, resolved once.
 *
 * The inbox used to build the name and the avatar into two parallel `Map`s.
 * They happened to be filled from the same RPC result, but nothing tied them
 * together — a row could be added to one and missed by the other, and the
 * screen would then show one person's name over another person's face. On a
 * messaging surface that is not a cosmetic bug: the avatar is how you decide
 * who you are talking to. Both fields now come out of a single record, so the
 * two cannot drift apart by construction.
 */
type ResolvedProfile = {
  /** Display name, already run through `formatName` ("Marie H."). */
  name: string;
  /** Photo URL, or null for the initials/gradient fallback. */
  avatarUrl: string | null;
};

/** The house label for someone we genuinely could not resolve. */
const UNRESOLVED_PERSON = formatName(null);

/**
 * Index the `get_safe_profiles` result by BOTH of a person's ids.
 *
 * `profiles.id` (a standalone PK) and `profiles.user_id` (the auth id) are
 * different uuids for the same human. A message's `sender_id` / `receiver_id`
 * is supposed to be the auth id. Until 2026-09-24 those columns carried no
 * foreign key, so profile ids occurred in the wild (a seeded thread keyed that
 * way). Both now reference auth.users (sender CASCADE, receiver SET NULL; Q262),
 * so this second key is for history, not new rows.
 * Looking up such a thread by auth id alone found nothing, and the row fell
 * through to a literal "User" with no avatar.
 *
 * Keying the map by both ids resolves the thread whichever id it holds, and —
 * because both keys point at the SAME `ResolvedProfile` — the name and the
 * avatar still come from one row.
 *
 * `profile_id` is a newer column on the RPC. During the window between a merge
 * and the migration finishing its deploy the field is simply absent, which the
 * guard below treats as "no second key" rather than crashing.
 */
function indexProfiles(
  rows: Array<{
    user_id?: string | null;
    profile_id?: string | null;
    full_name?: string | null;
    avatar_url?: string | null;
  }> | null,
): Map<string, ResolvedProfile> {
  // TWO PASSES, deliberately. A single shared map with unconditional
  // `.set(user_id, …)` then `.set(profile_id, …)` calls is order-dependent:
  // if row A's user_id equals row B's profile_id (the exact collision F-1
  // found — Audit Helper's auth id IS Eli Thibodeaux's profiles.id), whichever
  // `.set()` ran last silently overwrote the other, keyed on RPC row order,
  // not on which key is the real answer. That is how this same bug reached
  // Messages: this thread's counterpart resolved to Eli instead of Audit
  // Helper. `user_id` is always the authoritative key for `otherUserId`
  // lookups; `profile_id` is a fallback for rows that only exist to serve
  // legacy profile-id-as-sender_id threads (see the comment above), so it
  // must never be allowed to clobber a real user_id entry.
  const byId = new Map<string, ResolvedProfile>();
  for (const p of rows ?? []) {
    if (!p.user_id) continue;
    byId.set(p.user_id, { name: formatName(p.full_name), avatarUrl: p.avatar_url ?? null });
  }
  for (const p of rows ?? []) {
    if (!p.profile_id || byId.has(p.profile_id)) continue;
    byId.set(p.profile_id, { name: formatName(p.full_name), avatarUrl: p.avatar_url ?? null });
  }
  return byId;
}

/** The newest messages the inbox reads at once; older threads come through readOlderConversations. */
const INBOX_WINDOW = 200;

/**
 * The inbox loader for the Messages page. It owns the 200-row `messages`
 * fetch, the batched profile / job / mute / last-active / signed-URL RPCs, and
 * the conversation de-duplication. Every Supabase query, its error handling,
 * and every "why" comment are preserved from the original hook body.
 *
 * This is a PURE fetcher — it takes a uid and returns rows. It is the
 * `queryFn` behind `queryKeys.messages.conversations(uid)` (see
 * `useMessagesData`), which is what lets the inbox paint from cache the
 * instant the user re-enters the tab instead of blanking to a skeleton and
 * refetching from scratch on every visit.
 *
 * Two consequences of being a queryFn rather than a setState-driven loader:
 *
 *  - The primary `messages` read goes through `unwrap()`. A failure throws,
 *    React Query flips the query to its error state, and the page renders its
 *    recoverable ErrorState — instead of the old `setLoadError(true)` path
 *    (and never the misleading "No messages yet" empty state).
 *  - The local-archive filter is NOT applied here. This returns the full
 *    conversation list; `useMessagesData` derives the visible inbox from it.
 *    Deep links must be resolvable against threads the user has archived
 *    locally, which the pre-cache code did by matching against this same
 *    unfiltered list.
 */
/**
 * UI-05 (audit 12-25): the one read that waited for all the others, my whole list of applications (up to a round of its
 * own, 335 rows on the test Helpr), no longer holds the list back. The conversations are answered at once with the jobs
 * already `known` from the last load, and `found` hears of the rest when that read lands.
 */
export type HiredJobsLater = { known: ReadonlySet<string>; found: (jobIds: ReadonlySet<string>) => void };

export async function fetchConversations(
  uid: string,
  thumbWarningShown: MutableRefObject<boolean>,
  hiredLater?: HiredJobsLater,
): Promise<Conversation[]> {
  // The blocked-user set is only used to FILTER the fetched rows (below) —
  // it is never needed to issue the messages query, whose only argument is
  // `uid`. Awaiting it first (as this used to) put the dynamic import's
  // chunk fetch AND a full network round in front of the inbox's own query,
  // for no reason. Both now fly together: one round instead of two
  // (~215ms measured RTT), a third off the inbox's time-to-first-paint.
  const blockedPromise = userBlocks().then((m) =>
    m ? m.getBlockedUserIds(uid) : untilReload(),
  );
  // It can reject while the inbox read below is still in flight: mark it handled now; the await below still
  // throws it into the query (B68, review note on 8013c7a053).
  blockedPromise.catch(() => { /* handled by the await below */ });

  // unwrap: a failed inbox fetch must surface as the query's error state
  // (→ recoverable ErrorState), never fall through to "No messages yet".
  // NOID-20 (lead 2026-10-31): the unread rows the nav badge counts (unreadRowsQuery) fly beside the newest-200
  // window and are merged into it, so every thread the badge counts is a thread this inbox shows and marks.
  const [msgsRes, unreadRes] = await Promise.all([
    supabase
      .from("messages")
      .select("*")
      .or(`sender_id.eq.${uid},receiver_id.eq.${uid}`)
      .order("created_at", { ascending: false })
      .limit(INBOX_WINDOW),
    unreadRowsQuery(uid, "*"),
  ]);

  const blockedSet = await blockedPromise;
  // A team-thread row's NULL job becomes its `team:<user>` key here, once, so
  // the grouping below treats it like any other thread (src/lib/teamThread.ts).
  const windowRows = unwrap(msgsRes) ?? [];
  const seen = new Set(windowRows.map((m) => m.id));
  const olderUnread = (unwrap(unreadRes) as unknown as typeof windowRows | null ?? []).filter((m) => !seen.has(m.id));
  // FTU-0475: a full window means older threads may exist; the pages the member asked for join it here.
  const olderThreads = windowRows.length < INBOX_WINDOW
    ? []
    : ((await readOlderConversations(uid, windowRows[windowRows.length - 1].created_at)) as typeof windowRows);
  const held = new Set([...seen, ...olderUnread.map((m) => m.id)]);
  const msgs = [...windowRows, ...olderUnread, ...olderThreads.filter((m) => !held.has(m.id))]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .map(normalizeMessageRow);

  if (msgs.length === 0) return [];

  // The inbox's hide rules (system rows, rows the server hid from me, blocked senders; Team rows pass a block):
  // one copy, shared with the nav badge (src/lib/unreadConversations.ts).
  const filteredMsgs = msgs.filter((m) => inboxShowsRow(m, uid, blockedSet));

  // The inbox's threads (job + the other person; one Team thread per user), the same grouping the badge counts.
  const convoMap = groupThreads(filteredMsgs, uid);

  // Q262: the deleted-account thread has no person to resolve; the profile,
  // last-active and mute reads are asked only about real ids.
  const otherIds = [
    ...new Set(
      [...convoMap.values()]
        .map((c) => c.otherUserId)
        .filter((id): id is string => id !== null),
    ),
  ];
  // Q1591 (a): the people this viewer talks to as STAFF in a team thread. Their
  // names come from a direct profiles read (admin RLS reads every row), not
  // get_safe_profiles, which leaves banned and unverified accounts out: staff
  // must still see who a banned person is (the ?teamThread= placeholder does
  // the same). Anyone else gets no row and the house fallback label.
  const staffTeamUsers = [
    ...new Set(
      [...convoMap.values()]
        .map((c) => teamUserIdFromKey(c.jobId))
        .filter((t): t is string => t !== null && t !== uid),
    ),
  ];
  // Team threads have no job: never ask a job-scoped read about their key.
  const jobIds = [...new Set([...convoMap.values()].map((c) => c.jobId))].filter(
    (id) => !isTeamThreadKey(id),
  );

  // Collect the image-attachment paths up-front so we can batch the
  // signed-URL resolution into ONE `createSignedUrls` call alongside
  // the profile / job RPCs — replaces N per-row round-trips that
  // <LastMessageImageThumb> used to fire on mount (N+1 across every
  // image-last-message conversation in the inbox).
  const imageThumbPaths: string[] = [];
  for (const v of convoMap.values()) {
    const last = v.messages[0];
    if (last.attachment_url && isImageMime(last.attachment_mime)) {
      imageThumbPaths.push(last.attachment_url);
    }
  }

  // Bulk mute lookup runs alongside profile/job/thumb fetches so the
  // inbox renders muted-bell badges in one round-trip, not N. Falls
  // back to a local-storage mirror inside `getMutedThreadSet` when the
  // RPC isn't deployed yet (PGRST202) — feature degrades quietly,
  // never crashes.
  const mutePairs = [...convoMap.values()].flatMap((v) =>
    v.otherUserId === null || isTeamThreadKey(v.jobId) ? [] : [{ jobId: v.jobId, otherUserId: v.otherUserId }],
  );
  // Bulk activity-band lookup runs alongside the other inbox RPCs so
  // every row's "Active today" label is resolved in one round-trip per
  // 200 people instead of N (get_user_last_active, coarse band only,
  // 20261108001932); a failed read just shows no label.
  const [profilesRes, jobsRes, thumbUrlMap, mutedMap, lastActiveRes, closesAtMap, offerTargets, staffSideRes, threadTitles] = await Promise.all([
    supabase.rpc("get_safe_profiles", { user_ids: otherIds }),
    // No offered_to_helper_id here: it is not selectable (20260915045110,
    // owner decision 2026-09-14). Whether *I* am a job's offeree comes from
    // get_job_offer_targets, which answers only the poster and the offeree.
    // `photos`: the row leads with the job's first photo (F421, owner 11-11: title first, with its photo).
    supabase.from("jobs").select("id, title, status, customer_id, helper_id, cancelled_by, cancellation_reason, photos, date_needed").in("id", jobIds),
    getMessageAttachmentSignedUrls(imageThumbPaths),
    getMutedThreadMap(uid, mutePairs),
    fetchActiveBands(otherIds),
    // 24h post-completion lockout: when each thread closes, from the server.
    // Degrades to "no lockout shown" on PGRST202 (see messagingLockout.ts).
    fetchMessagingClosesAt(jobIds),
    fetchJobOfferTargets(jobIds),
    staffTeamUsers.length === 0
      ? Promise.resolve({ data: [], error: null })
      : supabase.from("profiles").select("user_id, full_name, avatar_url").in("user_id", staffTeamUsers),
    // NOID-20: the title for a thread whose job row security now hides from me (a participant only).
    fetchMessageThreadJobTitles(jobIds),
  ]);
  const activeBands = lastActiveRes.bands;

  // If we asked for image thumbs but some paths didn't resolve, the
  // inbox degrades to text-only for those rows. Surface a one-time,
  // non-blocking warning rather than leaving silent blank thumbnails.
  const uniqueThumbPaths = new Set(imageThumbPaths.filter(Boolean));
  if (uniqueThumbPaths.size > 0 && !thumbWarningShown.current) {
    const anyResolved = [...uniqueThumbPaths].some((p) => thumbUrlMap[p]);
    if (!anyResolved) {
      thumbWarningShown.current = true;
      // Audit 12-1 #47: in the member's language (esChatParts "cp.thumbsFailed").
      toast.warning(wordInLang("cp.thumbsFailed", "Couldn’t load image previews. Your messages are intact."));
    }
  }

  // unwrap: identity is not enrichment. `profilesRes.data?.map(...) || []` used
  // to swallow a failed RPC into an inbox where every thread was named "User" —
  // a screen that looks loaded but tells you nothing about who you are talking
  // to, and the exact mechanism that hid this whole class of bug. A failure now
  // flips the query to its error state and the page offers a retry.
  const profileMap = indexProfiles(unwrap(profilesRes));
  const staffSideMap = indexProfiles(unwrap(staffSideRes));
  // Job titles ARE enrichment — a thread with a "Job" placeholder title is
  // still usable, so a failed jobs read degrades rather than blanking the
  // inbox. But it is reported, never silently dropped.
  if (jobsRes.error) {
    report(jobsRes.error, {
      severity: "warning",
      tags: { source: "loadConversations.jobs" },
    });
  }
  const jobMap = new Map(jobsRes.data?.map((j) => [j.id, { title: j.title, photo: j.photos?.[0] ?? null, status: j.status, dateNeeded: j.date_needed ?? null, expired: jobIsExpiredListing(j), customer_id: j.customer_id, helper_id: j.helper_id, offered_to_helper_id: offerTargets.get(j.id) ?? null }]) || []);

  // #22: jobs whose row I cannot read and that are not offered to me: am I the hired Helpr there?
  const hiredRead = fetchJobsIAmHiredOn(uid, jobIds.filter((id) => !jobMap.has(id) && offerTargets.get(id) !== uid));
  // It never rejects: a failed read is reported there and answers an empty set.
  if (hiredLater) void hiredRead.then((ids) => { if (ids.size > 0) hiredLater.found(ids); });
  const hiredUnseen = hiredLater ? hiredLater.known : await hiredRead;

  const convos: Conversation[] = [...convoMap.entries()].map(([, v]) => {
    const last = v.messages[0];
    const teamUser = teamUserIdFromKey(v.jobId);
    if (teamUser !== null) {
      return teamConversation({
        uid,
        teamUser,
        otherUserId: v.otherUserId,
        // The staff side sees the person it is talking to: the thread's user,
        // read directly (Q1591 (a)), so a banned or unverified one is named.
        staffSideProfile:
          staffSideMap.get(teamUser) ?? (v.otherUserId === null ? undefined : profileMap.get(v.otherUserId)),
        messages: v.messages,
      });
    }
    const lastIsImage = !!last.attachment_url && isImageMime(last.attachment_mime);
    // ONE lookup backs both the name and the face. The old code read two
    // separate maps here, which is how a row could show one person's name
    // beside another person's avatar.
    const otherDeleted = v.otherUserId === null;
    const other = v.otherUserId === null ? undefined : profileMap.get(v.otherUserId);
    const muteKey = v.otherUserId === null ? null : threadMuteKey(v.jobId, v.otherUserId);
    return {
    otherUserId: v.otherUserId,
    // Only genuinely unresolvable people (deleted, banned, never approved)
    // reach the fallback now, and they get the house label rather than the
    // bare word "User".
    // Q262: the deleted-account thread says so plainly.
    otherUserName: otherDeleted ? FORMER_MEMBER_LABEL : other?.name || UNRESOLVED_PERSON,
    otherUserAvatarUrl: other?.avatarUrl ?? null,
    jobTitle: jobMap.get(v.jobId)?.title || threadTitles.get(v.jobId) || "Untitled job",
    jobPhotoUrl: jobMap.get(v.jobId)?.photo ?? null,
    jobId: v.jobId,
    jobStatus: jobMap.get(v.jobId)?.status ?? null,
    jobDateNeeded: jobMap.get(v.jobId)?.dateNeeded ?? null,
    jobExpired: jobMap.get(v.jobId)?.expired ?? false,
    messagingClosesAt: closesAtMap.get(v.jobId) ?? null,
    // Track whether the current user is the poster on this job so the
    // chat can render poster-specific quick replies (vs helper-specific).
    viewerIsPoster: jobMap.get(v.jobId)?.customer_id === uid,
    otherIsHiredHelper: v.otherUserId !== null && jobMap.get(v.jobId)?.helper_id === v.otherUserId,
    // The receiver gate's control question (src/lib/recipientGate.ts). Null
    // for an ownerless job (poster deleted).
    posterId: jobMap.get(v.jobId)?.customer_id ?? null,
    // Mirrors case 2 of the `can_message_in_job` RLS check: the helper this
    // job is assigned to, or offered to, is NOT an applicant and must keep a
    // working composer. Without this the poster-first lock outlived
    // acceptance and muted the hired helper mid-job.
    viewerIsAssignedHelper:
      !!uid &&
      (jobMap.get(v.jobId)?.helper_id === uid ||
        offerTargets.get(v.jobId) === uid ||
        hiredUnseen.has(v.jobId)),
    viewerIsOfferedHelper:
      !!uid && offerTargets.get(v.jobId) === uid && jobMap.get(v.jobId)?.helper_id !== uid && jobMap.get(v.jobId)?.status === "open",
    lastMessage: last.content,
    lastAt: last.created_at,
    unread: threadUnread(v.messages, uid),
    // Rich-preview metadata for the inbox row: who sent the last
    // message (drives the "You: " prefix) and whether it carried an
    // attachment (drives the image-thumbnail preview).
    lastMessageSenderId: last.sender_id,
    lastMessageAttachmentPath: last.attachment_url,
    lastMessageAttachmentMime: last.attachment_mime,
    lastMessageIsSystem: last.is_system === true,
    // Pre-resolved by the batched createSignedUrls call above so each
    // ConversationRow can render its thumb without its own request.
    // `null` for non-image attachments (row will skip the thumb branch).
    lastMessageAttachmentSignedUrl:
      lastIsImage && last.attachment_url
        ? thumbUrlMap[last.attachment_url] ?? null
        : null,
    // Mute state — resolved from the bulk RPC above. Used by the row
    // (bell-slash icon) and the chat header (Muted pill + toggle copy).
    // `muteUntil` carries the snooze TTL (or null for forever-mute) so
    // the chat header can render "Muted for 8h" without a follow-up read.
    isMuted: muteKey !== null && mutedMap.has(muteKey),
    muteUntil: muteKey === null ? null : mutedMap.get(muteKey)?.until ?? null,
    // Pre-resolved activity band from the batched read above.
    otherUserActiveBand:
      v.otherUserId === null ? null : activeBands.get(v.otherUserId) ?? null,
  };
  });

  convos.sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
  return convos;
}

/**
 * Build the placeholder thread for a `?jobId=&userId=` deep link that has no
 * existing conversation, so the user can start messaging. Extracted verbatim
 * from the tail of the old `loadConversations`. Returns `{ problem }` when the
 * link resolves to a dead thread or the lookup failed; the CALLER toasts it,
 * because the caller builds this in parallel with the confirming inbox refetch
 * (Q380) and a thread that refetch finds must not also show "couldn't open".
 */
/** Audit 11-10 F448: what a chat link addressed to nobody we could talk to says, instead of an empty composer. */
export const CONVERSATION_NOT_FOUND = "We can't find this conversation.";

/**
 * JOB-604: what a chat link to someone on the other side of a block says, or null when there is no block. A failed
 * block read opens the chat as before: enforce_block_on_message_insert still refuses the send, so failing open here
 * costs a refused send, never a message across a block.
 */
async function blockedChatProblem(uid: string, otherId: string): Promise<string | null> {
  try {
    const m = await userBlocks();
    if (!m) return null;
    // The pair is asked about by name: someone who blocked this member before they ever talked is in no list of theirs.
    const [blocked, own] = await Promise.all([m.areUsersBlocked(uid, otherId), m.readUserBlockRows(uid)]);
    const rows = own.data ?? [];
    if (!blocked && !rows.some((r) => r.blocker_id === uid && r.blocked_id === otherId)) return null;
    return rows.some((r) => r.blocker_id === uid && r.blocked_id === otherId)
      ? wordInLang("msg.blocked.you", "You've blocked this person, so this chat is closed.")
      : wordInLang("msg.blocked.other", "This chat is closed.");
  } catch (err) {
    report(err, { severity: "warning", tags: { source: "buildDeepLinkPlaceholder.blocks" } });
    return null;
  }
}

export async function buildDeepLinkPlaceholder(
  uid: string,
  deepLinkJobId: string,
  deepLinkUserId: string,
): Promise<Conversation | { problem: string }> {
  // Audit 11-10 F448: `?chat=<job>&with=<my own id>` used to open an empty "Say hello" thread with me as the
  // other person, a live message box and the wrong price. A thread is one job and one OTHER person; my own id
  // names no conversation, so say so and leave the inbox alone (the caller toasts `problem`).
  if (deepLinkUserId === uid) return { problem: CONVERSATION_NOT_FOUND };
  // JOB-604: the inbox hides a blocked person's thread, so an old bell row or reminder about them lands here. Never an
  // empty chat with a live box the server then refuses; say the chat is closed (and who closed it only to the blocker).
  const blockedProblem = await blockedChatProblem(uid, deepLinkUserId);
  if (blockedProblem) return { problem: blockedProblem };
  // No existing conversation — fetch profile + job to build a
  // placeholder thread so the user can start messaging.
  const [profileRes, jobRes, closesAtMap, offerTargets, threadTitles] = await Promise.all([
    supabase.rpc("get_safe_profiles", { user_ids: [deepLinkUserId] }),
    // offered_to_helper_id via get_job_offer_targets, as in the list path.
    supabase.from("jobs").select("id, title, status, customer_id, helper_id, cancelled_by, cancellation_reason, date_needed").eq("id", deepLinkJobId).maybeSingle(),
    fetchMessagingClosesAt([deepLinkJobId]),
    fetchJobOfferTargets([deepLinkJobId]),
    fetchMessageThreadJobTitles([deepLinkJobId]),
  ]);

  // A FAILED read is not the same fact as an ABSENT row, and the dead-thread
  // guard below cannot tell them apart from `data` alone — two errored reads
  // look exactly like a deleted user plus a deleted job. Surface the error so
  // a transient outage is never reported to the user as "this link is gone".
  const lookupError = profileRes.error ?? jobRes.error;
  if (lookupError) {
    report(lookupError, {
      severity: "warning",
      tags: { source: "buildDeepLinkPlaceholder" },
    });
    return { problem: wordInLang("dl.threadFailed", "Couldn’t open that conversation. Try again.") };
  }

  // Guard: if neither the user profile nor the job record resolved,
  // the deep-link target is a "dead" thread (deleted user + deleted
  // job). Opening it would show "User / Job" placeholders and any
  // send attempt would fail with a FK error — surface a clear error
  // now instead of a silent broken thread.
  const profileFound = !!(profileRes.data?.[0]);
  const jobFound = !!(jobRes.data);
  // #22: the job row is hidden from a Helpr hired through an application until they accept.
  const hiredUnseen = await fetchJobsIAmHiredOn(uid, jobFound || offerTargets.get(deepLinkJobId) === uid ? [] : [deepLinkJobId]);
  if (!profileFound && !jobFound) {
    console.warn("[Messages] deep-link resolved to a dead thread — no profile and no job found", { deepLinkUserId, deepLinkJobId });
    return { problem: wordInLang("dl.linkGone", "This conversation link is no longer available.") };
  }

  // Same one-record rule as the inbox: the placeholder's name and avatar come
  // out of a single resolved profile, keyed by either of the person's two ids
  // (the deep link may carry a `profiles.id`). The old code passed the literal
  // string "User" through `formatName`, which returned it verbatim — that is
  // where the bare "User" in a thread title came from.
  const resolved = indexProfiles(profileRes.data).get(deepLinkUserId);
  // Q333: no profile but the job is still there. If the person DELETED their
  // account (asked of the server: a missing profile is also what a banned or
  // unverified person looks like), the link must open this job's
  // deleted-account thread (`otherUserId: null`, read-only notice), never a
  // live composer addressed to an id that no longer exists. The caller opens
  // the existing deleted-account thread for this job when the inbox has one.
  const counterpartyDeleted =
    !profileFound && (await fetchCounterpartyDeleted(deepLinkJobId, deepLinkUserId)) === true;
  return {
    otherUserId: counterpartyDeleted ? null : deepLinkUserId,
    otherUserName: counterpartyDeleted
      ? FORMER_MEMBER_LABEL
      : resolved?.name || UNRESOLVED_PERSON,
    otherUserAvatarUrl: resolved?.avatarUrl ?? null,
    jobTitle: jobRes.data?.title || threadTitles.get(deepLinkJobId) || "Untitled job",
    jobId: deepLinkJobId,
    jobStatus: jobRes.data?.status ?? null,
    jobDateNeeded: jobRes.data?.date_needed ?? null,
    jobExpired: jobRes.data ? jobIsExpiredListing(jobRes.data) : false,
    messagingClosesAt: closesAtMap.get(deepLinkJobId) ?? null,
    viewerIsPoster: jobRes.data?.customer_id === uid,
    otherIsHiredHelper: !counterpartyDeleted && !!jobRes.data?.helper_id && jobRes.data.helper_id === deepLinkUserId,
    posterId: jobRes.data?.customer_id ?? null,
    // Same rule as the list path above — see the comment there.
    viewerIsAssignedHelper:
      !!uid &&
      (jobRes.data?.helper_id === uid ||
        offerTargets.get(deepLinkJobId) === uid ||
        hiredUnseen.has(deepLinkJobId)),
    viewerIsOfferedHelper:
      !!uid && offerTargets.get(deepLinkJobId) === uid && jobRes.data?.helper_id !== uid && jobRes.data?.status === "open",
    lastMessage: "",
    lastAt: new Date().toISOString(),
    unread: 0,
    lastMessageSenderId: null,
    lastMessageAttachmentPath: null,
    lastMessageAttachmentMime: null,
  };
}

/**
 * Audit 11-20 night #22: the jobs I am HIRED on, read without the jobs row. Row security hides a job from an
 * offered Helpr until they accept (20261120205350), yet can_message_in_job lets them write, and the client may
 * never be stricter than the server. get_jobs_for_my_applications still answers for my own applications (the
 * same fallback DealCard uses). A failed read is reported and leaves the lock as it was.
 */
async function fetchJobsIAmHiredOn(uid: string, jobIds: string[]): Promise<Set<string>> {
  if (jobIds.length === 0) return new Set();
  const { data, error } = await supabase.rpc("get_jobs_for_my_applications");
  if (error) {
    report(error, { severity: "warning", tags: { source: "loadConversations.hiredJobs" } });
    return new Set();
  }
  const wanted = new Set(jobIds);
  return new Set(((data ?? []) as { id: string; helper_id: string | null }[]).filter((j) => wanted.has(j.id) && j.helper_id === uid).map((j) => j.id));
}
