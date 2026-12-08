/**
 * FTU-1645: Resolve or Dismiss on a ticket nobody answered used to close it in
 * silence (the reporter-outcome trigger skips support tickets). Now it opens
 * the reply composer with this note and "Mark resolved" ticked, so the member
 * hears back; a ticket that was answered, or has no one to reach, closes as
 * before. Its own module so AdminSupport stays under the size ratchet.
 *
 * The status the admin picked rides with the draft: a drafted Dismiss that
 * goes out closed is set to 'dismissed' after the send (the reply function
 * only knows 'resolved'), so it lands in the Dismissed tab. While the draft is
 * open the button reads "... without reply" and closes quietly (spam).
 */
import { useState } from "react";
import { CheckCircle2, Clock } from "lucide-react";
import type { SupportQueueFilter } from "./adminQueueKeys";

export const SUPPORT_CLOSE_DRAFT = "Thanks for writing in. We've closed this request. If you still need help, just write back and we'll pick it up.";

/** The status pills, in order (Dismissed added by FTU-1645). */
export const SUPPORT_FILTER_PILLS = [
  { value: "pending", label: "Pending", icon: Clock },
  { value: "resolved", label: "Resolved", icon: CheckCircle2 },
  { value: "dismissed", label: "Dismissed", icon: undefined },
  { value: "all", label: "All", icon: undefined },
] as const satisfies readonly { value: SupportQueueFilter; label: string; icon?: unknown }[];

export function useSupportCloseDraft(opts: {
  /** null = replies not known (load failed): close as before, never guess. */
  replyCount: (ticketId: string) => number | null;
  close: (ticketId: string, status: "dismissed" | "resolved") => void;
}) {
  type Status = "dismissed" | "resolved";
  const [closeDraft, setCloseDraft] = useState<{ id: string; nonce: number; status: Status } | null>(null);
  const draftOpen = (ticketId: string) => closeDraft?.id === ticketId;
  const closeOrDraft = (ticketId: string, reachable: boolean, status: Status) => {
    if (!draftOpen(ticketId) && reachable && opts.replyCount(ticketId) === 0) {
      setCloseDraft({ id: ticketId, nonce: Date.now(), status });
      return;
    }
    if (draftOpen(ticketId)) setCloseDraft(null);
    opts.close(ticketId, status);
  };
  /** After a reply on this ticket: `closed` = the send marked it resolved. */
  const afterSent = (ticketId: string, closed?: boolean) => {
    if (!closeDraft || closeDraft.id !== ticketId) return;
    setCloseDraft(null);
    if (closed && closeDraft.status === "dismissed") opts.close(ticketId, "dismissed");
  };
  const closeLabel = (ticketId: string, status: Status) =>
    `${status === "dismissed" ? "Dismiss" : "Resolve"}${draftOpen(ticketId) ? " without reply" : ""}`;
  const openWithFor = (ticketId: string) =>
    closeDraft?.id === ticketId ? { text: SUPPORT_CLOSE_DRAFT, nonce: closeDraft.nonce } : undefined;
  return { closeOrDraft, openWithFor, afterSent, closeLabel };
}
