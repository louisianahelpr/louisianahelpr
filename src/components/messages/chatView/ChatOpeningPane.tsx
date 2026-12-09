import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";
import { Skeleton } from "@/components/ui/skeleton";
import { ChatPaneShell } from "./ChatPaneShell";
import { ChatBubbleSkeleton } from "./ChatTimeline";

/**
 * FTU-0456 (audit 12-03): tapping "Message" on a job or an applicant opens /messages?jobId=…&userId=…. For a thread not
 * in the cache yet, the inbox was drawn while the thread loaded, so a new poster saw "No messages yet" right after
 * the tap, as if it had failed. Until the deep link opens its thread (or gives up), Messages draws this instead: the
 * chat's own shell with a header and bubble placeholders, so the tap reads as "opening".
 */
export function ChatOpeningPane({ embedded }: { embedded: boolean }) {
  const header = (
    <div aria-hidden className="shrink-0 flex items-center gap-3 py-3">
      <Skeleton className="h-10 w-10 rounded-full" style={{ background: "hsl(var(--olivewood) / 0.12)" }} />
      <Skeleton className="h-4 w-32 rounded-ds-md" style={{ background: "hsl(var(--olivewood) / 0.12)" }} />
    </div>
  );
  return (
    <ChatPaneShell embedded={embedded} header={header}>
      <div data-testid="chat-opening" role="status" className="flex-1 min-h-0">
        <span className="sr-only">{t("msg.loading")}</span>
        <ChatBubbleSkeleton />
      </div>
    </ChatPaneShell>
  );
}
