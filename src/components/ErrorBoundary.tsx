import React from "react";
import { dropHomeShell } from "@/components/landing/homeShell";
import { isConfirmedOffline, onReconnect } from "@/lib/connectivity";
import { Button } from "@/components/ui/button";
import { report } from "@/lib/errorLogger";
import { currentScreen, USER_ERROR_SCREEN } from "@/lib/currentScreen";
import {
  isChunkLoadError,
  hardReloadBypassCache,
  recoverFromChunkError,
  getChunkRecoveryDecline,
  isRecoveryReloadInFlight,
} from "@/lib/chunkReload";
import { ChunkRecoveringState } from "@/components/ChunkRecoveringState";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { wordInLang } from "@/lib/i18n/inLang";

// Inline SVGs instead of lucide-react so this class component (which must be
// statically imported) doesn't pull the entire lucide chunk onto the critical
// initial load path. Paths are the canonical lucide v1.x TriangleAlert and
// RefreshCw shapes.
interface IconProps { className?: string }
const AlertTriangle = ({ className }: IconProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" vectorEffect="non-scaling-stroke" />
    <path d="M12 9v4" vectorEffect="non-scaling-stroke" /><path d="M12 17h.01" vectorEffect="non-scaling-stroke" />
  </svg>
);
const RefreshCw = ({ className }: IconProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" vectorEffect="non-scaling-stroke" />
    <path d="M21 3v5h-5" vectorEffect="non-scaling-stroke" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" vectorEffect="non-scaling-stroke" />
    <path d="M8 16H3v5" vectorEffect="non-scaling-stroke" />
  </svg>
);

interface Props {
  children: React.ReactNode;
  fallback?: React.ReactNode;
  /** When this value changes, a caught error is cleared. Pass the route
   *  path so navigating away from a crashed page isn't blocked. */
  resetKey?: string | number;
}

interface State {
  hasError: boolean;
  error: Error | null;
  /** True while a stale-chunk recovery reload is starting or scheduled (Q286). */
  recovering?: boolean;
  /** FTU-1606: Try again already failed here, so the routed card's button reloads the page instead. */
  reloadInstead?: boolean;
}

/** FTU-1606: a second crash this soon after Try again means the re-render cannot fix it; offer a real reload. */
const RETRY_WINDOW_MS = 30_000;

class ErrorBoundary extends React.Component<Props, State> {
  /** FTU-1606: when Try again last cleared a crash on the routed card. */
  private lastReset: number | null = null;
  /** FTU-1125: while the card shows, a confirmed offline turning online retries by itself. */
  private stopReconnect: (() => void) | null = null;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  private syncReconnect() {
    const showing = this.state.hasError && !this.state.recovering;
    if (showing && !this.stopReconnect) this.stopReconnect = onReconnect(this.handleReset);
    else if (!showing && this.stopReconnect) {
      this.stopReconnect();
      this.stopReconnect = null;
    }
  }

  componentDidMount() {
    this.syncReconnect();
  }

  componentWillUnmount() {
    this.stopReconnect?.();
    this.stopReconnect = null;
  }

  static getDerivedStateFromError(error: Error): State {
    // Decided here too, so the first fallback render is already quiet when a
    // recovery reload is in flight (see RouteErrorBoundary).
    return { hasError: true, error, recovering: isRecoveryReloadInFlight() };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Q2705 B: an error card at /home must not sit under the HTML-drawn Home skeleton.
    dropHomeShell();
    // FTU-1606: the same page broke again right after Try again (same cached data, same crash).
    if (this.lastReset !== null && Date.now() - this.lastReset < RETRY_WINDOW_MS && !this.state.reloadInstead) {
      this.setState({ reloadInstead: true });
    }
    // A recovery reload is already leaving this page: whatever broke meanwhile
    // is a symptom of it. No card, no report.
    if (isRecoveryReloadInFlight()) {
      if (!this.state.recovering) this.setState({ recovering: true });
      return;
    }
    // A stale chunk gets a bounded schedule of automatic cache-busting reloads
    // (CHUNK_RELOAD_SCHEDULE_MS in chunkReload). While one is starting or
    // scheduled, recoverFromChunkError() returns true and this boundary shows
    // the quiet reloading state (Q286), never the error card. When recovery is
    // over — attempts spent, or offline — this is a real failure and is
    // reported like any other. It used to be skipped unconditionally and shown
    // as "Update ready", a claim that is false in exactly that case (owner,
    // 2026-09-12).
    if (isChunkLoadError(error) && recoverFromChunkError()) {
      this.setState({ recovering: true });
      return;
    }
    report(error, {
      severity: "error",
      tags: { source: "ErrorBoundary", kind: USER_ERROR_SCREEN, screen: currentScreen() },
      context: { componentStack: errorInfo.componentStack, ...(isChunkLoadError(error) ? { chunkRecovery: getChunkRecoveryDecline() } : {}) },
    });
  }

  componentDidUpdate(prevProps: Props) {
    // A changing `resetKey` (the route path) clears a caught error, so a
    // crash on one page doesn't trap the user — navigating elsewhere
    // renders a working tree under this still-mounted boundary.
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.lastReset = null;
      this.setState({ hasError: false, error: null, recovering: false, reloadInstead: false });
    }
    this.syncReconnect();
  }

  handleReset = () => {
    // FTU-1121 (audit 12-03): the app-root boundary (no resetKey, outside the router) wraps the dock, the bars and
    // every page. Re-rendering that tree after a render crash throws the same error again, so the member was stuck on
    // the card with no way out but a force-quit. At the root, the button reloads for every error, as for a stale chunk.
    if (this.props.resetKey === undefined || isChunkLoadError(this.state.error)) {
      // Purge SW caches and reload with a cache-buster query param so
      // the browser definitely fetches the new HTML + chunks.
      void hardReloadBypassCache();
      return;
    }
    // FTU-1606: a second try that crashed again reloads the page for real.
    if (this.state.reloadInstead) {
      window.location.reload();
      return;
    }
    this.lastReset = Date.now();
    this.setState({ hasError: false, error: null });
  };

  /** FTU-1606: a way to a person when the buttons don't help. No router here (the class has no navigate). */
  handleReport = () => {
    window.location.assign("/support?topic=report");
  };

  render() {
    if (this.state.hasError) {
      if (this.state.recovering) return <ChunkRecoveringState />;
      if (this.props.fallback) return this.props.fallback;

      // Confirmed offline only: navigator.onLine=false alone is a hint (connectivity.ts).
      const offline = isConfirmedOffline();
      // FTU-1121: the root boundary's card IS the whole screen (no nav above or below it), so it fills the screen,
      // clears the notch and the home bar, and offers a way home besides Reload. A plain anchor, as no router sits
      // above this boundary. A routed boundary (resetKey) keeps its card: the nav is still there around it.
      const root = this.props.resetKey === undefined;

      // One tree for both (land #5157, Q178: this boundary rides every page's boot, and two copies of the card grew it).
      // The root screen is a <div>, not <main>: App.tsx owns the one <main> landmark (oneMainLandmark), and its h1
      // wears the hero size because it is the whole screen (pageTitleOneSize). FTU-1609: the routed card's title is
      // an h1 too, like the route card (RouteErrorBoundary), so every crash card reads and looks alike: the same
      // font-sans title (root keeps the hero size, being the whole screen) and the same 88px frosted bubble.

      return (
        <div
          className={root
            ? "min-h-[100dvh] flex flex-col items-center justify-center gap-4 px-6 text-center bg-premium-page"
            : "min-h-[300px] flex flex-col items-center justify-center gap-4 p-8 text-center bg-background rounded-2xl"}
          style={root ? { paddingTop: "max(var(--safe-area-top, 0px), 2rem)", paddingBottom: "max(var(--safe-area-bottom, 0px), 2rem)" } : undefined}
          data-root-error-screen={root ? "" : undefined}
        >
          {/* FTU-1609: the route card's 88px frosted bubble (RouteErrorBoundary, FTU-1134), so every crash card looks alike. */}
          <div
            className="w-[88px] h-[88px] rounded-full flex items-center justify-center"
            aria-hidden="true"
            data-crash-bubble=""
            style={{
              backgroundColor: "var(--empty-bubble-bg)",
              backdropFilter: "blur(20px) saturate(160%)",
              WebkitBackdropFilter: "blur(20px) saturate(160%)",
              border: "1px solid hsl(var(--olivewood) / 0.09)",
              color: "hsl(var(--bark))",
              boxShadow:
                "inset 0 1px 1.5px 0 rgba(255, 255, 255, 0.75), " +
                "inset 0 -1px 1px 0 hsl(var(--bark) / 0.06), " +
                "0 1px 3px hsl(var(--olivewood) / 0.06), " +
                "0 6px 18px -4px hsl(var(--olivewood) / 0.10)",
            }}
          >
            <AlertTriangle className="w-9 h-9" />
          </div>
          <div className="space-y-1.5">
            <h1
              className={`font-sans font-bold leading-tight ${root ? "text-headline-hero" : "text-headline-section"}`}
              style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
            >
              {offline ? wordInLang("crash.offlineTitle", "You’re offline.") : wordInLang("crash.title", "We couldn’t load this page.")}
            </h1>
            <p
              className="font-sans leading-relaxed max-w-sm mx-auto text-ds-14"
              style={{ color: "hsl(var(--olivewood) / 0.80)" }}
            >
              {offline
                ? wordInLang("crash.offlineBody", "Reconnect and try again.")
                : /* A render error's message is never copy — it is "Can't find
                     variable: x" or "undefined is not an object", and one was
                     shown to a person on /profile?tab=home_history on
                     2026-09-07. The raw error still reaches componentDidCatch
                     and Sentry; the person gets the sentence. */
                  root ? wordInLang("crash.rootBody", "Reload Helpr to keep going. We’ve logged it.") : wordInLang("crash.routedBody", "Try again. We’ve logged it.")}
            </p>
          </div>
          <Button
            variant="primary"
            onClick={this.handleReset}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            {root
              ? wordInLang("crash.reload", "Reload")
              : this.state.reloadInstead ? wordInLang("core.reloadPage", "Reload page") : <>{wordInLang("crash.tryAgain", "Try again")}</>}
          </Button>
          {!root && (
            <Button type="button" variant="link" size="sm" data-crash-report="" className="text-ds-13" onClick={this.handleReport}>
              {wordInLang("core.stillStuck", "Still stuck? Tell us what happened")}
            </Button>
          )}
          {root && (
            <a href="/" className="text-ds-14 font-semibold underline underline-offset-4" style={{ color: "hsl(var(--ink-deep))" }} data-root-error-home="">
              {wordInLang("nav.goHome", "Go to Home")}
            </a>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
