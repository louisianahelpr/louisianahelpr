import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import Navbar, { navSection } from "@/components/Navbar";
import Footer from "@/components/Footer";
import AppShell from "@/components/AppShell";
import { routeHasDock } from "@/components/mobileNav/mobileNavHelpers";
import { useNotFoundPathname } from "@/lib/notFoundPath";
import { isNativePlatform } from "@/lib/nativeInit";
import { useAuthReady } from "@/hooks/useAuthReady";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";

/**
 * PublicLayout — shared chrome for the public marketing / SEO surface
 * (landing, /jobs, /help).
 *
 * Gives every marketing page ONE consistent nav (the shared <Navbar>) and
 * ONE footer (<Footer>). The page's own content renders as {children}
 * between the nav spacer and the footer — these pages stay document-scroll
 * (`min-h-screen` / `bg-premium-page`), never AppShell.
 *
 * A shared "ready to start?" CTA band used to live above the footer, gated on
 * a `showCtaBand` prop that defaulted to false. It read as repetitive stacked
 * over the footer, so every one of the call sites either passed
 * `showCtaBand={false}` or omitted it — the band, its four copy props
 * (ctaHeadline / ctaSubcopy / ctaLabel / ctaTo) and the `/#how-it-works` link
 * inside it never rendered once. Removed 2026-08-25 rather than left as a
 * dormant second conversion surface.
 */
interface PublicLayoutProps {
  children: ReactNode;
  /**
   * Drop the spacer that clears the fixed Navbar. The landing hero is
   * designed to flow UNDER the transparent nav, so it opts out; every
   * other page keeps the spacer so content starts below the nav.
   */
  noNavSpacer?: boolean;
  /**
   * Render the site Footer (default true). A page whose body is still
   * LOADING passes false until its content has settled (Q1312, /browse):
   * a footer painted under a loading placeholder has to be held off-screen by
   * a screen-tall reserve, or it jumps when the content lands (CLS), and that
   * reserve is the blank band the owner saw between a short page's content and
   * its footer. A footer that first appears AFTER the content is a new node,
   * not a shift, so no reserve is needed.
   */
  footer?: boolean;
  /**
   * The landing page (owner-approved redesign, 2026-10-20): wraps the page in
   * `.landing-page` (its warm spec tokens, light and dark, in index.css) and
   * gives the Navbar and Footer their landing look. Only Index passes it.
   */
  landing?: boolean;
  /**
   * Q2836 (owner pop-up 2026-11-29, "One look for both"): the in-app look wherever the screen is not the wide desktop
   * browser, phone web and the native app alike, signed in or out; the desktop browser keeps the marketing Navbar and
   * Footer. Legal, Help center and Contact support pass it (through PublicHeaderPage). Without it a page still splits
   * on isNativePlatform (Q?public-shell-rest). Guard: src/test/oneLookPhoneAndApp1129.test.tsx.
   */
  phoneAppChrome?: boolean;
}

const PublicLayout = ({
  children,
  noNavSpacer = false,
  footer = true,
  landing = false,
  phoneAppChrome = false,
}: PublicLayoutProps) => {
  const location = useLocation();
  const isWebDesktop = useIsWebDesktop();
  const { user } = useAuthReady();
  const notFoundPath = useNotFoundPathname(); // L8: the 404 keeps the dock, so it keeps the clearance
  const rootRef = useRef<HTMLDivElement>(null);
  // Walk 12-1 #59: App.tsx's "Skip to content" points at #main-content, a <main> that holds this page's Navbar too, and
  // has no tabindex, so the next Tab landed on the header's "Helpr home" again. On the marketing frame the skip link
  // moves focus to the page body under the header instead. Kept here (a lazy page chunk), not in App.tsx's boot code.
  // The body div stays a bare `flex-1` in the markup (index.html's landing shell and /browse's raw HTML copy it byte for
  // byte: landingShellMatchesHero, browseShellFooter), so it becomes focusable only when the skip link is used.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const content = rootRef.current?.querySelector<HTMLElement>(":scope > .flex-1");
      if (!content || !target?.closest("[data-skip-link]")) return;
      e.preventDefault();
      content.tabIndex = -1;
      content.style.outline = "none";
      content.focus();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  // TWO VERSIONS OF EVERY SHARED PAGE — public and signed-in (owner,
  // 2026-08-30: "there should be a public and signed in version of help and
  // legal ... there should not be any redirection back to public pages once
  // they are signed in").
  //
  // /help, /legal and /support are reachable BOTH from the marketing site
  // (Footer destinations, logged out) and from inside the app (Profile → Legal
  // & Policies, Help Center). Membership is NOT one of them any more: the
  // standalone /subscription route was removed in 49f4f2f30 and it lives only
  // at /profile?tab=subscription. They used to render
  // marketing chrome — the Navbar with its Log In / Get Started CTAs and the
  // "download on the App Store" Footer — to everyone, so a signed-in person
  // opening Legal from their Profile was dropped onto the marketing site
  // wearing sign-up buttons they had already used.
  //
  // The split used to be `isNativePlatform`, which is the wrong axis twice
  // over: it gave signed-in WEB users marketing chrome, and it split phone-web
  // from the native app (one surface — they must never diverge). It is now
  // AUTH: signed in, or native, means the in-app shell.
  // Q2836: a phoneAppChrome page picks by WIDTH (one look for phone web and the app), never by the flag.
  const useAppChrome = !!user || (phoneAppChrome ? !isWebDesktop : isNativePlatform);

  // In-app shell: AppShell + a status-bar cap for the notch inset, dropping the
  // marketing nav, footer and web nav spacer. The global MobileNav supplies
  // bottom navigation on authed routes, so reserve that space only when the
  // current route carries the bottom bar. Centralised here so no PublicLayout
  // page can regress the marketing footer onto the app surface.
  if (useAppChrome) {
    const reserveBottomNav = routeHasDock(location.pathname, notFoundPath);
    const statusBarCap = (
      <div
        aria-hidden
        style={{
          paddingTop: "var(--safe-area-top, 0px)",
          background: "hsl(var(--surface-band))",
        }}
      />
    );
    return (
      <AppShell
        header={statusBarCap}
        reserveBottomNav={reserveBottomNav}
        className="bg-premium-page"
        contentClassName="bg-premium-page"
      >
        {children}
      </AppShell>
    );
  }

  return (
    // overflow-x-clip: structural guarantee for CLAUDE.md's "every page must FIT
    // THE SCREEN — no horizontal overflow" rule. Decorative ambient halos
    // (WarmHalo's `-inset-16 sm:-inset-24 lg:-inset-32`) intentionally bleed past
    // their parent, which was widening the scroll area at 375px (a marketing page
    // overflowed 42px, /subscription 4px) and dragging every `w-full` fixed
    // element out with it. `clip` not `hidden`: it does NOT create a scroll
    // container, so sticky children still stick, and the fixed Navbar/mesh keep
    // the viewport as their containing block and are not clipped.
    /* Bottom padding is dock clearance + safe area, but WITHOUT the extra
       `1rem` that Tailwind's `safe-nav` token adds. `<Footer>` is the last
       child and carries its own internal padding, so that rem was a visible
       dead band under the footer on every marketing page — 16px once
       `--bottom-nav-h` collapsed to 0 (which it does here, since the dock
       never renders on marketing routes).

       Still expressed in terms of `--bottom-nav-h` rather than hardcoded to
       zero: if a PublicLayout route ever does show the dock, the footer must
       not slide underneath it. */
    <div className={`min-h-screen page-warmth pb-[calc(var(--safe-area-bottom,0px)_+_var(--bottom-nav-h,96px))] relative flex flex-col overflow-x-clip${landing ? " landing-page" : ""}`} ref={rootRef}>
      {/* Global mesh behind every section — matches the landing surface. */}
      <div aria-hidden className="mesh-gradient-global" />

      {/* Interior pages (with a nav spacer) keep the Heritage Gold hairline
          from the top so the nav has a visible bottom edge against the page
          surface. The landing hero (noNavSpacer) stays transparent until
          scroll so it can float over the photo. */}
      {/* Nav renders in the SAME glass-transparent + backdrop-blur state
          on every public page (landing, membership, help,
          legal). Previously interior pages used `solid=true` which added
          a bordered olive surface — that made every non-landing page's
          top nav look different from the landing. Uniform now. */}
      <Navbar solid={false} landing={landing} />
      {/* Spacer clears the fixed Navbar EXACTLY: its bar (`--public-nav-h`,
          h-14 / lg h-16) plus the same `max(inset, 0.25rem)` top padding the
          Navbar itself wears. It adds NO breathing band of its own any more
          (Q176, owner 2026-09-23: too much space above the title at phone
          width): it used to be `max(inset, 1.5rem) + 3rem` = 72px under a 60px
          bar, 12px of dead air stacked on PageHeader's own gap. The gap under
          the nav belongs to PageHeader (`--shell-gap`), as on every signed-in
          page. The landing hero opts out (noNavSpacer) so it flows under the
          nav. */}
      {/* Polish audit 11-27 #7: no bar on a guides page below 768px (Navbar), so no spacer for it either; the safe-area
          inset stays. */}
      {!noNavSpacer && (
        <div
          aria-hidden
          data-public-nav-spacer=""
          className={navSection(location.pathname) === "guides" ? "max-[767px]:!h-[var(--safe-area-top,0px)]" : undefined}
          style={{ height: "calc(max(var(--safe-area-top, 0px), 0.25rem) + var(--public-nav-h))" }}
        />
      )}

      {/* A "Back to home" link used to live here, gated on
          `!noNavSpacer && !hideHomeLink && pathname !== "/"`. It was dead:
          every one of the 8 PublicLayout call sites passes `noNavSpacer` or
          `hideHomeLink`, so the condition could never be true and the link
          has never rendered. Removed 2026-08-14 rather than left to imply a
          back affordance that does not exist. The now-unused
          `hideHomeLink` prop was removed with it. */}

      <div className="flex-1">{children}</div>

      {footer && <Footer landing={landing} />}
    </div>
  );
};

export default PublicLayout;
