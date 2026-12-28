import { Link, useLocation } from "react-router-dom";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Suspense, forwardRef, useEffect, useState } from "react";
import { optionalLazy } from "@/lib/optionalLazy";
import { prefetchRoute } from "@/lib/routePrefetch";
import HelprMark from "@/components/HelprMark";
import { wordInLang as navWord } from "@/lib/i18n/inLang";
import { cn } from "@/lib/utils";
import { PUBLIC_CONTAINER } from "@/lib/publicContainer";
import { useOfflineBannerOffset } from "@/lib/offlineBannerLayout";
import { useAuthReady } from "@/hooks/useAuthReady";
import { isDesktopRailRoute } from "@/lib/desktopNavRoutes";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { isNativePlatform } from "@/lib/nativeInit";
import { giveawayLinkShows } from "@/components/giftGuidesPromoGate";
import { guideSeasonOver } from "@/lib/guideSeason.mjs";
import { guestReturnPath, loginUrlFor, signupUrlFor } from "@/lib/jobIntent";

// FTU-0066: the English / Español switch in the guest bar too, so a Spanish reader does not have to scroll to the
// footer. Lazy, as in Footer, so it stays off the landing's first paint.
const LanguageToggle = optionalLazy(() => import("@/components/LanguageToggle").then((m) => ({ default: m.LanguageToggle })), "LanguageToggle");

interface NavbarProps {
  /**
   * Force the bordered/opaque "scrolled" chrome from the top of the page,
   * independent of scroll position. Interior pages (anything with a nav
   * spacer) opt in so the Heritage Gold hairline always marks where the
   * nav ends — otherwise the transparent nav has no visible bottom edge
   * against the page surface. The landing hero leaves this off so the nav
   * floats over the photo until the user scrolls.
   */
  solid?: boolean;
  /**
   * The landing page. Since F017 (owner UI audit 11-09) every public page's bar is centred at the landing's 78rem
   * measure, so the bar no longer differs; the prop stays for PublicLayout's call and as the landing marker.
   * Its contents are the same bar as every other public page (owner, 2026-10-21: "Jobs | Log in · Join free").
   */
  landing?: boolean;
}

/**
 * Owner 11-21: "no need to show home in the top nav bar when jobs, declutter and holiday gift guides are selected
 * because they have a back button to the left of the title". V-098 (audit 12-25): Jobs and Declutter lost that back
 * arrow on Dec 22 (86ea6e59b2), so they show Home again; the gift guides (/gift-guides/..., with /holidays, polish audit
 * 1122 #28) keep their arrow and stay without it. The H logo still links home everywhere. Guard: src/test/declutterGuestHomeLinks1120.test.tsx.
 */
const NAV_HOME_HIDDEN_ON = ["/gift-guides", "/holidays"] as const;
const navHomeHiddenOn = (path: string) => NAV_HOME_HIDDEN_ON.some((p) => path === p || path.startsWith(`${p}/`));

/**
 * Audit 11-21 (P19): on /browse "Jobs" had aria-current but looked like every other link, and on /jobs/<id> no link was
 * current at all. The section a path belongs to (a job page is Jobs, an item page is Declutter), and the visible mark
 * the current link wears: the brand olive and an underline (colour is never the only signal).
 */
export function navSection(path: string): "jobs" | "declutter" | "guides" | null {
  const under = (p: string) => path === p || path.startsWith(p + "/");
  if (under("/browse") || under("/jobs")) return "jobs";
  if (under("/declutter")) return "declutter";
  // Guide consistency audit 1122 #2: the Holiday Hub is a page of the guides' menu, so the gift guides link is current there.
  // FTU-0915: so is its "hire a Helpr" page.
  if (under("/gift-guides") || path === "/holidays" || path === "/holidays/hire-a-helpr") return "guides";
  return null;
}
const NAV_CURRENT_MARK = "aria-[current=page]:text-[hsl(var(--bark))] aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-[6px]";
/**
 * Round 4 (D-002, owner 12-22 DECISIONS.md: the signed-out phone header is the logo and "Join / Log in", nothing else;
 * it replaces the 11-22 icon row): the section links start at 480, where their words fit. Below it the landing's cards,
 * the Jobs and Declutter tabs and its gift guides band carry them. Guard: src/test/phoneNavIcons1122.test.tsx.
 */
const NAV_LINK_FROM_480 = "max-[479px]:hidden";

const Navbar = forwardRef<HTMLElement, NavbarProps>(({ solid = false, landing = false }, ref) => {
  // F017: the landing no longer changes the bar's container (one on every public page, PUBLIC_CONTAINER). Owner 11-22
  // ("On the landing there is no icon for job or declutter"): the landing's phone bar is now the same as every other
  // public page's (it used to drop Jobs and Declutter below 640, D021 11-10). Owner 11-19 ("make sure the guides can be
  // easily viewed and accessed when signed in or out"): the gift guides link shows at every phone width on every page.
  // The phone bar makes room: below 480 Jobs, Declutter and the gift guides are their section icons (named by sr-only
  // words; owner 11-22: "you don't need to show guide at the top top anymore the icon is fine"), each a 44px-wide target,
  // the gaps tighten, the divider waits for sm, and below 400 the bar's side gutter is 12px. Measured in headless Chrome
  // with the app's Montserrat at 320-767 (English fits at every width). Guard: src/test/navGiftGuidesOnPhone1118.test.tsx.
  // Session-only auth (no profile DB round-trip) so the marketing nav can
  // reflect logged-in state: an authenticated visitor landing on a public
  // page (/legal, /) sees none of the signed-out "Jobs | Log in · Join free"
  // actions (see below).
  const { user } = useAuthReady();
  // Walk 12-1 #23: every word here comes from wordInLang, which reads the language store but does not subscribe to
  // it. Subscribing re-renders the bar when the Spanish dictionary arrives (or the language changes); before, it
  // switched only if a parent happened to re-render, so "Join / Log in" could stay English over a Spanish page.
  const { lang } = useLanguage();
  // Exec review 12-07 E3: the Spanish bar overflowed from md to about 830px ("Guías de regalos navideños" is 207px; at
  // 768 the logo touched "Trabajos" and "Únase gratis" sat 11px from the edge) and had 1px between logo and first link
  // at 1024. The full wording came back at xl, where "Contratar ayuda local" joins the bar too, and cut off "Únase" at
  // 1280 (Dec 22); the bar stops growing there, so in Spanish the short gift-icon "Guías" link stays at every width. English keeps the full words from md up (owner 11-18), where it fits.
  // Guard: src/test/navSpanishMdBand1207.test.tsx.
  const fullGuidesFrom = lang === "es" ? "hidden" : "hidden md:inline-flex";
  // Same reason: with "25 días" in it the Spanish bar at 1024 ran 35px into the gutter. NEW-11 (audit 12-25): in English
  // "25 Days" pushed Join free 47px off a 1024 screen on every page that shows Home, so it waits for 1180 (it needs 1119).
  const giveawayFrom = lang === "es" ? "hidden xl:inline-flex" : "hidden min-[1180px]:inline-flex";
  const shortGuidesUntil = lang === "es" ? "" : "md:hidden";
  // On the wide desktop *website*, a signed-in visitor already has the
  // persistent RIGHT rail (DesktopSidebarNav) on app/marketing routes the rail
  // covers (e.g. /jobs, /browse). Showing this top marketing nav too would
  // stack two navs with a redundant "Open app" CTA — so step aside and let the
  // rail be the sole chrome. Guests keep the marketing nav (the rail's
  // destinations are all auth-gated), and the rail itself stays hidden on
  // native + narrow viewports, so this only suppresses the genuine overlap.
  const isWebDesktop = useIsWebDesktop();
  const location = useLocation();
  // FTU-0146: on a job, item or other guest content page, Log in and Join come back to it.
  const guestBack = guestReturnPath(location.pathname, location.search);
  const joinTo = guestBack ? signupUrlFor(guestBack) : "/signup";
  const railOwnsNav = isWebDesktop && !!user && isDesktopRailRoute(location.pathname);
  // Phone polish audit 1125 #5 (owner 11-25: "polish the signed out and in version on phones"): a signed-out phone had
  // TWO headers on every gift guides page (this bar, fixed, over the guides' own "← Gift guides ≡" row). Up to 767px on
  // the guides' pages (every guide, deals day, printable, fun page and the Holiday Hub: navSection "guides") the bar is
  // drawn at the page's top and scrolls away with it, so once a shopper scrolls only the guides' row and the gifts are
  // on screen. The spacer under it is unchanged, so nothing moves at the top. Every other page, and 768px up, keep the
  // fixed bar. Guard: src/test/guidesPhonePolish1125.test.tsx.
  // Polish audit 11-27 #7 (owner rule 11-22, guides phone header = back + "Gift guides" + ≡ only, which signed in already
  // matched): scrolling away still showed two header rows at the top. Up to 767px the bar is not drawn at all on the
  // guides' pages for a guest; "Join / Log in" is the first row of the guides' ≡ menu (GiftGuidesPhoneSheet) instead.
  const guidesPhoneNoBar = navSection(location.pathname) === "guides";
  // This nav is `position: fixed; top: 0`, so the global OfflineBanner (also
  // fixed at top:0) would overlay it. The `#root` padding that reserves space
  // for the banner on document-scroll pages can't move a fixed element, so
  // shift the nav's own top down by the banner's reserved height. 0 normally.
  const bannerOffset = useOfflineBannerOffset();
  // Owner decision 11-18 (hero mockup B, "Color band"): on the landing the hero's olive-to-cream band runs up behind
  // the bar, so at the very top the bar is see-through (landing-nav-top); from the first scroll it is the opaque white
  // bar again (P5-7, landingHeaderOpaque.test.ts). Starts true, so the HTML-drawn shell (index.html) matches.
  const [atTop, setAtTop] = useState(true);
  // Holiday audit 1121 #78: on every public page, once scrolled, the bar is opaque (nav-past-top): its 72% glass let
  // the page's text show through and run into the nav's own words at 375 ("Gift idea..." behind "Guides Log in").
  useEffect(() => {
    const read = () => setAtTop(window.scrollY <= 0);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);

  if (railOwnsNav) return null;

  return (
    <nav
      ref={ref}
      aria-label="Primary"
      data-nav-phone-hidden={guidesPhoneNoBar ? "" : undefined}
      className={cn(
        "fixed top-0 left-0 right-0 z-50 glass-nav",
        guidesPhoneNoBar && "max-[767px]:hidden",
        solid && "is-scrolled",
        landing && atTop && "landing-nav-top",
        !landing && !atTop && "nav-past-top",
      )}
      style={{
        // Subtle always-on backdrop blur so the nav reads as a floating
        // glass strip at every scroll position without triggering a
        // state change. Layers over the nav's existing bg (transparent
        // on landing, opaque on interior via is-scrolled).
        // Blur only — NO saturate(). `saturate()` on a backdrop filter
        // amplifies the colour of whatever passes beneath the bar, so the
        // olive "Join free" button and the dark emblem bled a green cast up
        // into the strip, and it shifted as the page scrolled under it. That is
        // the "green jumping shadow" and the "jumping colours": not a shadow at
        // all, but the nav re-saturating live content behind itself.
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        // The iOS Capacitor WebView is edge-to-edge (`overlaysWebView: true`
        // in capacitor.config.ts + setOverlaysWebView({overlay:true}) in
        // nativeInit.ts), so the status bar overlaps the WebView on every
        // platform. Pad by the safe-area top inset (clamped to 0.25rem so the
        // logo isn't flush on browsers that report a zero inset).
        paddingTop: "max(var(--safe-area-top, 0px), 0.25rem)",
        top: bannerOffset ? `${bannerOffset}px` : undefined,
      }}
    >
      <div
        className={cn(
          `w-full flex items-center justify-between h-[var(--public-nav-h)]
          pl-[max(1.25rem,var(--safe-area-left,0px))] pr-[max(1.25rem,var(--safe-area-right,0px))]
          sm:pl-[max(2rem,var(--safe-area-left,0px))] sm:pr-[max(2rem,var(--safe-area-right,0px))]
          lg:pl-[max(3rem,var(--safe-area-left,0px))] lg:pr-[max(3rem,var(--safe-area-right,0px))]`,
          // F017 (owner UI audit 11-09): every public page's bar sits in the landing's 78rem container (it used to be
          // the landing's alone, so the logo and links jumped between / and /browse). PublicHeaderPage holds its
          // title and body to the same container (PUBLIC_CONTAINER).
          PUBLIC_CONTAINER,
        )}
      >
        {/* Emblem + wordmark on the MARKETING nav. This is the public,
            first-impression surface, and the wrought-iron H is the most
            distinctive part of the brand — it previously appeared only on
            the auth screens. The authed DashboardHeader deliberately stays
            wordmark-only (hideEmblem): in-app the user already knows where
            they are, and the top bar is tight on vertical space. */}
        {/* emblemOnly (owner): the crest alone, no "Helpr · LA" wordmark. The
            emblem keeps alt="Helpr", so the link's accessible name is unchanged
            — dropping the words must not drop the name. */}
        {/* The H logo on every bar, the landing's included (owner, 2026-10-20 08:30Z:
            never the "Helpr" wordmark). */}
        <HelprMark to="/" size="md" emblemOnly lockup className="shrink-0" label={wordInLang("fd.nav.helprHome", "Louisiana Helpr home")} />
        {/* Smooth-scroll-to-top behavior on the marketing root used to
            live inline on this Link; HelprMark handles routing but if
            we want the same behavior in the future, replace with a
            local onClick wrapper. */}

        {/* ONE bar on every public page, the landing included (owner, 2026-10-21):
            signed out it reads "Jobs · Declutter | Log in · Join free" (on a phone, since owner 11-22, one
            "Join / Log in" button in place of the pair).
            "Jobs" is the public board (/browse), "Declutter" its guest Browse (owner
            11-04) and "Join free" is sign-up (/signup) on every page; "Get started"
            and "How it works" are gone. There is no hamburger (owner): the three
            things that matter fit the bar on a phone.
            A signed-in visitor gets NOTHING here (owner, 2026-08-30: "delete
            globally"): the app's own navigation (the desktop rail, the bottom
            nav on a phone) already carries them. */}
        {!user && (
          <div className="flex items-center gap-1 sm:gap-3">
            {/* Owner 11-20 (site polish A1): a "Home" link off the landing, from md up (the phone bar is full at 320;
                there the logo goes home). Owner 11-21: not on the Holiday gift guides pages either,
                whose own back arrow, left of the title, already goes home (NAV_HOME_HIDDEN_ON; route-based). */}
            {location.pathname !== "/" && !navHomeHiddenOn(location.pathname) && (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="hidden md:inline-flex rounded-full px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))]"
              >
                <Link to="/" data-testid="nav-home">{navWord("nav.home", "Home")}</Link>
              </Button>
            )}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={`rounded-full px-2 sm:px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))] ${NAV_CURRENT_MARK} ${NAV_LINK_FROM_480}`}
            >
              <Link
                to="/browse"
                aria-current={navSection(location.pathname) === "jobs" ? "page" : undefined}
                onMouseEnter={() => prefetchRoute("/browse")}
                onFocus={() => prefetchRoute("/browse")}
              >
                {/* Design audit areas 11-18 #1: Spanish for a Spanish reader (the footer's own word). */}
                {navWord("footer.jobs", "Jobs")}
              </Link>
            </Button>
            {/* Owner 11-04: Declutter next to Jobs. A guest reads its Browse too (BUY-16). */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={`rounded-full px-2 sm:px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))] ${NAV_CURRENT_MARK} ${NAV_LINK_FROM_480}`}
            >
              <Link
                to="/declutter"
                aria-current={navSection(location.pathname) === "declutter" ? "page" : undefined}
              >
                Declutter
              </Link>
            </Button>
            {/* FTU-0194 (fix queue 12-03): Find a Helpr, the directory for someone who wants to hire, was reachable only from
                the footer and a town page. Desktop only (xl up), where the bar has room; the phone bar is full. */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden xl:inline-flex rounded-full px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))]"
            >
              <Link to="/helprs" data-testid="nav-find-helpr">{wordInLang("footer.hireLocal", "Hire local help")}</Link>
            </Button>
            {/* Owner 2026-11-18: "Holiday gift guides" in the public top bar, in full from md up; below md the short
                "Guides" link under it takes its place. */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={`${fullGuidesFrom} rounded-full px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))] ${NAV_CURRENT_MARK}`}
            >
              <Link
                to="/gift-guides"
                aria-current={navSection(location.pathname) === "guides" ? "page" : undefined}
                data-testid="nav-gift-guides"
              >
                {guideSeasonOver() ? wordInLang("nav.giftGuides", "Gift guides") : wordInLang("landing.giftGuides.title", "Holiday gift guides")}
              </Link>
            </Button>
            {/* V-052 (fix queue 12-3 Q3-04): visitors from the 25 Days posts on Facebook could not find the giveaway. Dec 1
                to 25, website only, beside the gift guides from 1180 up (below it the bar is full, NEW-11; the landing's 25 Days strip
                is there). Guard: src/test/fixQueue1203/q3-04-hidden-giveaway.test.tsx. */}
            {giveawayLinkShows(isNativePlatform) && (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className={`${giveawayFrom} rounded-full px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))]`}
              >
                <Link to="/25days" data-testid="nav-25days">{wordInLang("g.giveawayShort", "25 Days")}</Link>
              </Button>
            )}
            {/* Owner 2026-11-18, on the phone landing: "Where am I suppose to find the holiday guides here? Shouldn't it be
                on the top nav?" (this overrides 11-04's phone bar of only Jobs, Declutter, Log in and Join free). Below md
                the bar has a short gift guides link with the gift icon, named "Gift guides" (sr-only). Since round 4 (D-002)
                it shows from 480 to md, the icon and the word "Guides"; a narrower phone has it on the landing (GiftGuidesBand).
                Guard: src/test/navGiftGuidesOnPhone1118.test.tsx. */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={`${shortGuidesUntil} gap-1 rounded-full px-2 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))] ${NAV_CURRENT_MARK} ${NAV_LINK_FROM_480}`}
            >
              <Link
                to="/gift-guides"
                aria-current={navSection(location.pathname) === "guides" ? "page" : undefined}
                data-testid="nav-gift-guides-phone"
              >
                <Gift aria-hidden />
                {/* Its name is "Gift guides", which holds the visible word from 480 (WCAG 2.5.3, labelInName.test.tsx). */}
                {/* Audit 11-30 High #1: Spanish too ("Guías de regalos" / "Guías"); the name still holds the word shown. */}
                <span className="sr-only">{wordInLang("pub.giftGuides", "Gift guides")}</span>
                <span aria-hidden>{wordInLang("g.guidesShort", "Guides")}</span>
              </Link>
            </Button>
            {/* The divider between the public links and the auth actions, from sm up (on a phone the bar drops it and
                tightens the link padding). */}
            <span aria-hidden className="hidden sm:block w-px h-5 mx-1" style={{ background: "hsl(var(--olivewood) / 0.18)" }} />
            <span className="hidden lg:inline-flex" data-testid="nav-language-toggle">
              <Suspense fallback={null}>
                <LanguageToggle />
              </Suspense>
            </span>
            {/* Owner 11-22 (phone header): "When you tap join there is a toggle for log in so should we remove log in ...
                and change the name of the button. Since the button does both things ... You can leave it how it is on
                the desktop". Below md (the phone bar, where "Guides" stands in for "Holiday gift guides") there is no
                separate Log in: the one button reads "Join / Log in" and opens the sign-up screen, whose "Already have
                an account?" link is the Log in. From md up the bar keeps Log in and Join free. The room it frees stays
                as breathing room. Guard: src/test/phoneJoinOrLogIn1122.test.tsx. */}
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden md:inline-flex rounded-full px-3 btn-press transition-colors duration-200 hover:text-[hsl(var(--bark))]"
            >
              <Link
                to={loginUrlFor(guestBack)}
                onMouseEnter={() => prefetchRoute("/login")}
                onFocus={() => prefetchRoute("/login")}
              >
                {wordInLang("g.logIn", "Log in")}
              </Link>
            </Button>
            {/* Below 480: the same plain olive words as the Jobs page's own header (GuestAuthActions), not a second solid
                pill at the top of a page that has its own button (D-002). */}
            <Link
              to={joinTo}
              data-nav-join="text"
              className="min-[480px]:hidden inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-sm font-sans text-ds-15 min-[375px]:text-ds-16 font-semibold text-[hsl(var(--bark))] btn-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {wordInLang("g.joinOrLogIn", "Join / Log in")}
            </Link>
            {/* "Join free" — explicit light-cream text. The `default` variant
                nominally resolves text-primary-foreground → --parchment, but that
                two-hop token chain has repeatedly rendered dark-on-olive in the
                WebView. Pin the color locally — `!text-...` on the button itself
                plus a belt-and-braces inline style — so it can never lose the
                cascade, independent of variant token resolution. */}
            <Button
              asChild
              size="sm"
              className="max-[479px]:hidden rounded-full px-4 sm:px-5 btn-press !text-[hsl(var(--parchment))] [&_*]:!text-[hsl(var(--parchment))]"
              style={{ color: "hsl(var(--parchment))" }}
            >
              <Link
                to={joinTo}
                onMouseEnter={() => prefetchRoute("/signup")}
                onFocus={() => prefetchRoute("/signup")}
              >
                {/* One word set per width (display: none leaves the other out of the name): "Join / Log in" on a phone,
                    "Join free" from md up. */}
                <span className="md:hidden" data-nav-join="phone">{wordInLang("g.joinOrLogIn", "Join / Log in")}</span>
                <span className="hidden md:inline" data-nav-join="wide">{wordInLang("g.joinFree", "Join free")}</span>
              </Link>
            </Button>
          </div>
        )}
      </div>
    </nav>
  );
});
Navbar.displayName = "Navbar";

export default Navbar;
