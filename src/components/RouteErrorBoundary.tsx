import React from "react";
import { dropHomeShell } from "@/components/landing/homeShell";
import { isConfirmedOffline, subscribeConnectivity } from "@/lib/connectivity";
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { BarkPillButton } from "@/components/ui/BarkPillButton";
import { report } from "@/lib/errorLogger";
import { USER_ERROR_SCREEN } from "@/lib/currentScreen";
import {
  isChunkLoadError,
  hardReloadBypassCache,
  recoverFromChunkError,
  getChunkRecoveryDecline,
  isRecoveryReloadInFlight,
  cancelPendingChunkRetry,
} from "@/lib/chunkReload";
import { ChunkRecoveringState } from "@/components/ChunkRecoveringState";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { useStoredSessionHint } from "@/hooks/useStoredSessionHint";
import { useLanguage } from "@/lib/i18n/language";

// Inline SVGs instead of lucide-react so these class components (statically
// imported in App.tsx) don't pull the entire lucide chunk onto the critical
// initial load path. Paths match lucide v1.x TriangleAlert, RefreshCw, House.
// ErrorBoundary draws the same two (exported, one copy on boot).
interface IconProps { className?: string }
export const AlertTriangle = ({ className }: IconProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" vectorEffect="non-scaling-stroke" />
    <path d="M12 9v4" vectorEffect="non-scaling-stroke" /><path d="M12 17h.01" vectorEffect="non-scaling-stroke" />
  </svg>
);
export const RefreshCw = ({ className }: IconProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" vectorEffect="non-scaling-stroke" />
    <path d="M21 3v5h-5" vectorEffect="non-scaling-stroke" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" vectorEffect="non-scaling-stroke" />
    <path d="M8 16H3v5" vectorEffect="non-scaling-stroke" />
  </svg>
);
const Home = ({ className }: IconProps) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={ICON_STROKE_PX} strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" vectorEffect="non-scaling-stroke" />
    <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" vectorEffect="non-scaling-stroke" />
  </svg>
);

/**
 * Per-route error boundary. Sits inside `<Routes>` so a crash on one page
 * shows a brand-aligned fallback in place of that page's content — the
 * header, mobile nav, and other shell chrome stay mounted — and navigating
 * elsewhere clears it. Layered on top of the root `<ErrorBoundary>` in
 * `<App>` and the path-keyed `RoutedBoundary`, so each route gets its own
 * isolated failure surface plus a Sentry tag identifying which route blew up.
 *
 * Why both layers: a single per-Routes boundary catches the crash but
 * doesn't preserve a per-route reset boundary instance, which means React
 * tears the whole crashed subtree down and remounts every sibling lazy
 * chunk on retry. Wrapping each `<Route>` element individually lets the
 * user hit "Try again" without re-importing every other page's chunk.
 */

interface InnerProps {
  children: React.ReactNode;
  pathname: string;
  onGoHome: () => void;
  /** FTU-1606: "Still stuck? Tell us what happened" opens Support's report form. */
  onReport: () => void;
  /** FTU-1608 / FTU-1124: signed out, the page's own PublicLayout (logo, nav, footer) went down with it. */
  guest: boolean;
}

/** FTU-1606: a second crash this soon after "Try again" means the re-render cannot fix it; offer a real reload. */
const RETRY_WINDOW_MS = 30_000;

interface InnerState {
  hasError: boolean;
  /** True once a stale-chunk hard reload is actually in flight. */
  recovering?: boolean;
  error: Error | null;
  /** FTU-1606: Try again already failed on this page, so the button reloads the page instead. */
  reloadInstead?: boolean;
}

class RouteErrorBoundaryInner extends React.Component<InnerProps, InnerState> {
  /** FTU-1621: the card's h1 takes focus when it appears, so a screen reader hears what happened. */
  private headingRef = React.createRef<HTMLHeadingElement>();
  /** FTU-1620: while the card shows it listens for the connection, and retries by itself when it comes back. */
  private unsubscribeConnectivity: (() => void) | null = null;
  private wasOffline = false;
  /** FTU-1606: when and where Try again last cleared a crash. */
  private lastReset: { pathname: string; at: number } | null = null;

  constructor(props: InnerProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  private syncErrorCard(justShown: boolean) {
    const showing = this.state.hasError && !this.state.recovering;
    if (showing && !this.unsubscribeConnectivity) {
      this.wasOffline = isConfirmedOffline();
      this.unsubscribeConnectivity = subscribeConnectivity(this.onConnectivity);
    } else if (!showing && this.unsubscribeConnectivity) {
      this.unsubscribeConnectivity();
      this.unsubscribeConnectivity = null;
    }
    if (showing && justShown) this.headingRef.current?.focus();
  }

  private onConnectivity = () => {
    const nowOffline = isConfirmedOffline();
    if (this.wasOffline && !nowOffline) {
      this.wasOffline = false;
      this.handleReset();
      return;
    }
    this.wasOffline = nowOffline;
    this.forceUpdate(); // the offline card and its disabled Try again follow the connection
  };

  componentDidMount() {
    this.syncErrorCard(this.state.hasError);
  }

  static getDerivedStateFromError(error: Error): InnerState {
    // Decided here, not only in componentDidCatch, so the very first fallback
    // render is already the quiet state and the card never commits.
    return { hasError: true, error, recovering: isRecoveryReloadInFlight() };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Q2705 B: an error card at /home must not sit under the HTML-drawn Home skeleton.
    dropHomeShell();
    // FTU-1606: the same page broke again right after Try again (same cached data, same crash).
    const last = this.lastReset;
    if (last && last.pathname === this.props.pathname && Date.now() - last.at < RETRY_WINDOW_MS && !this.state.reloadInstead) {
      this.setState({ reloadInstead: true });
    }
    // A recovery reload is already on its way out of this page. Whatever broke
    // in the meantime — including the TypeError a prevented preload leaves
    // behind (see isRecoveryReloadInFlight) — is a symptom of the stale chunk
    // being handled, not a new failure: no card, no report.
    if (isRecoveryReloadInFlight()) {
      if (!this.state.recovering) this.setState({ recovering: true });
      return;
    }
    // Stale-chunk crashes (a deploy changed the chunk hashes mid-session)
    // aren't real route bugs — they reach this boundary when the user
    // navigates to a lazy route whose chunk 404s. Auto-recover with a
    // bounded hard-reload schedule and skip the Sentry noise. Without this, the
    // user lands on the generic "This page hit a problem" fallback and is
    // stuck until they manually refresh.
    if (isChunkLoadError(error)) {
      // A reload is imminent when this returns true, so the full error card
      // would only flash for a frame or two before the page goes away —
      // which is what the owner was seeing and reasonably read as the site
      // 404ing ("log in also loads 404 error then refreshes to log in").
      // Render a quiet updating state instead. When recovery is NOT started
      // (offline, backoff pending, or the attempt cap reached), the real card still shows with
      // its Reload button, because then the user does have to act.
      if (recoverFromChunkError()) {
        this.setState({ recovering: true });
        return;
      }
      // The automatic reload did NOT start — either its attempts are spent or waiting
      // on backoff and the chunk still would not load, or the device is offline. That
      // is a genuine failure, not a stale deploy, so it is reported like any
      // other and falls through to the honest error card below. It used to be
      // skipped here AND labelled "Update ready. A newer version of the app was
      // just released" — a claim that is false in precisely the case this
      // branch handles (owner, 2026-09-12: "there should not be a such thing as
      // an update ready screen this is clearly an error").
    }
    // `report()` fans out to Sentry, PostHog, and the Supabase error_logs
    // table. The `route` tag lands on the Sentry event so we can slice
    // issue volume by route in the dashboard.
    report(error, {
      severity: "error",
      tags: { source: "RouteErrorBoundary", kind: USER_ERROR_SCREEN, route: this.props.pathname, screen: this.props.pathname },
      context: { componentStack: errorInfo.componentStack, ...(isChunkLoadError(error) ? { chunkRecovery: getChunkRecoveryDecline() } : {}) },
    });
  }

  componentWillUnmount() {
    this.unsubscribeConnectivity?.();
    this.unsubscribeConnectivity = null;
    // Q982 (2): every route mounts its own boundary, so leaving a broken route
    // unmounts this one. A retry it scheduled must not reload the page the
    // visitor has moved to.
    if (this.state.recovering) cancelPendingChunkRetry();
  }

  componentDidUpdate(prevProps: InnerProps, prevState: InnerState) {
    // Navigating away from a crashed route should clear the error so the
    // user doesn't get trapped on the fallback if they hit "Go home" or
    // any other in-app link.
    if (this.state.hasError && prevProps.pathname !== this.props.pathname) {
      // Q982 (2): a retry scheduled for the broken route must not reload the
      // page the visitor has since moved to.
      if (this.state.recovering) cancelPendingChunkRetry();
      this.lastReset = null;
      this.setState({ hasError: false, error: null, recovering: false, reloadInstead: false });
      return;
    }
    const shownNow = this.state.hasError && !this.state.recovering;
    const shownBefore = prevState.hasError && !prevState.recovering;
    this.syncErrorCard(shownNow && !shownBefore);
  }

  handleReset = () => {
    // A stale-chunk crash can't be cleared by re-rendering the same dead
    // chunk reference — force a cache-busting reload instead.
    if (isChunkLoadError(this.state.error)) {
      void hardReloadBypassCache();
      return;
    }
    // FTU-1606: a second try that crashed again reloads the page for real.
    if (this.state.reloadInstead) {
      window.location.reload();
      return;
    }
    this.lastReset = { pathname: this.props.pathname, at: Date.now() };
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    // Reload already scheduled — say so plainly and get out of the way. Not
    // gated on `chunkError`: while a recovery reload is in flight the error
    // caught can be the TypeError a prevented preload leaves behind.
    if (this.state.recovering) return <ChunkRecoveringState />;

    // No "Update ready" state. A chunk that still fails after the automatic
    // reload is an error like any other, and gets the same card; the only
    // distinction worth making is offline, because that one has a real cause
    // the member can act on.
    // Confirmed offline only: navigator.onLine=false alone is a hint (connectivity.ts).
    const offline = isConfirmedOffline();

    const card = (
      <div role="alert" className="min-h-[60vh] flex flex-col items-center justify-center gap-5 p-8 text-center">
        {/* FTU-1134: the same 88px frosted bubble as ErrorState / EmptyState, so every "something broke" card looks alike. */}
        <div
          className="w-[88px] h-[88px] rounded-full flex items-center justify-center"
          aria-hidden="true"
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
        <div className="space-y-1.5 max-w-md">
          <h1
            ref={this.headingRef}
            tabIndex={-1}
            className="font-sans font-bold leading-tight text-headline-section outline-none"
            style={{
              color: "hsl(var(--ink-deep))",
              letterSpacing: "-0.015em",
            }}
          >
            {offline ? wl("crash.offlineTitle", "You’re offline.") : wl("core.routeErr.title", "We couldn’t load this page.")}
          </h1>
          <p
            className="font-sans leading-relaxed text-ds-15"
            style={{
              color: "hsl(var(--olivewood) / 0.8)",
            }}
          >
            {offline
              ? wl("crash.offlineBody", "Reconnect and try again.")
              : wl("core.routeErr.body", "We’ve logged it. Try again, or go home.")}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            variant="outline"
            onClick={this.props.onGoHome}
          >
            <Home className="h-4 w-4 mr-2" />
            {wl("pub.goHome", "Go home")}
          </Button>
          <BarkPillButton
            onClick={this.handleReset}
            disabled={offline}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            {this.state.reloadInstead ? wl("core.reloadPage", "Reload page") : wl("crash.tryAgain", "Try again")}
          </BarkPillButton>
        </div>
        {/* FTU-1606: a way to a person when the buttons don't help (Support's report form keeps the screen). */}
        <Button type="button" variant="link" size="sm" data-route-error-report="" className="text-ds-13" onClick={this.props.onReport}>
          {wl("core.stillStuck", "Still stuck? Tell us what happened")}
        </Button>
        {offline && (
          <p data-route-error-waiting className="font-sans text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wl("core.waitingForConnection", "Waiting for a connection…")}
          </p>
        )}
      </div>
    );
    if (!this.props.guest) return card;
    // FTU-1608 / FTU-1124: signed in, the rail, top bar and dock stay up around this card. Signed out they lived inside
    // the page that crashed, so the card sat on a blank page with no sign of which site this is. A static bar with the
    // mark and the name, linking home (no lazy imports: this file is on the boot path, and a static bar cannot crash
    // the way a re-drawn PublicLayout could).
    return (
      <>
        <div
          data-route-error-guest-bar=""
          className="flex items-center px-4"
          style={{ height: "calc(var(--public-nav-h) + var(--safe-area-top, 0px))", paddingTop: "var(--safe-area-top, 0px)" }}
        >
          <a href="/" className="inline-flex min-h-11 items-center gap-2 font-sans font-semibold text-ds-17" style={{ color: "hsl(var(--ink-deep))" }}>
            <img src="/helpr-logo-transparent-192.png" alt="" width={28} height={28} className="h-7 w-7" />
            Louisiana Helpr
          </a>
        </div>
        {card}
      </>
    );
  }
}

interface RouteErrorBoundaryProps {
  children: React.ReactNode;
}

const RouteErrorBoundary = ({ children }: RouteErrorBoundaryProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = useStoredSessionHint();
  useLanguage(); // the Reload / Still stuck words follow the member's language
  // FTU-1607: a member's home is /home (no hop through MarketingRedirect). When home itself crashed, navigating to the
  // same path changes nothing (the error only clears on a new pathname), so load it fresh.
  const target = signedIn ? "/home" : "/";
  const onGoHome = () => (location.pathname !== target ? navigate(target) : signedIn ? window.location.assign("/home") : window.location.assign("/"));
  return (
    <RouteErrorBoundaryInner
      pathname={location.pathname}
      onGoHome={onGoHome}
      onReport={() => navigate("/support?topic=report")}
      guest={!signedIn}
    >
      {children}
    </RouteErrorBoundaryInner>
  );
};

export default RouteErrorBoundary;
