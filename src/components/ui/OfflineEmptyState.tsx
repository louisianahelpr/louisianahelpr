import { WifiOff } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";

/**
 * What a screen shows when it is offline with nothing loaded (Q332, Q571):
 * never a skeleton (nothing is coming) and never its empty state (we do not
 * know there is nothing). The query resumes by itself when the connection
 * returns (TanStack onlineManager); Try again asks at once.
 *
 * Pair with useFeedPhase (src/hooks/useFeedPhase.ts): render this when the
 * phase is "offline-empty".
 */
export function OfflineEmptyState({
  body,
  onRetry,
  variant = "inline",
  title = wordInLang("crash.offlineTitle", "You're offline."),
  retryLabel = wordInLang("crash.tryAgain", "Try again"),
}: {
  /** What will appear here once the connection is back. */
  body: string;
  onRetry: () => void;
  variant?: "dock" | "inline" | "bare";
  /** Callers that read the dictionary pass these in the reader's language. */
  title?: string;
  retryLabel?: string;
}) {
  return (
    <EmptyState
      variant={variant}
      icon={WifiOff}
      title={title}
      body={body}
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      }
    />
  );
}
