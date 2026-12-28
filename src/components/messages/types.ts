/**
 * Shared types for the Messages page and its extracted sub-components.
 * Lives in a leaf module so both the page and the component depend on it
 * (rather than a component reaching back into the page).
 */

export type Message = {
  id: string;
  job_id: string;
  sender_id: string;
  receiver_id: string | null;
  content: string;
  read: boolean;
  /** When `read` was set. Absent on older rows written before this column
   *  existed and on unread messages — see
   *  supabase/migrations/20260830233932_add_messages_read_at.sql. */
  read_at?: string | null;
  created_at: string;
  /** Set by a server-side trigger the first time the sender edits `content`.
   *  Null on never-edited messages. See
   *  supabase/migrations/20260831003117_add_message_editing.sql. */
  edited_at?: string | null;
  attachment_url: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
  /** Duration in seconds — only set for audio/voice-note messages. */
  attachment_duration: number | null;
  /** Message this one replies to, or null. FK is ON DELETE SET NULL, so a
   *  reply survives its parent being deleted — it just stops quoting. */
  reply_to_id?: string | null;
  /**
   * Optimistic-send bookkeeping. Absent on rows loaded from the DB or
   * received over realtime — present only on bubbles the local user has
   * just sent and that have not yet been confirmed by the server.
   *
   * - `clientId`: a client-generated nonce that survives reconciliation.
   *   It lets the realtime INSERT echo of our own message be matched back
   *   to the optimistic bubble so we don't render a duplicate.
   * - `sendStatus`: `"sending"` while the insert is in flight, `"failed"`
   *   if it errored (the bubble offers a retry), `"refused"` if the server
   *   refused it for a reason a retry cannot fix (the thread closed 24h
   *   after completion, or the receiver gate refuses this recipient; no
   *   retry offered). Confirmed messages leave this
   *   `undefined`.
   */
  clientId?: string;
  /** The stored row's copy of that nonce (`messages.client_id`): how a kept unsent message learns it did arrive. */
  client_id?: string | null;
  sendStatus?: "sending" | "failed" | "refused";
  /**
   * Why the server refused the send, when a trigger on messages said so
   * (src/lib/messageSendRefusal.ts, Q998). The bubble names it instead of a
   * bare "Not Sent". Cleared when a retry starts.
   */
  failReason?: import("@/lib/messageSendRefusal").SendRefusalKind | "file_gone";
  /**
   * JOB-603: the server's content scan hid this row from its receiver (scan_message_content). The read policy shows
   * it only to its sender, whose bubble then says the other person didn't get it instead of reading as delivered.
   */
  flagged_hidden?: boolean | null;
  /**
   * True for DB-generated status-change notifications (sender_id is NULL).
   * These render as centered italic pills in the thread instead of chat
   * bubbles. Never set on messages created by a human sender.
   */
  is_system?: boolean;
  /** Set on a "Louisiana Helpr Team" thread row (its `job_id` is then the
   *  `team:<user>` sentinel, see src/lib/teamThread.ts). */
  team_thread_user_id?: string | null;
};

export type Conversation = {
  otherUserId: string | null;
  otherUserName: string;
  otherUserAvatarUrl?: string | null;
  jobTitle: string;
  /** The job's first photo (`jobs.photos[0]`), the row's leading picture (F421, owner 11-11: title first, with
      its photo). Null when the job has none or its row is hidden from the viewer; the row then shows the avatar. */
  jobPhotoUrl?: string | null;
  jobId: string;
  /** Job status — surfaced as a chip in the chat header so participants
      see at a glance whether they're discussing an open posting, an
      awarded job, or a completed one. */
  jobStatus?: string | null;
  /** JOB-537: the job's date (`jobs.date_needed`, YYYY-MM-DD, Louisiana's calendar). The chat's On my way chip shows
      only on the job day. Null when the job row is hidden from the viewer. */
  jobDateNeeded?: string | null;
  /** The job is a listing that expired with no Helpr hired (isExpiredListing). It is never shown as Cancelled: the
      poster reads "Expired", everyone else "Closed" (src/lib/expiredListingInThread.ts). */
  jobExpired?: boolean;
  /** When this thread closes to new messages, as reported by the server's
      `get_messaging_closes_at` — the same instant the messages INSERT policy
      starts refusing. TWO ways a thread gets one (migration 20260919220233):
      24h after the job was COMPLETED, or, for a CANCELLED job, the moment of
      cancellation — already in the past, so the thread is closed on arrival.
      Null/absent when the job is neither completed nor cancelled, when the
      caller is not a party to it, or when the RPC is not deployed.

      Also the age anchor for the All tab's auto-hide rule
      (components/messages/threadAgeOut.ts), which is why "absent" must keep
      meaning "never hidden".
      See src/lib/messagingLockout.ts. */
  messagingClosesAt?: string | null;
  /** Set when a send in this thread was refused by the server's receiver gate
      (`can_send_message_to_in_job`: only the poster may message applicants
      and an offered Helpr). Flips the composer to its read-only notice.
      See src/lib/recipientGate.ts. */
  recipientRestricted?: boolean;
  /** Set when a send in this thread was refused because someone in it is no
      longer on the job ('self': the viewer; 'other': the person they are
      talking to). Owner decision 2026-09-25: messaging closes both ways once
      someone is off a job. Flips the composer to its read-only notice.
      See src/lib/offJobGate.ts. */
  offJobState?: "self" | "other" | null;
  /** The job's poster (`jobs.customer_id`); null for an ownerless job. The
      receiver gate asks "may I reach the poster?" as its control, so a false
      answer is only blamed on the recipient rule when the caller can still
      post at all. */
  posterId?: string | null;
  /** True when the current user posted the job — drives poster-specific
      quick reply set in the chat composer. */
  viewerIsPoster?: boolean;
  /** FTU-0463: the other person in the thread is the job's hired Helpr (`jobs.helper_id`). The poster's door and
      address quick replies show only to them, never to an applicant. */
  otherIsHiredHelper?: boolean;
  /** True when the current user is the job's assigned (`helper_id`) or
      offered (`offered_to_helper_id`) helper. Mirrors case 2 of the
      `can_message_in_job` RLS check, so the client's poster-first lock
      cannot be stricter than the server's own rule. */
  viewerIsAssignedHelper?: boolean;
  /** JOB-551: the viewer is the Helpr a direct offer is waiting on (offered, not yet hired, job still open). The
      empty thread then says "Ask anything before you accept." instead of "Say hello." */
  viewerIsOfferedHelper?: boolean;
  /** MNO-05: this chat's newest message that never reached the server (messagesData/unsent.ts). */
  notSent?: { text: string; mime: string | null };
  lastMessage: string;
  lastAt: string;
  unread: number;
  /** Sender of the last message — drives the iMessage-style "You: " prefix
      on the preview row when the current user sent it. */
  lastMessageSenderId?: string | null;
  /** Storage path of the last-message attachment (NOT a URL — resolved via
      `getMessageAttachmentSignedUrl` at render time). Only set when the
      last message carried an attachment. */
  lastMessageAttachmentPath?: string | null;
  /** MIME of the last-message attachment. Used with `isImageMime` to
      decide whether to render a thumbnail preview vs treat as a file. */
  lastMessageAttachmentMime?: string | null;
  /** True when the last row is a stored job-status line (is_system), so the list translates it. */
  lastMessageIsSystem?: boolean;
  /** Pre-resolved signed URL for the last-message image thumbnail, when
      `lastMessageAttachmentPath` points at an image attachment. Batched
      with `createSignedUrls` in `loadConversations` so the inbox doesn't
      fire one round-trip per row (N+1 across image-last-message threads).
      Stays absent for text-only or non-image attachments. */
  lastMessageAttachmentSignedUrl?: string | null;
  /** True when the current user has muted this thread — drives a
      bell-slash icon on the row and a "Muted" pill in the chat header.
      Resolved in batch from `get_muted_threads` per `loadConversations`. */
  isMuted?: boolean;
  /** When the mute ends. `null` (with `isMuted = true`) means muted
      forever; a future ISO timestamp means muted until that moment
      ("snoozed"). Used to render "Muted for 8h" copy and to flip
      `isMuted` back to false once the snooze expires locally. */
  muteUntil?: string | null;
  /** The other user's activity band from `get_user_last_active`
      (20261108001932: a coarse band, never a sign-in time). The row no
      longer shows it (F421, owner 11-11 dropped "Active today"). Null when the RPC is undeployed (PGRST202) or
      gave no band (no sign-in in 7 days, blocked, suspended, test user). */
  otherUserActiveBand?: import("@/lib/activeBand").ActiveBand | null;
  /** Present only on a "Louisiana Helpr Team" thread (no job; `jobId` is the
      `team:<user>` sentinel). Job-scoped features (status, lockout, mute, pin,
      archive, reactions, attachments, report/block) are off there.
      See src/lib/teamThread.ts. */
  teamThread?: import("@/lib/teamThread").TeamThreadSide;
};
