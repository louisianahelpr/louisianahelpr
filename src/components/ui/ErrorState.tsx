import { AlertTriangle } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { report } from "@/lib/errorLogger";
import { currentScreen, USER_ERROR_SCREEN } from "@/lib/currentScreen";
import { EmptyState } from "@/components/ui/EmptyState";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { wordInLang } from "@/lib/i18n/inLang";

interface ErrorStateProps {
  /** Bold display-italic headline. */
  title?: string;
  /** Supporting sentence under the title. */
  body?: string;
  /** When provided, renders a retry button wired to this handler. */
  onRetry?: () => void;
  /** Label for the retry button. */
  retryLabel?: string;
  /** Disables the retry button (e.g. while a retry is in flight) so a
   *  fast double-tap can't fire two fetches. */
  retryDisabled?: boolean;
  /** Optional secondary affordance rendered below retry, so a persistent
   *  failure isn't a dead end (e.g. "Browse helprs"). */
  secondaryAction?: React.ReactNode;
  /** Card treatment — forwarded to EmptyState. Defaults to `dock`. `quiet`: the signed-out lists' words and one button. */
  variant?: "dock" | "inline" | "quiet";
  /** Surface override — forwarded to EmptyState. Same contract and the same
   *  narrow licence: only for a caller that deliberately runs a different
   *  card material. The admin console uses it to flatten this card when it
   *  is nested inside an `AdminCard`, which would otherwise draw a white
   *  tile inside a white tile. Optional, so every existing call site is
   *  unaffected. */
  surfaceStyle?: CSSProperties;
}

/** FTU-1609: one plain voice for "something failed": no em dash, no "Tap" (wrong on desktop), no joke. */
const DEFAULT_BODY = "Try again. If it keeps happening, it’s on our end.";
const OFFLINE_BODY = "You’re offline. This reloads as soon as you’re back.";
const OFFLINE_BODY_NO_RETRY = "You’re offline. Reconnect to load this.";

/**
 * ErrorState — a thin specialization of EmptyState for failed data
 * fetches. Same frosted card, but with an alert icon and an optional
 * retry button, so a fetch error reads as recoverable rather than as a
 * confusing "nothing here yet" empty state.
 *
 * Like EmptyState, the caller supplies the flex wrapper that sizes it.
 */
export function ErrorState({
  title: titleProp,
  // Default body avoids blaming the user's connection — many of the
  // failures we see in error_logs are server-side (RLS regressions, RPC
  // grant misses, edge-function timeouts), so "check your connection" sent
  // users hunting for a problem that wasn't theirs to fix. See PR #357 for
  // the dashboard-specific fix this generalizes.
  body,
  onRetry,
  retryLabel: retryLabelProp,
  retryDisabled = false,
  secondaryAction,
  variant = "dock",
  surfaceStyle,
}: ErrorStateProps) {
  // FTUD-152: the default words in the reader's language (a caller's own words are already theirs).
  const title = titleProp ?? wordInLang("core.errStateTitle", "We couldn’t load this.");
  const retryLabel = retryLabelProp ?? wordInLang("core.tryAgain", "Try again");
  // Every rendered error surface is a reported event. The failing query is
  // usually reported by the QueryCache hook in src/lib/queryClient.ts, but
  // forty callers reach this card from props, manual state or a hook in
  // another file, and none of those paths say "a person saw an error
  // screen". This does, once per mount, tagged with the screen and the
  // title the person read — that is what the prod-errors alert counts.
  // Skipped offline: no connection is not a defect (matches the boundaries).
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    report(new Error(`Error screen shown: ${title}`), {
      severity: "warning",
      tags: { source: "ErrorState", kind: USER_ERROR_SCREEN, screen: currentScreen(), title },
    });
  }, [title]);
  // F280a (audit 11-10): offline (confirmed, src/lib/connectivity.ts) the default words blamed "our end", and after
  // reconnecting the card sat there until Try again was tapped. Offline it says so; back online it retries by itself.
  const { online } = useOnlineStatus();
  const wasOffline = useRef(!online);
  useEffect(() => {
    if (!online) { wasOffline.current = true; return; }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    onRetry?.();
    // Only the flip back online retries; a new onRetry identity is not a reconnect.
  }, [online]);
  const shownBody = body ?? (online ? wordInLang("core.errStateBody", DEFAULT_BODY) : onRetry ? wordInLang("core.errStateOffline", OFFLINE_BODY) : wordInLang("core.errStateOfflineNoRetry", OFFLINE_BODY_NO_RETRY));
  return (
    <EmptyState
      icon={AlertTriangle}
      variant={variant}
      surfaceStyle={surfaceStyle}
      title={title}
      body={shownBody}
      action={
        onRetry || secondaryAction ? (
          <div className="flex flex-col items-center gap-2.5 w-full">
            {onRetry && (
              <BarkPillButton onClick={onRetry} disabled={retryDisabled} className={variant === "quiet" ? "min-w-[240px] max-w-full text-ds-16" : undefined}>
                {retryLabel}
              </BarkPillButton>
            )}
            {secondaryAction}
          </div>
        ) : undefined
      }
    />
  );
}
