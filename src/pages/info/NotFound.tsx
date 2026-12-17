import { useLocation, useNavigate, Link, Navigate } from "react-router-dom";
import { bareListingPath } from "@/components/declutter/DeclutterBareIdRedirect";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { report } from "@/lib/errorLogger";
import { usePageMeta } from "@/hooks/usePageMeta";
import PublicLayout from "@/components/marketing/PublicLayout";
import { setNotFoundPathname } from "@/hooks/useAppShellViewport";
import { wordInLang as w } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { Input } from "@/components/ui/input";
import { useAuthReady } from "@/hooks/useAuthReady";
import { heroSearchTargets } from "@/components/landing/heroSearch";
import { suggestFor } from "@/lib/notFoundSuggest";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { guestHasLandingPage } from "@/lib/guestHasLandingPage";
import { optionalLazy } from "@/lib/optionalLazy";

/** FTU-1122: the guest top row, loaded only for a signed-out phone visitor (a failed load just draws no bar). */
const AppTopBar = optionalLazy(() => import("@/components/sections/AppTopBar").then((m) => ({ default: m.AppTopBar })), "NotFoundAppTopBar");

/**
 * NotFound — the catch-all `path="*"` route.
 *
 * It now wraps in PublicLayout, so it carries the same marketing Navbar +
 * Footer as /jobs, /help and /legal (owner, 2026-08-24, audit V12). This
 * REVERSES an earlier note here which argued a 404 should stay chrome-less
 * so the two big CTAs were the only way out and the visitor couldn't
 * "wander off into invalid space". The reasoning didn't survive contact with
 * how people actually arrive: a 404 is reached by a stale bookmark, a bad
 * external link, or a typo — the visitor's next move is usually "find the
 * real page", and the two CTAs on offer (back, home) cannot serve that.
 * What it draws for that (FTU-1123/FTU-1617, 12-3): a "Did you mean …?" link for a mistyped or cut-off address, a
 * search box (jobs and Declutter, the landing's /search), a Jobs · Declutter · Gift guides row, and the footer. It was also the ONE
 * public route with bespoke chrome, so a wrong URL made the site look like
 * it had changed identity at the worst possible moment for trust.
 *
 * The body is a plain heading, one line, one "Go home" button and a link row
 * (walk 12-1 #97/#171: no card frame, no circled icon).
 *
 * On NATIVE, PublicLayout renders AppShell instead of the marketing chrome
 * (no App Store footer inside the app), so the in-app 404 is unaffected.
 */
/**
 * F419 (audit 11-10): a dead /messages/<id> link (a removed conversation, an old notification) said only "Page not
 * found"; it now says it was a conversation and the one button opens the inbox. Every other path keeps the general
 * words. "Page not found" stays in the general title so e2e/errorScreens.ts's 404 pattern still sees the screen.
 */
export function notFoundCopy(pathname: string): { title: string; body: string; primary: string; primaryTo: string } {
  if (/^\/messages\/[^/]+/.test(pathname)) {
    return {
      title: w("pub.nf.msgTitle", "We couldn’t find that conversation"),
      body: w("pub.nf.msgBody", "It may have been removed, or the link may be old."),
      primary: w("pub.nf.msgPrimary", "Go to my messages"),
      primaryTo: "/messages",
    };
  }
  return {
    // Design audit areas 11-18 #1: Spanish for a Spanish reader (English otherwise, word for word as before).
    title: w("pub.nf.title", "Page not found"),
    body: w("pub.nf.body", "This page doesn’t exist or has moved. The link may be old."),
    primary: w("pub.goHome", "Go home"),
    primaryTo: "/",
  };
}

/**
 * Q2801 (Sentry JAVASCRIPT-5J, 2026-11-13): "404 — non-existent route: /sponsor." A link written at the end of a
 * sentence ("see louisianahelpr.com/sponsor.") carries the sentence's full stop, and mail link scanners and people
 * copy it whole. A path that is only a real path plus trailing punctuation goes to that path; nothing is reported for
 * the punctuated one (the clean path is judged on its own when it renders, so an unknown one still reports).
 * @returns the path without its trailing punctuation, or null when there is none to drop.
 */
export function withoutTrailingPunctuation(pathname: string): string | null {
  const clean = pathname.replace(/[.,;:!)\]'"’”]+$/u, "");
  if (clean === pathname) return null;
  return clean || "/";
}

/**
 * 2026-11-15 (error_logs 18:26Z): "404 — non-existent route: /sponsor&source=gmail&ust=1794853458143000&sa=E". Gmail
 * wraps links as google.com/url?q=<link>&source=gmail&..., and a bad decode glues its own parameters onto the path;
 * other mail clients leave the link's own "?" encoded (/sponsor%3Fref%3Dx). A real route never has "&" or an encoded
 * "?"/"&" in its path, and this only runs when no route matched, so the path is cut at the first one, then any
 * trailing punctuation is dropped. The sponsor's ref code is the one parameter worth keeping from the junk: a
 * "ref=<code>" in it (encoded or not) becomes ?ref=<code>, unless the real query already names a ref.
 * @returns where the link meant to go, or null when the path is already clean.
 */
export function mangledLinkTarget(pathname: string, search: string): { pathname: string; search: string } | null {
  const cut = pathname.search(/&|%3f|%26/iu);
  const head = cut === -1 ? pathname : pathname.slice(0, cut);
  const junk = cut === -1 ? "" : pathname.slice(cut);
  const clean = withoutTrailingPunctuation(head) ?? (head || "/");
  if (clean === pathname) return null;
  const params = new URLSearchParams(search);
  let decoded = junk;
  try {
    decoded = decodeURIComponent(junk);
  } catch {
    // A lone "%" in the junk: read it undecoded; "ref=" written plainly still matches.
  }
  const ref = /(?:^|[^a-z0-9_])ref=([a-z0-9_-]+)/iu.exec(decoded)?.[1];
  if (ref && !params.has("ref")) params.set("ref", ref);
  const query = params.toString();
  return { pathname: clean, search: query ? `?${query}` : "" };
}

const NotFound = () => {
  // The SPA serves unknown paths with a 200 status, so the 404 page must
  // be explicitly non-indexable to keep junk URLs out of search results.
  usePageMeta({
    // Design audit areas 11-18 #20: one tab title for every not-found screen.
    title: "Not found — Helpr",
    description: "The page you’re looking for doesn’t exist or has been moved.",
    robots: "noindex",
    noCanonical: true,
  });
  const location = useLocation();
  const navigate = useNavigate();
  useLanguage(); // re-render when the reader switches language or the Spanish words arrive
  const copy = notFoundCopy(location.pathname);
  const meant = useMemo(() => mangledLinkTarget(location.pathname, location.search), [location.pathname, location.search]);
  // FTU-1123: a link to the page a mistyped or cut-off address most likely meant (never a redirect).
  const didYouMean = useMemo(() => suggestFor(location.pathname), [location.pathname]);
  // FTU-1617: the landing's search box, left empty (/search doesn't look in guides or pages, so the bad path is no help).
  const { user, isReady } = useAuthReady();
  const [query, setQuery] = useState("");
  const searchLabel = w("hero.searchLabel", "Search jobs and Declutter");
  // FTU-1122 (audit 12-03): a signed-out phone visitor (in-app look, no dock, no footer) gets the guest
  // /browse top row: the H emblem and Join / Log in. Members and the desktop browser keep what they had.
  // Review: only once auth has settled, so a member never flashes the guest row or the explainer line.
  const isWebDesktop = useIsWebDesktop();
  const knownGuest = isReady && !user;
  const guestPhone = knownGuest && !isWebDesktop;

  useEffect(() => {
    // FTU-1618: a mangled link is redirected during render (below), so it is never reported as a 404.
    if (meant !== null) return;
    report(new Error(`404 — non-existent route: ${location.pathname}`), {
      severity: "info",
      tags: { source: "NotFound", route: location.pathname },
    });
  }, [location.pathname, meant]);

  // Tell useAppShellViewport that THIS pathname is the catch-all, so it drops
  // the `html.app-shell` 100dvh/overflow:hidden lock. Without it the nav +
  // footer this page now carries are taller than a viewport and everything
  // past the fold — including "Back to Home" on a phone — is unreachable.
  // The route table can't express "every path that isn't a route", so the
  // page reports itself; see setNotFoundPathname.
  useEffect(() => {
    setNotFoundPathname(location.pathname);
    return () => setNotFoundPathname(null);
  }, [location.pathname]);

  // FTU-1618: a link with a trailing full stop or mail-app junk goes straight to the page it meant, before any 404
  // markup paints (the redirect used to run in an effect, after "Page not found" had flashed).
  if (meant !== null) {
    return <Navigate to={{ pathname: meant.pathname, search: meant.search, hash: location.hash }} replace />;
  }

  return (
    // page-warmth + mesh-gradient-global are NOT repeated here: PublicLayout
    // already paints both, and stacking a second mesh over the first doubled
    // the gradient's opacity.
    //
    // Not a bespoke "Helpr · LA" wordmark over a giant "404" (audit 2026-10-21), and since walk 12-1 #97/#171 not the
    // EmptyState card either: plain words and one way home.
    <PublicLayout phoneAppChrome>
      {guestPhone && <div className="px-5" data-not-found-guest-bar=""><Suspense fallback={null}><AppTopBar desktopGap={false} backHome={guestHasLandingPage()} /></Suspense></div>}
      <div className="flex justify-center px-5 py-12 sm:py-20" data-testid="not-found">
        {/* Walk 12-1 #97 / #171 (11-30 #61's fix, finished): no card frame and no circled icon. A plain heading, one line,
            one 48px "Go home" and one quiet link row. The heading is the page's one h1 and says "Page not found", so
            e2e/errorScreens.ts's 404 pattern still sees the screen. */}
        <div className="w-full max-w-[440px] flex flex-col items-center text-center" data-not-found-body="">
          <h1 className="font-sans font-bold leading-tight break-words [text-wrap:balance] text-headline-hero" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>{copy.title}</h1>
          <p className="mt-2 font-sans text-ds-15 leading-relaxed max-w-[26rem] break-words [text-wrap:balance]" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>{copy.body}</p>
          {/* FTU-1616 (audit 12-03): for many first-timers this is the first screen they see, so say what the site is. */}
          {knownGuest && (
            <p className="mt-2 font-sans text-ds-15 leading-relaxed max-w-[26rem] break-words [text-wrap:balance]" style={{ color: "hsl(var(--olivewood) / 0.8)" }} data-not-found-what="">
              {`Louisiana Helpr: ${w("hero.subhead", "Hire help, find work, or buy and sell. One account, real neighbors.")}`}
            </p>
          )}
          {didYouMean && (
            <p className="mt-3 font-sans text-ds-15" style={{ color: "hsl(var(--ink-deep))" }} data-not-found-did-you-mean="">
              {w("signup.didYouMean", "Did you mean")}{" "}
              <Link to={didYouMean} className="font-semibold underline underline-offset-2">{`louisianahelpr.com${didYouMean}`}</Link>
              {w("signup.didYouMeanEnd", "?")}
            </p>
          )}
          <div className="mt-6 flex flex-col items-center gap-3 w-full">
            {/* Audit 11-30 Low #61: one 48px "Go home", then one quiet link row, no "Go back" (five actions read as
                a menu). F032 (owner UI audit 11-09) still holds: Jobs and Declutter are one tap away, and the guides
                too (audit 1123 LA-7). */}
            <Button asChild variant="primary" size="authMain" className="w-full max-w-[280px] rounded-full">
              <Link to={copy.primaryTo}>{copy.primary}</Link>
            </Button>
            {/* V-660 (audit 12-03): outlined pills, not olive words between dots, so a phone reader sees four buttons. */}
            <nav aria-label={w("pub.notFoundMore", "More places")} className="flex flex-wrap items-center justify-center gap-2 text-ds-14 font-semibold" data-not-found-quick-links="">
              <Link to="/browse" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" style={{ color: "hsl(var(--bark))" }}>{w("pub.jobsLink", "Jobs")}</Link>
              <Link to="/declutter" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" style={{ color: "hsl(var(--bark))" }}>{w("pub.nf.declutterLink", "Declutter (buy and sell)")}</Link>
              <Link to="/gift-guides" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" style={{ color: "hsl(var(--bark))" }}>{w("pub.giftGuides", "Gift guides")}</Link>
              {/* FTU-1135/FTU-1559: a way to ask for help with the link they followed (no footer on a phone). */}
              <Link to="/help" className="inline-flex min-h-11 items-center rounded-full border border-border bg-card px-4" style={{ color: "hsl(var(--bark))" }} data-not-found-help="">{w("pub.nf.helpLink", "Help")}</Link>
            </nav>
            <form
              role="search"
              aria-label={searchLabel}
              className="relative w-full max-w-[360px] mt-1"
              data-not-found-search=""
              onSubmit={(e) => {
                e.preventDefault();
                const to = heroSearchTargets(query);
                navigate(user ? to.signedIn : to.signedOut);
              }}
            >
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                maxLength={80}
                aria-label={searchLabel}
                placeholder={searchLabel}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-12 rounded-full pl-10"
              />
            </form>
          </div>
        </div>
      </div>
    </PublicLayout>
  );
};

/** FTUD-286: /declutter/<listing id> has no route of its own; it lands here and goes to the item page. */
const NotFoundOrListing = () => {
  const { pathname, search, hash } = useLocation();
  const to = bareListingPath(pathname);
  return to ? <Navigate to={`${to}${search}${hash}`} replace /> : <NotFound />;
};

export default NotFoundOrListing;
