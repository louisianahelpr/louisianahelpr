import { wordInLang } from "@/lib/i18n/inLang";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

/**
 * JOB-212 (audit 12-03): the Posted / Working cards on screen are the last ones read, and a refresh just failed. Said
 * over the list, with a retry, so stale cards never pass for fresh ones (the empty list has its own ErrorState).
 */
export function ListRefreshFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-ds-md border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.06)] px-3 py-2 font-sans text-ds-13 text-foreground" data-list-refresh-failed="">
      <span>{wordInLang("sys.refreshFailed", "Couldn’t refresh. Showing what we had.")}</span>
      <InlineTextButton onClick={onRetry} className="min-h-11 shrink-0 font-semibold underline">
        {wordInLang("sys.refreshFailedRetry", "Try again")}
      </InlineTextButton>
    </div>
  );
}
