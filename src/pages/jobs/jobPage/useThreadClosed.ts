import { useQuery } from "@tanstack/react-query";
import { fetchMessagingClosesAt, isThreadClosed } from "@/lib/messagingLockout";

/**
 * JWO-18 (jobs audit 12-27): "Message Eli" on a cancelled job, or one finished more than a day ago, opened a chat with no
 * box to write in. True once the server says this job's chat has closed (get_messaging_closes_at, the read Messages
 * uses), so the button says "See the chat" and steps back into the menu. Read only for a job that can have closed;
 * while it loads, or if it fails, the button stays as it was.
 */
export function useThreadClosed(job: { id: string; status?: string | null } | null | undefined): boolean {
  const over = job?.status === "completed" || job?.status === "cancelled";
  const q = useQuery({
    queryKey: ["job-thread-closes-at", job?.id ?? ""],
    queryFn: async () => (await fetchMessagingClosesAt([job!.id])).get(job!.id) ?? null,
    enabled: over,
    staleTime: 60_000,
  });
  return over && isThreadClosed(q.data);
}
