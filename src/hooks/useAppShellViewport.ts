import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { isNativePlatform } from "@/lib/nativeInit";
import { railShowsOn } from "@/lib/desktopNavRoutes";
import { hasPersistedAuthToken } from "@/lib/persistedAuthToken";
import { useAuthReady } from "@/hooks/useAuthReady";
import { getNotFoundPathname, writeNotFoundPathname } from "@/lib/notFoundPath";
import { isGuestPublicFrameRoute, isGuestViewer } from "@/lib/guestPublicFrame";

/**
 * Routes that use document-scroll (long-form content, SEO landing pages).
 * Everything else gets the fixed app-shell viewport lock applied to <html>.
 */
const DOCUMENT_SCROLL_ROUTES = [
  "/",

  "/legal",
  "/terms",
  "/privacy",
  "/rules",

  "/support",

  // Auth + onboarding flow — any AuthShell-based page that may exceed
  // the viewport height on small devices (iPhone SE) or in landscape
  // belongs here. AuthShell uses `min-h-screen` document scroll; if the
  // route is NOT in this list, `html.app-shell { overflow: hidden }`
  // clips anything below the fold and the user can't reach it. Login is
  // ON this list too: on a short desktop/landscape viewport its card
  // exceeds the fold, and off the list the overflow:hidden lock stranded
  // the form with no way to scroll.
  "/login",
  "/signup",
  "/signup-pending",
  "/complete-profile",
  // /account-banned renders via AuthShell (`min-h-screen` document scroll),
  // like /signup-pending above; off this list `html.app-shell { overflow:
  // hidden }` would clip its actions below the fold. (/account-pending and
  // /account-denied were here until Q193 deleted them.)
  "/account-banned",
  "/forgot-password",
  "/reset-password",
  // Post-checkout confirmation — AuthShell (`min-h-screen` document scroll)
  // with a tall lifecycle list + CTA. Off this list, `html.app-shell`'s
  // `overflow: hidden` clipped the "Back to dashboard" button below the
  // fold on iPhone SE, leaving the user stranded on the screen.
  "/payment-success",
  // The email footer's unsubscribe page (Q1655): AuthShell card, document scroll.
  "/unsubscribe",

  // In-app pages built around a `min-h-screen` document-scroll layout
  // (PageHeader + tall content). Pages that render via AppShell /
  // PageScaffold (Dashboard, Profile, Activity / My Jobs / My Posts,
  // Schedule, Availability, SavedHelpers, Messages) deliberately stay
  // OFF this list — their AppShell already provides an internal scroll
  // container, and double-locking would let html overscroll bleed into
  // AppShell's scroll surface (iOS double-rubber-band).
  "/user",         // /user/:userId — UserProfile (PageHeader + min-h-screen)
  "/admin",        // Admin dashboard (min-h-screen document-scroll + sidebar)
  // /analytics — HelperAnalytics: PageHeader + `min-h-screen bg-premium-page
  // pb-safe-nav`, a stack of panels that grows with the helper's history and
  // routinely exceeds the fold. It renders NO AppShell/AppPage, so it belongs
  // here; off this list, `html.app-shell { overflow: hidden }` would clip the
  // lower panels with no way to scroll to them.
  // /str-settings, /gift-card, /auto-tip and /wrapped moved OFF
  // this list (owner, 2026-08-30: "app shell globally"). They are
  // strictly-authed app screens reached from the Profile landing, so unlike
  // their public siblings (/help, /legal, /jobs) they have no SEO or
  // marketing-footer reason to scroll the document. They now render through
  // <AppPage> (AppShell + ProfileTabHeader), and an AppShell page MUST NOT be
  // on this list: `html.app-shell { overflow: hidden }`
  // would stack a second lock on top of AppShell's own scroll container,
  // which is the iOS double-rubber-band this list's comment warns about.
  // /pets, /work-record and /home-history moved OFF this list for the same
  // reason: they now render through the shared <AppPage> shell (AppShell +
  // the Profile tab header), so their scrolling happens in AppShell's own
  // container and they must not be html-locked as well.

  // Public vertical landing pages (PageHeader + min-h-screen document-scroll)

  // Public marketing / informational pages (document-scroll)
  "/help",         // Help Center — static FAQ / support page
  "/sms-opt-in",   // How to opt in to text alerts (Twilio A2P review, 2026-10-23)
  "/fees",         // F255 (owner 2026-11-11): what it costs, words only
  "/safety",       // F255 (owner 2026-11-11): how members are kept safe
  "/declutter/how-it-works", // VD2 item 5 (owner 12-12): the short How Declutter works page, as /fees
  "/gift-guides",  // Owner 2026-11-16: the Holiday gift guides
  "/holidays",     // Owner-approved 2026-11-20: the Louisiana Holiday Hub (and its three pages, prefix match)
  // 25 Days of Louisiana Giveaways (owner 2026-11-09): the public sponsor page and /25days, document scroll.
  "/sponsor",
  "/25days",
  // /browse — the guest browse feed. Web-only entry: it renders through
  // PublicLayout on web now (same shell as /legal, /help, /rules), so it
  // needs the document-scroll lock lifted so the visitor can reach the
  // Footer below the feed. On NATIVE it must stay app-shell (see
  // NATIVE_APP_SHELL_ROUTES below) — DashboardGuest keeps rendering through
  // PageScaffold/AppShell there, its own internal scroll container, exactly
  // as before this split existed.
  "/browse",
  // The six standalone settings sub-pages that used to be listed here left
  // with their routes on 2026-09-02 — they are Profile tabs now
  // (?tab=work_record, home_history, str_settings, auto_tip, wrapped,
  // analytics), and "/profile" above already covers every one of them.
  // These entries are PREFIX matches against a pathname, so a
  // "/profile?tab=x" entry would never match anything and an entry for a
  // deleted path would only dress the 404 screen in signed-in chrome —
  // the "/benefits" lesson recorded above.
];

// On NATIVE only, the Legal page renders via AppShell (internal scroll) to
// dodge the iOS document-scroll bug where a `position: fixed` header detaches
// during momentum scrolling and lets content ghost into the notch. So on
// native it must be html-locked like every other AppShell page. On web it
// stays long-form document-scroll for SEO.
// /terms, /privacy and /rules render the SAME Legal.tsx as /legal — they
// stopped being redirect hops on 2026-09-11 (8570fdbef) and became real routes.
// They were added to DOCUMENT_SCROLL_ROUTES and not here, so on native all
// three rendered AppShell with no `html.app-shell` lock: the component's
// internal scroll container without the viewport lock that makes it work, on
// three quarters of the legal surface, which is precisely the ghosting bug the
// paragraph above exists to prevent. Caught by shellConsistency.test.ts.
// /help and /support (Q965): PublicLayout renders AppShell for them on native
// (useAppChrome), the same internal-scroll container as Legal, so they need
// the same lock; they were on DOCUMENT_SCROLL_ROUTES only.
// /holidays (Holiday Hub, owner-approved 2026-11-20): a PublicHeaderPage like /gift-guides, so locked the same way.
// Q2836 (owner pop-up 2026-11-29, "One look for both"): Legal (/legal /terms /privacy /rules), /help, /support and the
// guest /browse board wear the in-app look at phone width on the web too (PublicLayout `phoneAppChrome`, Legal's and
// DashboardGuest's app branches read useIsWebDesktop, not isNativePlatform), so they are locked by WIDTH: everywhere
// that is not the wide desktop browser, native included (PHONE_APP_SHELL_ROUTES). The pages left in the native-only list
// still split on the flag; Q?public-shell-rest tracks them.
// Guards: src/test/publicHeaderPagesNativeLocked.test.ts, src/test/oneLookPhoneAndApp1129.test.tsx.
// Q2869 (owner pop-up 2026-12-01 ~1:58 PM, yes): /fees, /safety and /sms-opt-in join them (and the 404, through
// PublicLayout); the gift guides and Holiday Hub keep the native-only lock.
const PHONE_APP_SHELL_ROUTES = ["/legal", "/terms", "/privacy", "/rules", "/browse", "/help", "/support", "/fees", "/safety", "/sms-opt-in", "/declutter/how-it-works"];
const NATIVE_APP_SHELL_ROUTES = ["/gift-guides", "/holidays"];
const onRoute = (list: string[], pathname: string) => list.some((route) => pathname === route || pathname.startsWith(`${route}/`));
/** The wide desktop browser (the `web-desktop` gate: never native, min-width 900px), read synchronously. */
const isWideDesktopBrowser = () =>
  !isNativePlatform && typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WEB_DESKTOP_QUERY).matches;
// FTU-0150 (fix queue 12-03 Q4-14): a guest's job page (/jobs/<id>, JobDetail's PublicHeaderPage `phoneAppChrome`)
// draws AppShell everywhere that is not the wide desktop browser, so it keeps the lock there like the pages above. It
// is in GUEST_PUBLIC_FRAME_ROUTES (src/lib/guestPublicFrame.ts), which lifts the lock for a guest; at 900px and wider
// it still wears the public frame and scrolls the document. Guards: src/test/guestPagesWearPublicFrame.test.tsx,
// src/test/fixQueue1203/q4-14.test.tsx.
const GUEST_PHONE_APP_SHELL_PREFIXES = ["/jobs/"];
/** A guest page in the public frame that draws AppShell (and so must keep the lock) below the wide desktop browser. */
const isGuestPhoneAppShellRoute = (pathname: string) =>
  !isWideDesktopBrowser() && (pathname === "/declutter" || GUEST_PHONE_APP_SHELL_PREFIXES.some((route) => pathname.startsWith(route)));

/**
 * The pathname currently rendering the `path="*"` catch-all (NotFound), or
 * null. Reported by NotFound itself via `setNotFoundPathname`.
 *
 * Why this can't be a list entry: DOCUMENT_SCROLL_ROUTES is matched against
 * the pathname, and the 404's "path" is every string that is NOT a declared
 * route — unknowable from the pathname alone without duplicating the whole
 * router table here (which would then drift silently, the failure mode
 * auditCatalogRoutes.test.ts exists to catch). The page is the only thing that
 * knows it is the 404, so the page says so.
 *
 * It matters because since 2026-08-24 (audit V12) NotFound renders inside
 * PublicLayout — marketing Navbar + Footer — which is far taller than a
 * viewport. Left under `html.app-shell { overflow: hidden }`, the footer and
 * usually the "Back to Home" button sit below the fold with no way to scroll
 * to them: a dead end on the page whose entire job is to be an exit.
 */
/** Re-runs the class-toggling effect below. Set while the hook is mounted. */
let reapplyShellClasses: (() => void) | null = null;

export const setNotFoundPathname = (pathname: string | null) => {
  // The value lives in src/lib/notFoundPath.ts so the bottom bar can subscribe (L8).
  if (!writeNotFoundPathname(pathname)) return;
  // Push, don't wait to be polled: the hook lives in a SIBLING component of
  // <Routes> (App.tsx's SessionManager), so relying on React's effect ordering
  // between the two would make correctness depend on their JSX order. This
  // re-applies the classes immediately, whichever effect ran first.
  reapplyShellClasses?.();
};

/**
 * Routes whose page wears the public shell for a guest and AppPage for a member: /u/<handle> (F066, owner UI audit
 * 11-09: a guest gets PublicHeaderPage, a member keeps AppPage). On the web a guest's page scrolls the document, so the
 * lock comes off for a guest only (a member's AppPage needs it). Owner 11-14 (Depop review item 10), measured on
 * www.louisianahelpr.com/u/lexi-l at 390 in Chromium as a guest: html.app-shell { overflow: hidden } held the page at
 * scrollY 0 (body 5018px tall, nothing scrolled), so a guest could never reach the listings below the header.
 * On native PublicLayout renders AppShell for everyone, so the lock stays (not listed there).
 * Guard: src/test/publicProfileGuestScrolls.test.ts.
 */
const GUEST_DOCUMENT_SCROLL_ROUTES = ["/u"];

export const isGuestDocumentScrollRoute = (pathname: string) =>
  !isNativePlatform && GUEST_DOCUMENT_SCROLL_ROUTES.some((route) => pathname.startsWith(`${route}/`));

export const isDocumentScrollRoute = (pathname: string) => {
  // The 404 catch-all is document-scroll — see setNotFoundPathname above.
  if (getNotFoundPathname() === pathname) return true;
  if (!isWideDesktopBrowser() && onRoute(PHONE_APP_SHELL_ROUTES, pathname)) return false;
  if (isNativePlatform && onRoute(NATIVE_APP_SHELL_ROUTES, pathname)) return false;
  // FTU-1098: React Router matches /25Days case-insensitively, so this does too (the list is all lower case);
  // otherwise /25Days drew the page inside app-shell (overflow hidden) and it could not scroll past the hero.
  const path = pathname.toLowerCase();
  return DOCUMENT_SCROLL_ROUTES.some((route) =>
    route === "/" ? path === "/" : path === route || path.startsWith(`${route}/`),
  );
};

/**
 * Minimum viewport width (px) at which the desktop-web multi-column layout
 * kicks in. Matches Tailwind's `lg` breakpoint so `lg:` utilities and this
 * gate stay in lockstep.
 */
/* 900, not 1024. The desktop website — right rail, wide layout — used to begin
   at 1024, which meant a docked browser pane (commonly 600-1020px) never
   qualified and always got the phone/tablet treatment. Lowered so a normal
   split-screen window gets the real desktop site.

   MUST stay in sync with `lg` in tailwind.config.ts and with the twin copy of
   this query in the other hook. If the JS gate and the `lg:` utilities
   disagree, the shell paints desktop chrome while the components inside it
   are still laying out for mobile. */
export const WEB_DESKTOP_QUERY = "(min-width: 900px)";

/**
 * Toggles the `app-shell` class on <html> based on the current route.
 * When present, the html/body/#root are locked to 100dvh with overflow:hidden,
 * forcing pages to use AppShell's internal scroll container.
 *
 * ALSO toggles a `web-desktop` class on <html> when the app is running in a
 * wide *browser* viewport (NOT the native iOS/Android shell). This is the
 * single gate the desktop multi-column website layout hangs off of:
 *
 *   web-desktop  ⟺  !isNativePlatform  &&  matchMedia('(min-width: 900px)')
 *
 * `isNativePlatform` is a module constant resolved from
 * `Capacitor.isNativePlatform()` at boot, so in the packaged iOS/Android app
 * it is `true` and `web-desktop` can NEVER be set — the native UI is byte-for-
 * byte identical to today. On a phone-width browser the media query is false,
 * so mobile-web is also unchanged. Only a wide browser viewport gets the new
 * desktop chrome + columns. The listener tracks live viewport resizes so the
 * class flips when a desktop browser window is narrowed past the breakpoint.
 */
export const useAppShellViewport = () => {
  const { pathname } = useLocation();
  const { user, isReady } = useAuthReady();

  /**
   * "Is the rail going to be on screen?" — answerable on the FIRST layout
   * effect, which `!!user` alone is not.
   *
   * `user` resolves asynchronously (supabase.auth.getSession, over the network
   * whenever the access token needs refreshing). Until it lands it is `null`,
   * which is indistinguishable from a genuine guest — so this effect ran on
   * mount, read `null`, and REMOVED the `desktop-rail` class that
   * prePaintShellClasses had correctly stamped before paint. The inset went
   * with it: the page painted at the full viewport width, and then slid 248px
   * narrower when auth finally resolved and the class came back. Measured at
   * 1440 on 2026-09-11 — <html> carried `desktop-rail` at t=211ms, lost it at
   * t=225ms, and the content column animated 1440 → 1192 between t=238ms and
   * t=424ms on /jobs, with the same 248px delta on /posts, /profile,
   * /messages, /home, /help and /legal. That IS the owner's "opens wide
   * then gets smaller".
   *
   * So while auth is still in flight, fall back to the synchronous probe this
   * app already uses for exactly this question (MarketingRedirect, MobileNav,
   * prePaintShellClasses). Its `false` is trustworthy — no token means a
   * definite guest, so a guest-reachable rail route like /browse still gets no
   * inset for a rail that never renders, which is the dead-gutter bug the
   * `!!user` gate was added for. Its `true` is a maybe, and the only way to be
   * wrong is a stale token whose session turns out to be invalid: that case
   * lands back on the old behaviour (the class is removed once `isReady`) and
   * is strictly rarer than the reflow every signed-in load was paying.
   *
   * Once `isReady` is true, `user` is the only input — no guessing survives
   * past the answer arriving.
   */
  const railUserPresent = isReady ? !!user : !!user || hasPersistedAuthToken();
  /** A definite guest: the same test PublicProfilePage uses to pick the public shell (guestShell). */
  const definiteGuest = isReady && !user;
  /** Q2784/Q2785: the guest the public frame is drawn for (useGuestPublicFrame), known before auth settles. */
  const framedGuest = isGuestViewer(user, isReady);

  useLayoutEffect(() => {
    const apply = () => {
      const html = document.documentElement;
      if (isDocumentScrollRoute(pathname) || (definiteGuest && isGuestDocumentScrollRoute(pathname)) || (framedGuest && isGuestPublicFrameRoute(pathname) && !isGuestPhoneAppShellRoute(pathname))) {
        html.classList.remove("app-shell");
      } else {
        html.classList.add("app-shell");
      }
      // Mirror the DesktopSidebarNav's own visibility gate onto <html> so the
      // CSS that insets pages from the fixed RIGHT rail turns on/off with the
      // rail itself. (Both of these said "left" until 2026-09-10; the only two
      // rail insets in the stylesheet are `right:` on `.app-shell-frame` and
      // `padding-right:` on `#root`. There is no left inset anywhere.) The gate MUST include `!!user`, exactly like the rail's
      // render gate (DesktopSidebarNav) and the marketing Navbar's step-aside
      // gate — otherwise a guest-reachable rail route (e.g. /browse, which
      // bounces authed users away, so its visitor is ALWAYS logged out) insets
      // the shell 248px for a rail that never renders, leaving a dead gutter.
      // app-shell pages inset via .app-shell-frame; document-scroll pages via
      // the #root rule — both keyed off this class, so both stay in lockstep.
      // Also gated on the desktop viewport, not just the route and the user.
      // The CSS that acts on this class already requires `web-desktop`, so a
      // phone was never actually inset — but <html> carried `desktop-rail
      // side-panel-open` on a 402px iPhone, which is a flag that says something
      // untrue about the layout. The next person to write a rule keyed on it
      // (reasonably assuming it means what it says) gets a rail on a phone.
      const isWebDesktop = html.classList.contains("web-desktop");
      html.classList.toggle(
        "desktop-rail",
        isWebDesktop && railShowsOn(pathname, getNotFoundPathname()) && railUserPresent,
      );
    };
    apply();
    // Published so NotFound's `setNotFoundPathname` can re-apply the moment it
    // reports itself, regardless of which component's effect ran first.
    reapplyShellClasses = apply;
    return () => {
      // Don't strip the classes on unmount — the next route effect will set
      // them correctly. Only the re-apply hook is released.
      if (reapplyShellClasses === apply) reapplyShellClasses = null;
    };
  }, [pathname, railUserPresent, definiteGuest, framedGuest]);

  // Web-desktop detection. Independent of route (the chrome/layout applies on
  // every signed-in fixed-shell page), so it lives in its own effect that runs
  // once and self-updates via the matchMedia change event.
  useLayoutEffect(() => {
    const html = document.documentElement;

    // Hard gate: native app is NEVER web-desktop. Bail before touching the
    // class so a native build can't accidentally flip it via any code path.
    if (isNativePlatform || typeof window.matchMedia !== "function") {
      html.classList.remove("web-desktop");
      return;
    }

    const mql = window.matchMedia(WEB_DESKTOP_QUERY);
    const apply = (matches: boolean) => {
      html.classList.toggle("web-desktop", matches);
      // `desktop-rail` is computed FROM `web-desktop` (the effect above reads
      // the class), but that effect only re-runs on a route or user change.
      // Without this, a window widened from phone to desktop width got
      // `web-desktop` and the rail, but never `desktop-rail`, so nothing was
      // inset and the page ran under the rail until the next navigation
      // (measured on /admin?view=idvreview resized 375 -> 1440: the card's
      // right edge at 1408 against the rail's left edge at 1192;
      // Q?admin-rail-resize). Narrowing back left a stale `desktop-rail` on
      // a phone-width page the same way.
      reapplyShellClasses?.();
    };
    apply(mql.matches);

    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    // addEventListener is the modern API; older Safari needs addListener.
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, []);
};
