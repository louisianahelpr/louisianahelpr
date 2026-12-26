import type { ReactNode } from "react";
import { usePageTitle } from "@/hooks/usePageTitle";
import AppShell from "@/components/AppShell";
import ProfileTabHeader from "@/components/profile/ProfileTabHeader";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { GuestPublicFrame } from "@/components/marketing/GuestPublicFrame";
import { useGuestPublicFrame } from "@/hooks/useGuestPublicFrame";

/**
 * AppPage — the shell every signed-in sub-screen wears.
 *
 * The point of this file is that Host Automation and Gift Card render through
 * the SAME component as Schedule, Availability, Saved Helprs and Licensed &
 * Insured (owner, 2026-08-30: "all of them should be the same though ... what
 * does schedule availability saved helpr license and insured use? that's what
 * host gift and benefits needs to use"). Benefits & Perks was the third page
 * in that quote; it was deleted on 2026-08-31 (no partner agreements behind
 * it), which changes nothing about why the shell is shared.
 *
 * Those four are Profile TABS: they render inside Profile.tsx's AppShell, in a
 * `container` → `page-measure` scroll column, with `ProfileTabHeader` as their
 * title. The standalone ROUTES had each hand-assembled a near-copy of that
 * arrangement — which is how they drifted (different paddings, one missing
 * `topInsetHandled`, all of them on a `min-h-screen` document-scroll wrapper
 * the tabs never had).
 *
 * So this replicates the tab shell verbatim rather than inventing a third
 * layout. Every class string below is copied from Profile.tsx; if that shell
 * changes, this changes with it.
 *
 * What it owns, and what a page must therefore NOT re-implement:
 *
 *  1. THE VIEWPORT. {@link AppShell} is the single fixed-viewport primitive
 *     (CLAUDE.md) — the 100dvh lock, the internal scroll container, the bottom
 *     nav clearance. `scrollable={false}` + `contentClassName="overflow-hidden"`
 *     because the scrolling happens in the inner column below, exactly as on
 *     the Profile tabs. A page using AppPage must NOT also be listed in
 *     `DOCUMENT_SCROLL_ROUTES`: that stacks `html { overflow: hidden }` on top
 *     of this scroller, the iOS double-rubber-band that list warns about.
 *
 *  2. THE SAFE-AREA INSET, applied in exactly ONE layer — `pt-safe-top` on the
 *     AppShell, which is where PageScaffold puts it too. The container below
 *     deliberately carries no top padding of its own: doing that is what put
 *     36px above a Profile tab title against 16px below it.
 *
 *  3. THE TITLE, via ProfileTabHeader → PageHeader, so the 24px of air above
 *     and below it is the app-wide value and moves in one place.
 */
interface AppPageProps {
  /** Page title — the one `h1`. */
  title: string;
  /**
   * Where the back chevron goes when there is no in-app history (a deep link
   * or a cold open). Most sub-screens are reached from the Profile landing.
   */
  backTo?: string;
  /**
   * Custom back handler, for a page whose "back" is not a route change.
   * PostJob uses it: its back steps the multi-step form backwards and only
   * leaves the route from the first step. Prefer `backTo` on a plain route —
   * see the note on ProfileTabHeader about an onClick short-circuiting
   * BackButton's history pop.
   */
  onBack?: () => void;
  /** Trailing actions on the title row (icon buttons, overflow menus). */
  titleActions?: ReactNode;
  /** Phone: keep the h1 for screen readers but paint only back + titleActions (PageHeader's `phoneHidesTitle`). */
  phoneHidesTitle?: boolean;
  /** Every width: keep the h1 for screen readers but do not paint it (PageHeader's `hidesTitle`). */
  hidesTitle?: boolean;
  /**
   * Phone: the title row (back + titleActions) stays pinned at the top while the page scrolls, with the title
   * shown in it once scrolled, instead of scrolling away under the title-only compact bar (DA-9, Declutter audit
   * 2026-10-30: the item page lost its back and heart buttons on scroll).
   */
  stickyHeader?: boolean;
  /** Phone: a long title wraps onto a second line instead of ending in "..." (PageHeader's `wrapTitle`). */
  wrapTitle?: boolean;
  /**
   * Phone (under 640px): the scroll area reaches the screen's edges (same 20px gutter, now its own padding), so a
   * child wearing `max-sm:-mx-5` (ITEM_PHOTO_BLEED) runs edge to edge (owner 11-14: the Declutter item photo, as on Depop). The rule
   * is `[data-phone-bleed]` in src/index.css, so the shared wrapper's class string stays Profile's (profileTabScroll).
   */
  phoneBleed?: boolean;
  /**
   * From lg the header row (back + title) is not drawn at all (owner 11-20, Declutter item page polish #1: the back
   * arrow sat alone on its own row above a big empty gap). The page then draws its own way back (the item page's
   * breadcrumb) and its own h1 for that width; a phone keeps the row and its back arrow.
   */
  desktopHidesHeader?: boolean;
  /** A step-by-step flow (Post a job): a guest's public frame keeps its header and drops the site footer (P26). */
  focusedFlow?: boolean;
  /**
   * A one-column form (Declutter's Sell screens): the title row and the content are one centered reading column
   * (max-w-xl, 576px), never a narrow column hugging the left with an empty band beside it (deep audit 11-22 #47:
   * 568px of blank space at 1440). Guard: src/test/appPageNarrowColumn.test.tsx.
   */
  narrow?: boolean;
  /**
   * D-002 (design audit 12-21): a guest reaches this page straight from the public header or a card, so in the public
   * frame its title stands alone, with no back arrow under the logo. Members keep the arrow.
   */
  topLevelForGuests?: boolean;
  /** What the browser tab says, when it says more than the heading (an item's town, as api/share.ts serves it). */
  tabTitle?: string;
  /** Page content. */
  children: ReactNode;
}

function AppPage({ title, tabTitle, backTo, onBack, titleActions, phoneHidesTitle, hidesTitle, stickyHeader: stickyAsked, wrapTitle, phoneBleed, desktopHidesHeader, focusedFlow, narrow, topLevelForGuests, children }: AppPageProps) {
  // D12 (Cowork audit 2026-10-20): the browser tab names the page (an item, Sell an
  // item, ...), not the landing page. A page's own usePageTitle / usePageMeta wins.
  usePageTitle(`${tabTitle ?? title} — Helpr`);
  // Q2784 + Q2785: a guest on the web (the item page, /helprs, /search) gets the public header and footer and scrolls
  // the document (useGuestPublicFrame); the title row is not pinned there (the fixed public header owns the top of the
  // window).
  const guestFrame = useGuestPublicFrame();
  const stickyHeader = stickyAsked && !guestFrame;
  const tabBody = (
            <ProfileTabBody>
              <ProfileTabHeader title={title} backTo={backTo} onBack={onBack} rightSlot={titleActions} phoneHidesTitle={phoneHidesTitle} hidesTitle={hidesTitle} sticky={stickyHeader} wrapTitle={wrapTitle} desktopHidden={desktopHidesHeader} hideBack={guestFrame && topLevelForGuests} />
              {children}
            </ProfileTabBody>
  );
  const body = narrow ? <div className="mx-auto w-full max-w-xl" data-app-page-narrow="">{tabBody}</div> : tabBody;
  if (guestFrame) return <GuestPublicFrame focused={focusedFlow}>{body}</GuestPublicFrame>;
  return (
    <AppShell
      scrollable={false}
      contentClassName="overflow-hidden"
      className="bg-premium-page pt-safe-top"
    >
      <div className="container mx-auto px-5 lg:px-6 xl:px-6 pb-0 flex-1 min-h-0 flex flex-col overflow-hidden" data-phone-bleed={phoneBleed ? "" : undefined}>
        {/* NO `mx-auto` here, and that is the whole point of this line.
            `.page-measure` already centres itself (`margin-inline: auto`, one
            definition in index.css), so the utility was redundant — and it was
            not harmless: `mx-auto` and `-mx-3` both set margin-inline, and the
            utility layer resolved in `mx-auto`'s favour, so the negative
            margin that was supposed to CANCEL `px-3` never applied. The pair
            reads as a no-op bleed (pad 12, pull 12 back) and shipped as a
            naked +12px inset per side on every AppPage screen and every
            Profile tab.

            Measured at 375 (dev server, Chromium), first content card:
              Dashboard (PageScaffold) ... 335px wide at x=20
              Availability (AppPage) ..... 311px wide at x=32   ← 12px in
            and at 1440: 1096 @ x=48 vs 1072 @ x=60, the same 12px.
            The whole family of fixed-shell pages was inset one step further
            than its PageScaffold siblings, which is the "gap on the left and
            right / small shadow" the owner reported.

            `px-3` stays and is now genuinely cancelled: the padding is what
            keeps a card's focus ring and shadow off this scroll container's
            `overflow` clip. */}
        <div data-app-page-scroll="" className="page-measure w-[calc(100%+1.5rem)] h-full overflow-y-auto px-3 -mx-3 pb-safe-nav" data-own-title-row={stickyHeader ? "" : undefined}>
          <div>
            {/* The shared tab shell — literally the same component every
                Profile tab renders through, not a copy of its class string.
                This used to be a hand-typed `space-y-4` div "asserted
                byte-for-byte"; byte-for-byte is what `space-y-4 px-3` passed
                on 2026-09-19. ProfileTabHeader's `-mb-4` is keyed to
                PROFILE_TAB_BODY_CLASS's 16px. */}
            {body}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default AppPage;
