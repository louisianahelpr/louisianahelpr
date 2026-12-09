import React, { Suspense, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  isChunkLoadError,
  hardReloadBypassCache,
  recoverFromChunkError,
  getChunkRecoveryDecline,
  isRecoveryReloadInFlight,
} from "@/lib/chunkReload";
import { ChunkRecoveringState } from "@/components/ChunkRecoveringState";
import { onReconnect } from "@/lib/connectivity";
import { report } from "@/lib/errorLogger";
import { currentScreen, USER_ERROR_SCREEN } from "@/lib/currentScreen";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * SectionBoundary — scoped <ErrorBoundary> + <Suspense> for a single
 * dashboard / activity / profile section.
 *
 * Why this exists separately from the page-level `ErrorBoundary` in
 * `src/components/ErrorBoundary.tsx`:
 *
 *   * The page-level boundary catches a thrown error from any descendant
 *     and replaces the WHOLE tree with its big "Something went sideways"
 *     hero. Useful as the outer net — useless when only one rail of the
 *     dashboard (recommended jobs, your helpers, etc.) failed and the
 *     rest of the page is fine.
 *
 *   * SectionBoundary keeps siblings rendered. A failing RPC for the
 *     "Recommended" rail now shows a small inline retry card instead of
 *     red-screening the entire Dashboard / Activity / Profile route.
 *
 *   * It also bundles a Suspense fallback (skeleton or null) so each
 *     section can lazy-load independently without the parent needing two
 *     wrappers.
 *
 * Pass `label` for both the inline error copy ("Couldn't load <label>")
 * and the Sentry tag. `fallback` is the Suspense fallback (renders
 * during async chunk fetch / streaming). `errorFallback` overrides the
 * default inline error card if a section needs custom recovery copy.
 */
interface Props {
  /** Human-readable name of the section ("recommended jobs", "your earnings", etc.).
   *  Used in the inline error copy and tagged on the Sentry report. */
  label: string;
  /** Suspense fallback. Default: null (matches existing dashboard
   *  Suspense patterns). Pass a skeleton when the section is the primary
   *  content of a tab. */
  fallback?: ReactNode;
  /** Optional override for the inline error UI. */
  errorFallback?: (args: { reset: () => void; error: Error | null }) => ReactNode;
  /** FTU-1611: the boundary wraps everything on screen (a whole Profile tab, a phone chat), so the card
   *  must not claim "the rest of the page is still fine": nothing else is there. */
  alone?: boolean;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  /** Bumped on `Try again` so the children re-mount and re-attempt the
   *  failing data fetch / query. */
  resetCount: number;
  /** True while a stale-chunk recovery reload is starting or scheduled (Q286). */
  recovering?: boolean;
}

class SectionErrorBoundary extends React.Component<
  Pick<Props, "label" | "errorFallback" | "alone" | "children">,
  State
> {
  state: State = { hasError: false, error: null, resetCount: 0 };
  /** FTU-1125: while the card shows, a confirmed offline turning online retries by itself. */
  private stopReconnect: (() => void) | null = null;

  private syncReconnect() {
    const showing = this.state.hasError && !this.state.recovering;
    if (showing && !this.stopReconnect) this.stopReconnect = onReconnect(this.retryOnReconnect);
    else if (!showing && this.stopReconnect) {
      this.stopReconnect();
      this.stopReconnect = null;
    }
  }

  private retryOnReconnect = () => {
    if (isChunkLoadError(this.state.error)) void hardReloadBypassCache();
    else this.handleReset();
  };

  componentDidMount() {
    this.syncReconnect();
  }

  componentDidUpdate() {
    this.syncReconnect();
  }

  componentWillUnmount() {
    this.stopReconnect?.();
    this.stopReconnect = null;
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error, recovering: isRecoveryReloadInFlight() };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Same bounded automatic reload schedule the page-level boundaries use for
    // a stale chunk. While a reload is starting or scheduled (or already in
    // flight) the section shows the quiet reloading state, not its error card
    // (Q286); once recovery is over it is a real failure and is reported.
    if (isRecoveryReloadInFlight()) {
      if (!this.state.recovering) this.setState({ recovering: true });
      return;
    }
    if (isChunkLoadError(error) && recoverFromChunkError()) {
      this.setState({ recovering: true });
      return;
    }
    report(error, {
      severity: "error",
      tags: { source: "SectionBoundary", kind: USER_ERROR_SCREEN, section: this.props.label, screen: currentScreen() },
      context: { componentStack: errorInfo.componentStack, ...(isChunkLoadError(error) ? { chunkRecovery: getChunkRecoveryDecline() } : {}) },
    });
  }

  handleReset = () => {
    this.setState((prev) => ({
      hasError: false,
      error: null,
      recovering: false,
      resetCount: prev.resetCount + 1,
    }));
  };

  render() {
    if (this.state.hasError) {
      if (this.state.recovering) return <ChunkRecoveringState compact />;
      if (this.props.errorFallback) {
        return this.props.errorFallback({
          reset: this.handleReset,
          error: this.state.error,
        });
      }
      return (
        <div
          className="liquid-glass rounded-2xl p-card my-3 flex items-start gap-3"
          style={{
            background: "hsl(var(--burnt-sienna) / 0.06)",
            border: "0.5px solid hsl(var(--burnt-sienna) / 0.22)",
          }}
          role="alert"
        >
          <div
            className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
            style={{
              background: "hsl(var(--burnt-sienna) / 0.14)",
              color: "hsl(var(--burnt-sienna))",
            }}
          >
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p
              className="font-sans font-semibold leading-tight text-ds-15"
              style={{
                color: "hsl(var(--ink-deep))",
                letterSpacing: "-0.012em",
              }}
            >
              {/* No "Update ready" — see RouteErrorBoundary. A section that
                  failed to load says so, whatever the cause. */}
              {wordInLang("sys.sect.couldntLoad", `Couldn’t load ${this.props.label}.`, { label: this.props.label })}
            </p>
            <p
              className="font-sans mt-0.5 text-ds-12"
              style={{
                color: "hsl(var(--olivewood) / 0.8)",
              }}
            >
              {this.props.alone
                ? wordInLang("sect.err.aloneBodyNoTap", "Try again to load it.")
                : wordInLang("sect.err.restStillWorks", "The rest of the page still works.")}
            </p>
            <div className="mt-3">
              {/* The label is the same either way; what the button DOES differs.
                  A stale chunk cannot be fixed by re-rendering the same dead
                  module reference, so for that case it does the cache-busting
                  reload instead of a remount. */}
              <Button
                variant="primary"
                onClick={
                  isChunkLoadError(this.state.error)
                    ? () => void hardReloadBypassCache()
                    : this.handleReset
                }
                className="h-11 text-ds-13"
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
                {wordInLang("crash.tryAgain", "Try again")}
              </Button>
            </div>
          </div>
        </div>
      );
    }
    // Re-mounting children when resetCount bumps clears the previous
    // failed state in any descendant React Query / useEffect — without
    // this, a retry of a section whose error came from a queryFn rejection
    // would re-render the same cached error and never re-run the fetch.
    return (
      <React.Fragment key={this.state.resetCount}>{this.props.children}</React.Fragment>
    );
  }
}

export const SectionBoundary = ({
  label,
  fallback = null,
  errorFallback,
  alone,
  children,
}: Props) => (
  <SectionErrorBoundary label={label} errorFallback={errorFallback} alone={alone}>
    <Suspense fallback={fallback}>{children}</Suspense>
  </SectionErrorBoundary>
);

export default SectionBoundary;
