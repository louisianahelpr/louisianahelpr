import { RefreshCw } from "lucide-react";
import { getLang } from "@/lib/i18n/language";
import { forwardRef } from "react";

interface PullToRefreshWrapperProps {
  /** Not read: the drag is painted by usePullToRefresh straight onto the DOM
   *  (transform, no React render per frame). Kept so every caller's props
   *  still type-check unchanged. */
  pullDistance?: number;
  refreshing: boolean;
  isPulling: boolean;
  /** True when pullDistance has crossed the trigger threshold. */
  canTrigger?: boolean;
  /** Extra classes appended to the root so callers can scope the wrapper
   *  (e.g. flex-1 min-h-0 for use as an inner scroll container). */
  className?: string;
  /** Inline style overrides — used for things Tailwind can't express
   *  (custom safe-area padding on the inner scroll, for example). */
  style?: React.CSSProperties;
  children: React.ReactNode;
  /** Drawn first, above the pull indicator (Jobs Browse: ScrollAwaySpacer, so the indicator shows under the tabs). */
  top?: React.ReactNode;
  /** Measurement hook. The inbox marks whichever of its three thread-area
   *  branches is live (`data-thread-area`) so a guard can measure the ONE
   *  box whose `y` must not move between the empty and populated inbox —
   *  see e2e/prod-audit/activity-tabs-visible.spec.ts. Not styling. */
  "data-thread-area"?: boolean;
  /** MNO-25 (messages audit 12-27): this list IS the page's scroller (the Inbox's two tabs), so it carries the shared
   *  marker: Back returns to the same place in it (ScrollToTop, scrollRestore.ts) and a second tap on its tab goes up. */
  pageScroll?: boolean;
}

const PullToRefreshWrapper = forwardRef<HTMLDivElement, PullToRefreshWrapperProps>(
  (
    {
      refreshing,
      isPulling,
      canTrigger = false,
      className = "",
      style,
      children,
      top,
      "data-thread-area": threadArea,
      pageScroll = false,
    },
    ref,
  ) => (
    <div
      ref={ref}
      // D-052: every list card draws its 1px edge just outside itself, so a card as wide as the list lost its left and
      // right edges to this scroller. 2px of side room, here once; a caller with its own px-3 or lg:px-4 keeps that.
      className={`relative overflow-auto px-0.5 ${className}`}
      style={style}
      data-thread-area={threadArea}
      data-app-page-scroll={pageScroll ? "" : undefined}
    >
      {top}
      {/* Everything after this marker slides with the pull; `top` (above it)
          stays put. `hidden` keeps it out of layout, gap and space-y. */}
      <i hidden data-ptr-start />
      {children}
      {/* The indicator. Out of flow (absolute, drawn last so it paints over
          `top` and never becomes the first child that space-y skips), so the
          pull never changes a height and never re-lays-out the list. The hook
          (usePullToRefresh) moves it and the content with transform:
          translate3d, writing the styles straight to the DOM: no transition
          while the finger is down (1:1 tracking), an eased transition after
          release, to the resting offset while refreshing and back to 0 after. */}
      <div
        data-ptr-indicator
        aria-hidden
        className="pointer-events-none absolute left-0 right-0 top-0 flex flex-col items-center justify-center gap-1.5 opacity-0"
        // 64 = PTR_REST_PX in usePullToRefresh (a literal: importing the hook here
        // breaks every test that mocks it; the release guard pins them equal).
        style={{ height: 64, margin: 0 }}
      >
        {(isPulling || refreshing) && (
          <>
          {/* Frosted-circle icon — matches the empty-state icon recipe
              used everywhere else so pull-to-refresh feels native to the
              parchment surface, not like an iOS chrome leak. */}
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center transition-colors"
            style={{
              background: "var(--surface-premium)",
              border: `0.5px solid ${canTrigger || refreshing ? "hsl(var(--bark) / 0.30)" : "hsl(var(--olivewood) / 0.14)"}`,
              boxShadow:
                "inset 0 1px 1px 0 rgba(255, 255, 255, 0.65), " +
                "0 1px 2px hsl(var(--olivewood) / 0.06), " +
                "0 6px 14px -4px hsl(var(--olivewood) / 0.12)",
            }}
          >
            {/* The hook writes this span's rotate() during the drag; the spin
                while refreshing runs on the icon inside it. */}
            <span data-ptr-icon className="flex">
              <RefreshCw
                className={`w-4 h-4 ${refreshing ? "motion-safe:animate-spin" : ""}`}
                style={{ color: canTrigger || refreshing ? "hsl(var(--bark))" : "hsl(var(--olivewood) / 0.8)" }}
              />
            </span>
          </div>
          {/* Copy label — opacity written by the hook as the pull grows. */}
          {!refreshing && (
            <span
              data-ptr-label
              className="font-sans uppercase transition-colors text-ds-10 opacity-0"
              style={{
                letterSpacing: "0.18em",
                color: canTrigger ? "hsl(var(--bark))" : "hsl(var(--burnt-sienna) / 0.78)",
              }}
            >
              {/* FTU-1610: Spanish inline, not in a dictionary (noPullToRefreshCopy: only this indicator may say it). */}
              {getLang() === "es"
                ? (canTrigger ? "Suelte para actualizar" : "Deslice para actualizar")
                : (canTrigger ? "Release to refresh" : "Pull to refresh")}
            </span>
          )}
          </>
        )}
      </div>
    </div>
  )
);

PullToRefreshWrapper.displayName = "PullToRefreshWrapper";

export default PullToRefreshWrapper;
