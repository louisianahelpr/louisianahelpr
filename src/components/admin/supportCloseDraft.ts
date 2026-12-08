/**
 * FTU-1645: Resolve or Dismiss on a ticket nobody answered used to close it in
 * silence (the reporter-outcome trigger skips support tickets). Now it opens
 * the reply composer with this note and "Mark resolved" ticked, so the member
 * hears back; a ticket that was answered, or has no one to reach, closes as
 * before. Its own module so AdminSupport stays under the size ratchet.
 */
import { useState } from "react";
import { CheckCircle2, Clock } from "lucide-react";
import type { SupportQueueFilter } from "./adminQueueKeys";

export const SUPPORT_CLOSE_DRAFT = "Thanks for writing in. We've closed this request. If you still need help, reply here and it reopens.";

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
  const [closeDraft, setCloseDraft] = useState<{ id: string; nonce: number } | null>(null);
  const closeOrDraft = (ticketId: string, reachable: boolean, status: "dismissed" | "resolved") => {
    if (reachable && opts.replyCount(ticketId) === 0) {
      setCloseDraft({ id: ticketId, nonce: Date.now() });
      return;
    }
    opts.close(ticketId, status);
  };
  const openWithFor = (ticketId: string) =>
    closeDraft?.id === ticketId ? { text: SUPPORT_CLOSE_DRAFT, nonce: closeDraft.nonce } : undefined;
  return { closeOrDraft, openWithFor };
}
