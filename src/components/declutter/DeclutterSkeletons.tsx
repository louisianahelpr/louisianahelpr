/**
 * What each Declutter screen looks like while the hidden 'declutter' switch
 * (and then the screen's own data) loads.
 *
 * DeclutterGate used to render NOTHING while the switch loaded, so the first
 * frame was a blank page and the whole screen arrived at once: measured
 * 2026-10-15 06:27Z on prod (scripts/audit/measure-loading-states.mjs), a
 * +754px jump on /declutter and /declutter/item/:id for both test accounts,
 * and 10 check-loading-state-shape problems.
 *
 * Each skeleton wears the screen's real shell, AppPage, with the screen's
 * real title (the ProfileTabFallback rule: the header is real, so nothing
 * moves when the page replaces it), and shared <Skeleton> bones only where
 * the page's data will land. The 404 for a member without the switch still
 * comes after the switch's answer, never a flash of it for a tester.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { usePageTitle } from "@/hooks/usePageTitle";
import { safeStorage } from "@/lib/safeStorage";
import { hasPersistedAuthToken } from "@/lib/persistedAuthToken";
import { DeclutterNotice } from "./declutterUi";
import { ITEM_PHOTO_ASPECT, ITEM_PHOTO_BLEED, ITEM_PHOTO_FRAME_BASE } from "./itemPhotoFrame";
import { useScreenfulBelow } from "@/hooks/useScreenfulBelow";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * /declutter: the section shell (top bar), the tab row and the first cards.
 *
 * Q1695 (loading-states refresh 2026-11-03 19:40Z, bot PR #3963, 375, customer and anon): the phone's search and
 * filters END the tabs row (DeclutterBrowseView's phone header, owner 10-30), so there is no search row under the
 * tabs any more. The bone for one stayed: the body started 43px lower than the page that replaced it
 * ("row 672px -> 715px", the header region 140px -> 97px).
 */
export function DeclutterHomeSkeleton({ guestJoin, tab = "browse" }: { guestJoin?: ReactNode; tab?: string } = {}) {
  const desktop = useIsWebDesktop();
  // A signed-out visitor (index.html's copy is drawn for members and guests at once: guestJoin).
  const guest = !guestJoin && !hasPersistedAuthToken();
  const map = desktop && safeStorage.getItem("helpr.declutterMapVisible") !== "0";
  return (
    // The Browse silhouette, so no "Search all sections" field: Browse draws its own search at the end of the tabs
    // row, on a phone and on desktop alike.
    <SectionScreen
      section="declutter"
      title={wordInLang("nav.declutter", "Declutter")}
      globalSearch={false}
      // Phone (owner 11-08, the Vinted header; just the icon, owner 11-21): the bar shows the real "Declutter" title, then
      // SectionSearchBar's closed row as bones (the magnifier and Filters, 44px each, gap-1). No chips' bones: owner
      // 11-25 moved the category chips into Filters.
      homeBack={guest}
      search={desktop || guest ? undefined : (
        <div className="flex shrink-0 items-center justify-end gap-1" aria-hidden data-skeleton-part="search-icons">
          <span className="h-11 w-11 shrink-0 flex items-center justify-center"><Skeleton className="h-5 w-5 rounded-full" /></span>
          <span className="h-11 w-11 shrink-0 flex items-center justify-center"><Skeleton className="h-5 w-5 rounded-full" /></span>
        </div>
      )}
      tabs={desktop ? (
        <Skeleton className="h-11 w-full rounded-ds-md" aria-hidden />
      ) : (
        <>
          {/* F153: a member's phone has the section tabs under the search; a guest's has none. index.html's copy
              (guestJoin) always draws the row, and its guest rule hides it (index.css, data-lh-declutter-guest). */}
          {(guestJoin || hasPersistedAuthToken()) && <DeclutterPhoneTabBones />}
          {/* A guest's phone has the "Jobs | Declutter" row there instead, with search and Filters at its end
              (DeclutterGuestHome). index.html's copy draws it hidden, with the logo bar a guest has above it: its guest
              rule shows both and hides the member's bar (DECLUTTER_GUEST_FRAME_RULE). */}
          {guestJoin ? <div data-lh-guest-join="" style={{ display: "none" }}><DeclutterGuestTopBones /><DeclutterGuestSwitchBones /></div> : guest && <DeclutterGuestSwitchBones />}
        </>
      )}
    >
      {/* Q2705 (11-09) drew a guest's sign-up line here in index.html's copy, above the cards. Owner 2026-11-27: a plain
          guest visit has no sign-up line any more (the top bar's "Join / Log in" is the one way in), so the copy draws
          none either and a guest's photos still sit where Browse's land. */}
      {/* Desktop guest: Browse's zero-height results anchor (data-browse-results-top) sits in this gap-4 column before the
          photos, and with the intro gone from Browse's top slot nothing above it takes that gap back, so the bones keep
          the same 16px under it (no jump when Browse arrives). */}
      {/* Loading-states run 52855920559 (2026-12-30): the same anchor is on a phone and for a member too, and a new
          member's one line stands above it, so the first photos land where Browse puts them. */}
      {tab === "browse" && !guest && !guestJoin && memberIntroPending() && <DeclutterIntroBones />}
      {tab === "browse" && <div aria-hidden data-skeleton-part="results-top" />}
      {/* DEC-039: a link to ?tab=selling or ?tab=buying never paints Browse's photo grid first. */}
      {tab === "selling" ? <ListingsSkeleton /> : tab === "buying" ? <DeclutterTabBones /> : tab === "browse" ? <DeclutterBrowseBones map={map} full={desktop && !map} /> : <TabSkeleton />}
    </SectionScreen>
  );
}

/**
 * F153 (owner UI audit 11-09): a member's phone tab row (Browse Buying Selling Deliver Wanted Free) while Declutter
 * loads, in SectionTabs' own box: a 44px row of tabs over its 1px rule, so the chips and cards start where the page
 * puts them and nothing moves when the real row arrives.
 */
function DeclutterPhoneTabBones() {
  return (
    <div className="flex items-end gap-1 border-b border-border/60" aria-hidden data-lh-member-tabs="">
      <div className="flex h-11 items-center gap-3">
        <Skeleton className="h-4 w-14" />
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-14" />
      </div>
    </div>
  );
}

/**
 * Will Browse open with a new member's one line (DeclutterMemberIntro)? A synchronous read of that component's own two
 * marks, for the loading frame, which must hold the line's room: without it the first photos sat 72px high and dropped
 * when the line came (loading-states run 52855920559, 2026-12-30). It lives here, not in src/lib/declutter: that
 * folder is the item page's chunk, which Browse must never run (src/test/coldPagesStayLight.test.ts). A read only; DeclutterMemberIntro does the counting.
 * The keys are held equal to its own by src/test/declutterSkeletonHoldsTopRows.test.tsx.
 */
export function memberIntroPending(): boolean {
  try {
    if (sessionStorage.getItem("lh.declutter.memberIntroCounted") === "1") return true;
  } catch {
    // No sessionStorage: only the lasting mark below says.
  }
  const seen = Number.parseInt(safeStorage.getItem("lh.declutter.memberIntroSeen") ?? "0", 10);
  return !(Number.isFinite(seen) && seen >= 1);
}

/**
 * A new member's one line (DeclutterMemberIntro) while Browse loads: the same words, painted as bones, beside the close
 * button's box, so it takes the real line's height at every width.
 */
function DeclutterIntroBones() {
  return (
    <div className="flex items-start gap-1" aria-hidden data-skeleton-part="member-intro">
      <Skeleton className="min-w-0 flex-1 bg-transparent text-ds-13 [text-wrap:pretty]">
        <span className="select-none rounded bg-[hsl(var(--olivewood)/0.10)] text-transparent [box-decoration-break:clone] [-webkit-box-decoration-break:clone]">
          {wordInLang("decl.memberIntro", "Used things for sale from people near you in Louisiana. Pick it up, meet up, or get it delivered. You pay in the app.")}{" "}
          {wordInLang("decl.memberIntroHow", "How it works")}
        </span>
      </Skeleton>
      <span className="-mr-2 -mt-3 h-14 w-14 shrink-0" />
    </div>
  );
}

/**
 * The line above the first photos: a guest's "Add your ZIP to see what's close" (DeclutterAddZip), a member's "Miles from
 * 70501 · Change" (DeclutterMilesOrigin). Every visitor gets one of them, 44px tall, with those lines' own margins.
 */
function DeclutterPlaceBones() {
  const guest = !hasPersistedAuthToken();
  return (
    <div className={`${guest ? "-mb-2" : "-mb-4"} flex min-h-11 items-center gap-1.5`} aria-hidden data-skeleton-part="place">
      <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
      <div className={`flex h-11 items-center ${guest ? "w-56" : "w-32"}`}><Skeleton className="h-4 w-full" /></div>
      {!guest && <Skeleton className="h-4 w-14 shrink-0" />}
    </div>
  );
}

/** A guest's phone bar (AppTopBar's signed-out row, 56px): the logo with its name, and "Join / Log in". */
function DeclutterGuestTopBones() {
  return (
    <div className="mb-1 flex h-14 items-center gap-2" aria-hidden data-declutter-guest-top-bones="">
      <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
      <Skeleton className="h-4 w-28 shrink-0 rounded-ds-md" />
      <Skeleton className="ml-auto h-4 w-20 shrink-0 rounded-ds-md" />
    </div>
  );
}

/**
 * A guest's phone row while Browse loads (GuestSectionSwitch): the two tabs over a hairline, then search and Filters, 44px
 * each, at the right end, so the first photos start where Browse puts them. index.html draws this frame with the first
 * photos in it, and they must not jump either.
 */
function DeclutterGuestSwitchBones() {
  return (
    <div className="flex min-h-11 items-center justify-between border-b border-border/60" aria-hidden data-declutter-switch-bones="">
      <div className="flex h-11 items-center gap-7 [.senior-mode_&]:h-12">
        <Skeleton className="h-4 w-10 shrink-0 rounded-ds-md" />
        <Skeleton className="h-4 w-20 shrink-0 rounded-ds-md" />
      </div>
      <div className="flex shrink-0">
        <span className="flex h-11 w-11 items-center justify-end"><Skeleton className="h-5 w-5 rounded-full" /></span>
        <span className="flex h-11 w-11 items-center justify-end"><Skeleton className="h-5 w-5 rounded-full" /></span>
      </div>
    </div>
  );
}

/**
 * The Buying or Selling body while its code loads (DeclutterHomeView loads both on demand, lead 11-01): the filter
 * chips row and two order-card bones, where the tab's own chips and first cards land. Normally never seen: the chunk
 * starts loading once the page settles, before the member taps either tab.
 */
export function DeclutterTabBones() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" data-declutter-tab-bones="">
      <span className="sr-only">{wordInLang("home.loading", "Loading…")}</span>
      <div className="flex gap-2" aria-hidden>
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-20 rounded-full" />
        <Skeleton className="h-9 w-24 rounded-full" />
      </div>
      <Skeleton className="h-28 w-full rounded-[20px]" aria-hidden />
      <Skeleton className="h-28 w-full rounded-[20px]" aria-hidden />
    </div>
  );
}

/** The Browse grid: 2 across on a phone, 3 on a small tablet, 4 on very wide screens (owner, 2026-10-19 14:55Z).
 * Owner 11-14 (Depop/Vinted audit item 8): 8px between the two phone columns (16px between rows, under the text). */
export const DECLUTTER_GRID = "grid grid-cols-2 gap-x-2 gap-y-4 sm:grid-cols-3 sm:gap-x-3 sm:gap-y-5 2xl:grid-cols-4";
/** The same grid beside the map (desktop). UI-10 (audit 12-25): beside the map (from lg, 900px) three cards were 89 to 137px wide until about 1300px, too narrow
 *  to read a condition ("Li...", "For p..."). Two across there, three from 1300px. */
export const DECLUTTER_GRID_MAP = `${DECLUTTER_GRID} lg:grid-cols-2 min-[1300px]:grid-cols-3`;
/** The same grid across the whole panel (desktop, map hidden): 4 across, 5 on wide screens, so a card stays card-sized. */
export const DECLUTTER_GRID_FULL = `${DECLUTTER_GRID} lg:grid-cols-4 xl:grid-cols-5`;
/**
 * Owner 11-21 ("its listed twice": the row's card was smaller than the grid's): Browse's "New this week" row, a sideways
 * row whose cards are exactly the grid's column width at every width (columns and gaps as DECLUTTER_GRID[_FULL|_MAP]).
 */
const ROW_BASE = "grid grid-flow-col snap-x overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden gap-x-2 sm:gap-x-3";
export const DECLUTTER_ROW = `${ROW_BASE} auto-cols-[calc((100%_-_0.5rem)/2)] sm:auto-cols-[calc((100%_-_1.5rem)/3)] 2xl:auto-cols-[calc((100%_-_2.25rem)/4)]`;
export const DECLUTTER_ROW_MAP = `${DECLUTTER_ROW} lg:auto-cols-[calc((100%_-_0.75rem)/2)] min-[1300px]:auto-cols-[calc((100%_-_1.5rem)/3)]`;
export const DECLUTTER_ROW_FULL = `${DECLUTTER_ROW} lg:auto-cols-[calc((100%_-_2.25rem)/4)] xl:auto-cols-[calc((100%_-_3rem)/5)]`;
/**
 * How many cards Browse's grids above put in their first row at this width (sm 640, lg 900, xl 1280, 2xl 1536): FULL, or MAP,
 * or the plain grid when `besideMap` is false (the app on a tablet, where the list never sits beside the map).
 */
export function declutterFirstRowCount(full: boolean, width: number, besideMap = true): number {
  if (width < 640) return 2;
  if (!full) return besideMap && width >= 900 && width < 1300 ? 2 : width < 1536 ? 3 : 4;
  if (width < 900) return 3;
  if (width < 1280) return 4;
  return width < 1536 ? 5 : 4;
}

/**
 * Where the grids above put their first photo row on a phone, and the card's text and row gap under each photo
 * (measured 11-07, guest Browse at 375x812, live: photo rows at 338 and 599 px, 162 px photos). From sm up a card's photo
 * is about 250 px (CARD_PHOTO_SIZES).
 */
const GRID_TOP_PX = 338;
/** Owner 11-14 (Depop/Vinted audit item 8): a phone card's two text lines (52px) and the 16px row gap, measured at 390x844
 * on the dev server (photo 175x233, text 52, next row 16px below). */
const CARD_BELOW_PHOTO_PX = 68;
/** At most this many rows count as above the fold, so a very tall window never starts a screenful of photos at once. */
const MAX_FOLD_ROWS = 4;

/**
 * How many cards the grid draws above the fold at this window size (Q2705, 11-07): every row whose photo is at least
 * half on screen. Their photos load at once and the entry preloads them (src/boot/declutterPrefetch.ts holds a copy,
 * bootAboveFoldCount); only the first row's also ask for high priority. 375x812: 4 (live, the 3rd card on the second
 * row was the largest paint, at 10.9 s on Slow 4G); 375x667: 2.
 */
export function declutterAboveFoldCount(full: boolean, width: number, height: number, besideMap = true): number {
  // A phone card's photo: half the width less the 16px gutters and the 8px gap, 3:4 (owner 11-14).
  const photo = width < 640 ? ((width - 40) / 2) * (4 / 3) : width >= 1024 ? 250 * (5 / 4) : 250; // DEC-024: 4:5 from lg
  let rows = 1;
  while (rows < MAX_FOLD_ROWS && GRID_TOP_PX + rows * (photo + CARD_BELOW_PHOTO_PX) + photo / 2 < height) rows++;
  return declutterFirstRowCount(full, width, besideMap) * rows;
}

/**
 * The Browse view's body while it loads: the first cards, and on desktop with the map shown the map column beside
 * them (Browse's list | map). Shared by the page skeleton above and Browse itself, which shows it until where you
 * are AND the items are both in, then paints everything at once (Q?declutter-settle: the distance row used to land
 * above an already painted "Loading items..." line and push it 238px down at 375).
 */
export function DeclutterBrowseBones({ map = false, full = false }: { map?: boolean; full?: boolean }) {
  const cards = (
    <ul className={full ? DECLUTTER_GRID_FULL : map ? DECLUTTER_GRID_MAP : DECLUTTER_GRID} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="min-w-0">
          <Skeleton className="aspect-[3/4] w-full rounded-2xl bg-photo-empty lg:aspect-[4/5]" />
          {/* The card's text block: two lines below lg (52px measured at 390, owner 11-14: title, price), 110px wider, so
              the second row lands where Browse's does (Q2705, 11-09). */}
          <div className="h-[52px] space-y-1.5 px-0.5 pt-2 lg:h-[110px]">
            <Skeleton className="h-4 w-14" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </li>
      ))}
    </ul>
  );
  return (
    <div className={map ? "grid grid-cols-[minmax(0,1fr)_48%] gap-6" : undefined} role="status" aria-label={wordInLang("dck.sk.loadingItems", "Loading items")}>
      <div className="min-w-0 space-y-4"><DeclutterPlaceBones />{cards}</div>
      {map && <Skeleton className="h-[480px] rounded-2xl" />}
    </div>
  );
}

/**
 * /declutter/item/:id: the photo and the price-and-pickup card. Also the item's own loading state.
 * Q1837 (loading-states run 41949893912, helper, its own draft item): the frame is the real page's. Same header
 * (back + help, title only for screen readers, pinned: DeclutterItemView's AppPage props), the same grid, and ONE
 * photo bone in the gallery's own frame (a strip of two 80% bones stood in for one full-width square).
 */
export function DeclutterItemSkeleton() {
  // The details card reserves the rest of the screen (owner ruling 2026-09-19: "SKELETON FILLS THE SCREEN, GROWS
  // BELOW"); the real column is taller and grows below the fold.
  const { ref: columnRef, reserve } = useScreenfulBelow();
  return (
    <AppPage title={wordInLang("dck.sk.item", "Item")} backTo="/declutter" desktopHidesHeader phoneHidesTitle hidesTitle stickyHeader phoneBleed>
      <div className="lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-8" role="status" aria-label={wordInLang("dck.sk.loadingItem", "Loading the item")}>
        <div className={ITEM_PHOTO_BLEED}>
          <Skeleton className={`${ITEM_PHOTO_FRAME_BASE} ${ITEM_PHOTO_ASPECT.item}`} />
        </div>
        <div ref={columnRef} className="mt-4 lg:mt-0 min-w-0 space-y-5">
          <Skeleton className="h-52 w-full rounded-2xl" style={{ minHeight: reserve }} aria-hidden />
        </div>
      </div>
    </AppPage>
  );
}

/**
 * /declutter/sell: the real header, and NO bones. The form below it is static
 * (nothing to wait for on a new listing) except its first row, the "Set up
 * payouts" note, which only some members get. Bones for the form were
 * measured 2026-10-15 (measure-loading-states, local build, prod backend):
 * -652px and 2 -> 3 rows for the poster test account, -582px and 2 -> 4 rows
 * for the Helpr one, because the note's row comes and goes with the member.
 * A placeholder that cannot know its first row would lie about the shape, so
 * the frame holds the title in its final place and says it is loading.
 */
export function DeclutterSellSkeleton() {
  return (
    <AppPage title={wordInLang("decl.sellSomething", "Sell an item")} backTo="/declutter?view=selling">
      <p role="status" className="sr-only">{wordInLang("dck.sk.loadingForm", "Loading the form")}</p>
    </AppPage>
  );
}

const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a /declutter/item/:id link can name an item at all (item ids are uuids). */
export function isItemId(id: string | undefined): id is string {
  return !!id && ITEM_ID.test(id);
}

/**
 * The item page for an item that is not there: sold, taken down, or a link
 * that never named one. Also the gate's frame for a malformed link, where we
 * know before loading anything that no item will arrive, so a skeleton of
 * photos would be a promise the page then breaks.
 */
/**
 * `onRetry` (deep audit 11-22 #19): the item did not load (a server hiccup, no signal), which is not the same as gone.
 * A buyer from a Facebook link was told "No longer available" during a short outage. A failed load says "We couldn't
 * load this item." with Try again (the shared ErrorState); "No longer available" is kept for an item really gone.
 */
/**
 * FTUD-139: `title` says what happened when the page knows ("This sold."); `onward` replaces the "See more on
 * Declutter" button (a sold item's "See more <category>").
 */
export function DeclutterItemUnavailable({ detail, more, top, notFound, onRetry, title, onward }: { detail?: string; more?: ReactNode; top?: ReactNode; notFound?: boolean; onRetry?: () => void; title?: string; onward?: { to: string; label: string } }) {
  // Q2565 (Auditor 1, audit 1102a): a sold or taken-down item opened from a share, a notice or a saved link was a
  // dead end (a notice and an empty screen). It now offers the way on, and the page is titled for where it is.
  // Audit 11-10 F316: a link whose id is not an item id at all (/declutter/item/abc) is a broken link, not a sale:
  // "We couldn't find that item." and a tab titled for it, never "It sold". This effect runs after AppPage's own
  // usePageTitle (a child's effect runs first), so its title wins.
  usePageTitle(notFound ? wordInLang("dck.sk.notFoundTitle", "Not found — Helpr") : wordInLang("dck.sk.declutterTitle", "Declutter — Helpr"));
  return (
    <AppPage title={wordInLang("nav.declutter", "Declutter")} backTo="/declutter">
      {/* F061 (lead rule 11-09): a sold item's greyed card (the item page passes SoldItemCard); nothing else of a
          listing that was pulled or removed. */}
      {top}
      {onRetry ? (
        <ErrorState variant="inline" title={wordInLang("ip.gone.loadFailed", "We couldn't load this item.")} body={typeof navigator !== "undefined" && navigator.onLine === false ? wordInLang("ip.gone.offline", "You're offline. Check your connection, then try again.") : detail ?? wordInLang("ip.gone.loadFailedBody", "Something went wrong on our end. It may still be for sale, so try again in a moment.")} onRetry={onRetry} />
      ) : (
        <DeclutterNotice tone="warn" title={notFound ? wordInLang("ip.gone.notFound", "We couldn't find that item.") : title ?? wordInLang("ip.gone.title", "No longer available.")}>
          {notFound ? wordInLang("ip.gone.notFoundBody", "The link may be broken.") : detail ?? wordInLang("ip.gone.body", "It's not for sale right now. The seller may have sold it or taken it down.")}
        </DeclutterNotice>
      )}
      <Button asChild variant={onRetry ? "outline" : "primary"} className="mt-4 w-full sm:w-auto" data-item-unavailable-onward="">
        <Link to={onward?.to ?? "/declutter"}>{onward?.label ?? wordInLang("ip.gone.seeMore", "See more on Declutter")}</Link>
      </Button>
      {/* F061 (UI audit 11-09): something to look at instead of a blank page (the item page passes the newest row). */}
      {more}
    </AppPage>
  );
}

/** /declutter/settings while the 'declutter' switch is read. */
export function DeclutterSettingsSkeleton() {
  return (
    <AppPage title={wordInLang("decl.hv.settings", "Declutter settings")} backTo="/declutter?tab=selling">
      <p role="status" className="sr-only">{wordInLang("dck.sk.loadingSettings", "Loading your settings")}</p>
    </AppPage>
  );
}

/** While a tab's own code arrives (B77): the listing rows' shimmer, under the tabs row that is already drawn. */
export function TabSkeleton() {
  return <div className="space-y-6"><Skeleton className="h-24 w-full rounded-[20px]" /><ListingsSkeleton /></div>;
}

/** Grey shimmer rows shaped like the listing cards (owner 2026-10-18, tweak 5). */
export function ListingsSkeleton() {
  return (
    <ul className="space-y-3" role="status" aria-label={wordInLang("dck.sk.loadingListings", "Loading your listings")}>
      {[0, 1, 2].map((i) => (
        <li key={i} className="rounded-2xl bg-card p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3.5 w-1/4" />
            </div>
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
          <Skeleton className="h-3 w-4/5" />
          <div className="flex gap-2">
            <Skeleton className="h-8 w-24 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
        </li>
      ))}
    </ul>
  );
}
