import { Apple } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import HelprMark from "@/components/HelprMark";
import { useAuthReady } from "@/hooks/useAuthReady";
import { browseDestinationFor } from "@/lib/browseDestination";
import { prefetchRoutesWhenIdle } from "@/lib/routePrefetch";
import { APP_STORE_URL, APP_STORE_LISTING_LIVE } from "@/lib/appStore";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { optionalLazy } from "@/lib/optionalLazy";
import { hubLinkOver } from "@/lib/guideSeason.mjs";
import { useGuestSpanish } from "@/components/landing/useGuestSpanish";

// F260q (owner 11-11): the English / Español switch for signed-out visitors, in its own chunk so the landing's first
// paint carries none of the i18n modules (the footer is below the fold).
const LanguageToggle = optionalLazy(() => import("@/components/LanguageToggle").then((m) => ({ default: m.LanguageToggle })), "LanguageToggle");

// SHO-019: is Shops open to everyone? Its own chunk, asked only once the footer is near the screen (never first paint).
const FooterShopsCheck = optionalLazy(() => import("@/components/FooterShopsCheck"), "FooterShopsCheck");

// Inline Facebook glyph — lucide-react v1.x removed brand icons including
// `Facebook`. Inlining the standard "f" mark keeps the social link working
// without pinning lucide back to 0.x.
const Facebook = ({ className, fill }: { className?: string; fill?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill={fill ?? "currentColor"}
    stroke="currentColor"
    strokeWidth={ICON_STROKE_PX}
    aria-hidden="true"
  >
    <path d="M14 13.5h2.5l1-4H14V7c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" vectorEffect="non-scaling-stroke" />
  </svg>
);

// Inline Instagram glyph — lucide-react v1.x removed brand icons. Simple
// square-outline with the dot and lens; matches the visual weight of the
// Facebook "f" mark next to it.
const Instagram = ({ className }: { className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={ICON_STROKE_PX}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="3" y="3" width="18" height="18" rx="5" vectorEffect="non-scaling-stroke" />
    <circle cx="12" cy="12" r="4" vectorEffect="non-scaling-stroke" />
    <circle cx="17.5" cy="6.5" r="1" fill="currentColor" vectorEffect="non-scaling-stroke" />
  </svg>
);

// Moved to lib/appStore.ts when ForceUpdateGate needed the same URL: on that
// screen it is the ONLY way out of a blocked app, so the two copies must not
// be allowed to drift.
/**
 * Footer links (owner's UI audit 11-09, F006): 13px text with a 44px tall tap area. F006 gave the 44px to touch
 * screens only and L017 (landing audit 11-09) kept 24px for a mouse; F214 (whole-app audit 11-10) measured 24px rows
 * on a phone emulator with a fine pointer while /browse's shell showed 44px, so the 44px now holds on every pointer.
 */
// Design audit areas 11-18 #12: on a desktop with a mouse (lg, fine pointer) a link row is 32px with no added gap, so
// Explore's seven links stop standing ~420px tall (they were 44px rows plus an 8px gap). Touch keeps its 44px rows.
const FOOTER_LINK = "link-standard inline-flex items-center min-h-11 lg:[@media(pointer:fine)]:min-h-8";

/**
 * SEO-05 (audit 12-25): only the town pages linked to each other, so nobody found them. One page per town (each links to
 * every other service there and to the other towns), checked against townPages.mjs by servedPagesHaveWords1226.test.ts.
 */
const TOWN_LINKS = [
  ["/hire/handyman/lafayette", "footer.town1", "Handyman in Lafayette"],
  ["/hire/cleaning/new-iberia", "footer.town2", "Cleaning in New Iberia"],
  ["/hire/yard-work/baton-rouge", "footer.town3", "Yard work in Baton Rouge"],
  ["/hire/moving/abbeville", "footer.town4", "Moving help in Abbeville"],
  ["/hire/errands/delcambre", "footer.town5", "Errands in Delcambre"],
] as const;

const FACEBOOK_URL = "https://www.facebook.com/louisianahelpr";
// Live since 2026-10-20 (owner: "i created a instagram").
const INSTAGRAM_URL = "https://www.instagram.com/louisianahelpr/";

/**
 * Editorial footer — matches the landing hero's parchment surface, no
 * card panels, quiet Heritage Gold section labels. Store badges live
 * here (relocated from the nav) — Google Play shows a "Coming soon"
 * state until the Android app ships.
 */
/**
 * `landing` (owner-approved landing redesign, 2026-10-20): the footer's column
 * lines up with the landing's 72rem measure. Since design audit 11-17 #16 every
 * page's footer does, so the prop no longer changes anything; callers may still pass it.
 */
const Footer = (_props: { landing?: boolean } = {}) => {
  // The footer renders on public AND authed surfaces (App.tsx, PageHeader,
  // AuthShell, PublicLayout), so its "Jobs" link cannot be a constant.
  const { user } = useAuthReady();
  // F260q (owner 11-11, Spanish everything): the Spanish words when the visitor's language is Spanish (fetched only
  // then); otherwise the English written here, which enPublic.ts mirrors (publicPagesInSpanish.test.tsx).
  const es = useGuestSpanish();
  const w = (key: string, english: string) => es?.[key] ?? english;
  // FTUD-236: from Declutter, Fees opens on Declutter's own fees.
  const fromDeclutter = useLocation().pathname.startsWith("/declutter");

  /* WARM THE FOOTER'S OWN DESTINATIONS WHILE THE READER IS STILL READING.
     Legal and the Help Center are lazy chunks, and the footer used to be the
     only nav surface in the app that prefetched nothing — so Terms, Rules and
     Privacy were each fetched cold at the moment of the tap (owner,
     2026-09-11: "terms rules and privact take awhile to load in the footer").

     Idle-scheduled rather than hover-triggered, and that is the point: hover
     does not exist on a phone, which is this app's primary surface, so an
     onMouseEnter prefetch would have fixed the complaint only on desktop. By
     the time anyone has scrolled far enough to SEE the footer, the page they
     are on has long since settled, so the idle callback has had every chance
     to fire. `prefetchRoute`'s `warmed` set keeps this to one fetch per chunk
     for the session, and the returned canceller drops the pending callback if
     the footer unmounts first.

     One key covers /terms, /rules and /privacy: they resolve to the same
     module, so warming /legal leaves the other three free. */
  useEffect(() => prefetchRoutesWhenIdle(["/legal", "/help"]), []);

  // SHO-019: the tagline and Explore name Shops once it is open to everyone; until that is known they read as before.
  const footer = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [shopsOpen, setShopsOpen] = useState(false);
  const onShopsOpen = useCallback(() => setShopsOpen(true), []);
  useEffect(() => {
    const el = footer.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: "400px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [user]);

  // NO footer on any signed-in screen (owner, 2026-10-06, a footer under the
  // signed-in /payment-success page). Decided here, in the one component, so
  // every shell that mounts it (AuthShell, PublicLayout) follows; the hooks
  // above still run in the same order on every render.
  if (user) return null;

  return (
  <footer
    data-site-footer=""
    ref={footer}
    className="px-5 sm:px-8 lg:px-12 relative border-t border-[hsl(var(--olivewood))]/15"
    style={{
      backgroundColor: "rgba(255, 255, 255, 0.08)",
      backdropFilter: "blur(20px) saturate(170%)",
      WebkitBackdropFilter: "blur(20px) saturate(170%)",
      color: "hsl(var(--olivewood))",
    }}
  >
    {near && (
      <Suspense fallback={null}>
        <FooterShopsCheck onOpen={onShopsOpen} />
      </Suspense>
    )}
    {/* Design audit 11-17 #16: every public page's footer sits on the same 72rem column as its content (it was the
        landing's only, so at 1440 the footer started at 48 px and the page at 144 px). */}
    <div className="page-measure max-w-6xl pt-6 md:pt-8 pb-2">
      {/* Columns go side-by-side from sm (640px), not md (768px). At tablet
          widths the old md-only grid stacked brand + Company + Legal + Follow
          into ONE tall column, which made the footer dominate the page. From
          640px the brand takes the full row and the three link groups sit
          4/4/4 beside each other; md+ keeps the original 4/3/3/2 layout. */}
      {/* Base grid-cols-2 so the three link groups pair up below sm rather
          than stacking one-per-row. At ~400-640px that was four full-width
          blocks of vertical scroll for content that fits in two columns.
          The brand block spans both so its tagline keeps one measure. */}
      {/* Owner 2026-11-17: below 620px Explore takes the full row with its links in TWO columns (each link its 44px tap
          height, no extra gap), and Legal and Follow sit side by side under it. It was one long Explore column of
          ~52px rows beside Legal and Follow. Guard: src/test/footerExploreTwoColumns.test.ts. */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:gap-8 min-[620px]:grid-cols-12">
        {/* Brand — uses the shared HelprMark component so the mark
            here matches the top nav exactly (H emblem + non-italic
            "Helpr" + italic burnt-sienna "· LA" tail). */}
        <div className="col-span-2 min-[620px]:col-span-3 space-y-3">
          {/* The H logo, never the "Helpr" wordmark (owner, 2026-10-20 08:30Z). */}
          <HelprMark to="/" size="md" emblemOnly />
          {/* Break after the first sentence so the tagline wraps predictably
              into two short lines instead of one long one that pushes the
              link columns around. */}
          <p className="text-ds-13 text-[hsl(var(--olivewood))]/80 max-w-xs leading-relaxed">
            {/* L036 (landing audit 11-09): only the sections open today. SHO-019: Shops joins once it is open to everyone. */}
            {shopsOpen ? w("footer.taglineLeadShops", "Jobs, Declutter and Shops") : w("footer.taglineLead", "Jobs and Declutter")}
            <br />
            {w("footer.taglineTail", "for Louisiana.")}
          </p>
          {/* V-647 (audit 12-03): a newcomer doesn't know Declutter means buying and selling used things, or that a
              Helpr is someone you hire. One plain line says it. */}
          <p className="max-w-xs text-ds-13 leading-relaxed text-[hsl(var(--olivewood))]/80" data-footer-what-we-do="">
            {shopsOpen ? w("footer.whatWeDoShops", "Hire local help, find work, buy and sell used things, or shop local stores.") : w("footer.whatWeDo", "Hire local help, find work, or buy and sell used things.")}
          </p>
        </div>

        {/* Company */}
        {/* Full row below 620px, its links in two columns (owner 2026-11-17). From 620px it takes the brand's fourth
            column (brand 3 / Explore 4 / Legal 2 / Follow 3) so its two columns fit "Holiday Hub" on one line. */}
        <div className="col-span-2 min-[620px]:col-span-4">
          <h2
            className="text-ds-11 font-semibold mb-3 uppercase tracking-[0.18em]"
            style={{ color: "hsl(var(--muted-foreground))" }}
          >
            {w("footer.explore", "Explore")}
          </h2>
          {/* The footer is the site's full index, so it carries the top nav's
              destinations PLUS the secondary ones the nav has no room for.
              Without Jobs here, a visitor who scrolled past the nav had no path
              back to it, and the page lost an internal link to a key SEO
              destination.

              "How it works" is deliberately NOT here (owner, 2026-08-22). It
              was removed from the top nav earlier for the same reason: it is an
              anchor into the home page (/#how-it-works), not a destination of
              its own, so from any other page it reads as a link that throws you
              back to the marketing home.

              "Membership" is not here either (owner, 2026-08-22): plans are
              something you meet once you have an account — "they will see once
              they sign up" — so advertising the pricing page to a signed-out
              visitor sells an upgrade before they have the thing being
              upgraded. Membership lives inside the app at
              /profile?tab=subscription (the standalone /subscription route
              was removed in 49f4f2f30). */}
          {/* Two columns at every width (owner 2026-11-17 for phones; owner 11-21: "explore can be 2 rows so it doesn't
              make the end so long"), 4 + 4, so the footer is about half as tall on desktop. The rows keep Legal's
              rhythm: 8px between 44px rows with a fine pointer from 620px, none on touch, none at lg's 32px rows. */}
          <ul data-footer-explore="" className="grid grid-cols-2 gap-x-3 whitespace-nowrap min-[620px]:[@media(pointer:fine)]:gap-y-2 lg:[@media(pointer:fine)]:gap-y-0 text-ds-13 text-[hsl(var(--olivewood))]/85">
            <li>
              {/* Named, not bounced: a signed-in reader goes straight to the
                  authed feed and a visitor to the guest one. Same label either
                  way — one feature, one noun (see browseDestinationFor). */}
              <Link to={browseDestinationFor(user)} className={FOOTER_LINK}>
                {w("footer.jobs", "Jobs")}
              </Link>
            </li>
            <li>
              {/* Owner 11-04: Declutter's Browse, which guests and members both read. */}
              <Link to="/declutter" className={FOOTER_LINK}>
                Declutter
              </Link>
            </li>
            {shopsOpen && (
              <li>
                <Link to="/shops" className={FOOTER_LINK}>
                  {w("footer.shops", "Shops")}
                </Link>
              </li>
            )}
            <li>
              {/* L035 (landing audit 11-09): the Helpr directory (open to guests, F071) had no link from the landing or
                  the footer. */}
              <Link to="/helprs" className={FOOTER_LINK}>
                {/* V-647: "Find a Helpr" assumed the visitor knew what a Helpr is. */}
                {w("footer.hireLocal", "Hire local help")}
              </Link>
            </li>
            {!hubLinkOver() && <li>
              {/* Louisiana Holiday Hub (owner-approved 2026-11-20): lights, events and holiday help. Footer only, not the
                  phone top nav. PUB-11 (audit 12-27): gone after January 6, when the page only says goodbye. */}
              <Link to="/holidays" className={FOOTER_LINK}>
                {w("footer.holidays", "Holiday lights & events")}
              </Link>
            </li>}
            <li>
              <Link to="/help" className={FOOTER_LINK}>
                {w("footer.help", "Help center")}
              </Link>
            </li>
            {/* F255 (audit 11-10, owner 2026-11-11): what it costs and how members are kept safe. */}
            <li>
              <Link to={fromDeclutter ? "/fees?for=declutter" : "/fees"} className={FOOTER_LINK}>
                {w("footer.fees", "Fees")}
              </Link>
            </li>
            <li>
              <Link to="/safety" className={FOOTER_LINK}>
                {w("footer.safety", "Safety")}
              </Link>
            </li>
            <li>
              {/* /contact redirects here too (vercel.json); this is where a
                  person who wants to reach us lands. */}
              <Link to="/support" className={FOOTER_LINK}>
                {w("footer.contact", "Contact support")}
              </Link>
            </li>
          </ul>
        </div>

        {/* Legal — sm:col-span-2. Its three links (Terms / Rules / Privacy) are
            short enough to fit two columns, and giving the third back to Follow
            pulls that group left, off the far edge.

            500-619: the three LINK groups share one row (grid-cols-3, brand
            spanning all three). Below 500 it drops back to two, because the
            Follow column holds three 44px icons — a 152px floor that a third of
            a 375px row cannot hold, and forcing it there overflowed the page by
            31px. It used to be grid-cols-2, which handed Company
            and Legal half the row each for two and three short words — and
            pushed Follow onto a third row of its own for the sake of three
            icons. Three narrow columns beat two fat ones and a widow.

            The 4/3/2/3 split starts at 620px. It was `md` (768), then `sm`
            (640) — and 640 still missed a 631px window by nine pixels, which is
            exactly the kind of near-miss that makes a fix look like it never
            landed. 560 is where the narrowest column ("Privacy", ~86px) still
            fits, so it is the real floor rather than the next Tailwind step. It used to be 12/4/4/4 through that band, which handed the
            brand block a full row of its own and pushed the three link groups
            onto a second row — so a ~673px window (a docked browser pane) got a
            two-row footer even though all four columns fit side by side there.
            One split from 640px up, instead of a tier that only existed to
            wrap. */}
        <div className="min-[620px]:col-span-2">
          <h2
            className="text-ds-11 font-semibold mb-3 uppercase tracking-[0.18em]"
            style={{ color: "hsl(var(--muted-foreground))" }}
          >
            {w("footer.legal", "Legal")}
          </h2>
          <ul className="space-y-2 [@media(pointer:coarse)]:space-y-0 lg:[@media(pointer:fine)]:space-y-0 text-ds-13 text-[hsl(var(--olivewood))]/85">
            <li>
              <Link to="/terms" className={FOOTER_LINK}>
                {w("footer.terms", "Terms")}
              </Link>
            </li>
            <li>
              <Link to="/rules" className={FOOTER_LINK}>
                {w("footer.rules", "Rules")}
              </Link>
            </li>
            <li>
              <Link to="/privacy" className={FOOTER_LINK}>
                {w("footer.privacy", "Privacy")}
              </Link>
            </li>
          </ul>
        </div>

        {/* FTU-0045 (fix queue Q3-34): the App Store link has its own group, "Get the app", with words on it (an
            Apple glyph alone among the socials read as one more social icon). Follow keeps Facebook and Instagram. */}
        <div className="min-[620px]:col-span-3">
          {APP_STORE_LISTING_LIVE && (
            <>
              <h2
                className="text-ds-11 font-semibold mb-3 uppercase tracking-[0.18em]"
                style={{ color: "hsl(var(--muted-foreground))" }}
              >
                {w("footer.getApp", "Get the app")}
              </h2>
              <a
                href={APP_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-footer-app-store=""
                className="mb-5 inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-[hsl(var(--olivewood))] px-4 text-ds-13 font-semibold text-[hsl(var(--parchment))] shadow-sm transition-all duration-300 ease-out hover:brightness-110"
              >
                <Apple className="h-[18px] w-[18px] shrink-0" fill="currentColor" aria-hidden />
                {w("footer.appStoreTitle", "Download on the App Store")}
                <span className="sr-only">{w("footer.newTab", " (opens in a new tab)")}</span>
              </a>
            </>
          )}
          <h2
            className="text-ds-11 font-semibold mb-3 uppercase tracking-[0.18em]"
            style={{ color: "hsl(var(--muted-foreground))" }}
          >
            {w("footer.follow", "Follow")}
          </h2>
          {/* One olive monochrome chip for every network (owner's UI audit
              11-09, F005: Facebook blue and the Instagram gradient were off
              brand), the same chip the App Store link wears. */}
          {/* shrink-0 on each icon below. They are `inline-flex` children of this
              flex row, so they were flex-shrinking below their `w-11`: measured
              24px wide against 44px tall, i.e. rendering as ovals rather than
              the circles `rounded-full` implies. Height was never the problem —
              width was being taken away. */}
          <div className="flex items-center gap-2.5">
            {/* Facebook and Instagram are both real, clickable accounts. The App Store link (hidden while the listing
                404'd, Q1124; back since 1.0.4, Q1289) is the "Get the app" group above. */}
            <a
              href={FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--olivewood))] text-[hsl(var(--parchment))] shadow-sm transition-all duration-300 ease-out hover:brightness-110"
              aria-label={w("footer.facebook", "Follow us on Facebook (opens in a new tab)")}
              title={w("footer.facebookTitle", "Follow us on Facebook")}
            >
              <Facebook
                className="h-[18px] w-[18px] transition-transform duration-300 group-hover:scale-110"
                fill="currentColor"
              />
            </a>
            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--olivewood))] text-[hsl(var(--parchment))] shadow-sm transition-all duration-300 ease-out hover:brightness-110"
              aria-label={w("footer.instagram", "Follow us on Instagram (opens in a new tab)")}
              title={w("footer.instagramTitle", "Follow us on Instagram")}
            >
              <Instagram className="h-[18px] w-[18px] transition-transform duration-300 group-hover:scale-110" />
            </a>
          </div>
        </div>
      </div>

      <nav aria-label={w("footer.byTown", "Hire help by town")} data-footer-towns="" className="mt-5">
        <h2 className="text-ds-11 font-semibold uppercase tracking-[0.18em]" style={{ color: "hsl(var(--muted-foreground))" }}>
          {w("footer.byTown", "Hire help by town")}
        </h2>
        <ul className="flex flex-wrap gap-x-5 text-ds-13 text-[hsl(var(--olivewood))]/85">
          {TOWN_LINKS.map(([to, key, label]) => <li key={to}><Link to={to} className={FOOTER_LINK}>{w(key, label)}</Link></li>)}
        </ul>
      </nav>

      {/* Bottom row: copyright */}
      <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-2 pt-3 border-t border-[hsl(var(--olivewood))]/15">
        {/* "All rights reserved." dropped so this holds ONE line at 375px —
            it wrapped to a stranded "USA" on phones. The phrase is vestigial:
            under the Berne Convention copyright subsists without any notice
            at all, so it carries no legal weight and costs a whole line on
            the narrowest screens. `whitespace-nowrap` keeps it honest if the
            year or wording ever grows. */}
        <p className="text-ds-11 text-[hsl(var(--olivewood))]/80 whitespace-nowrap">
          © {new Date().getFullYear()} Louisiana Helpr · Helpr LLC
        </p>
        {/* F260q (owner 11-11): signed-out visitors pick English or Español here (Log in and Sign up carry it too). */}
        <Suspense fallback={null}>
          <LanguageToggle />
        </Suspense>
        {/* Owner 2026-11-17: the plain place name, not "Made with ♥ for Louisiana communities". */}
        <p className="text-ds-11 text-[hsl(var(--olivewood))]/80">{w("footer.place", "Delcambre, Louisiana")}</p>
      </div>
    </div>
  </footer>
  );
};

export default Footer;
