/**
 * BUY-16: a signed-out visitor's /declutter (DeclutterGate lets one in only while Declutter is open to everyone):
 * Browse alone, with a sign-up line on top. Buying, Selling, Deliver, Wanted and Free and the settings gear are a
 * member's own.
 *
 * Its own file (Q2705, 2026-11-14): DeclutterHomeEntry draws it for a guest without loading DeclutterHomeView, whose
 * member screens (the What next sheets, My listings, the confirm and still-available sheets and their dialog code)
 * a guest never sees and used to download on the first round.
 */
import { lazy, Suspense } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useGuestPublicFrame } from "@/hooks/useGuestPublicFrame";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { GuestIntro } from "@/components/sections/GuestIntro";
import { SectionAddLink } from "@/components/sections/SectionAddLink";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { loadModule, untilReload } from "@/lib/loadModule";
import { optionalLazy } from "@/lib/optionalLazy";
import { t, useLanguage } from "@/lib/i18n/language";
import type { DeclutterBrowseHeader, DeclutterChrome } from "./DeclutterBrowseView";
import { DeclutterGuestBrowseJoin } from "./DeclutterGuest";
import { DeclutterHomeSkeleton } from "./DeclutterSkeletons";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";

// The same module DeclutterHomeView's member Browse and src/boot/declutterRoute.ts start, so one chunk serves all three.
const DeclutterBrowse = lazy(() => loadModule(() => import("./DeclutterBrowseView")).then((m) => (m ? { default: m.DeclutterBrowse } : untilReload())));
// First launch 12-03: the text "How it works" after the end card, loaded after the list (its own small chunk). Optional
// (review 12-03): a failed load draws nothing rather than putting the error screen over the whole of guest Declutter.
// FTU-1266: a guest's Deliver for pay link shows the Deliver explainer on top (its own chunk, only for that link). Through
// guestDeliverIntroLoad.ts, so the explainer's preload list rides that tiny chunk, not every member's Declutter page.
const GuestDeliverIntroLazy = optionalLazy(() => loadModule(() => import("./guestDeliverIntroLoad")).then((m) => (m ? m.loadGuestDeliverIntro() : untilReload())), "GuestDeliverIntro");
const GuestHowItWorksLazy = optionalLazy(() => import("@/components/sections/GuestHowItWorks").then((m) => ({ default: m.GuestHowItWorks })), "GuestHowItWorks");

/**
 * Deep audit 11-22 #11: guest Declutter had no way to sell ("Sell" was not on the page at 1440). Since 11-21 a guest
 * fills in a listing first and signs up at the end, so the guest screen offers the same "+ Sell something" as the
 * member's soft add button: at the end of the count row on desktop, at the end of the Jobs | Declutter row on a phone.
 */
// Owner 12-12: on a phone with the Jobs | Declutter tab row, "+ Sell" is the round floating "+" (SectionCreateFab), not a
// pill at the row's end. Components, not elements made once: each reads t() when it draws and re-draws when Spanish lands (useLanguage).
// Visual check 2 (12-03): the title-row "Sell" was a module-level element, so its words were fixed at import, before
// es.ts arrived; Spanish phone web at 375 read "Sell" (320 happened to read "Vender"). Guard:
// src/test/firstLaunchPolish1203.test.tsx.
function GuestSell() {
  const { t } = useLanguage();
  return <SectionAddLink to={SELL_START_PATH} label={t("decl.sellSomething")} data-guest-sell="" />;
}
const guestSell = () => <GuestSell />;
/** The round "+ Sell" (owner 12-12), reading t() as it draws so Spanish reads "Vender" once es.ts lands. */
function GuestSellFab() {
  const { t } = useLanguage();
  return <SectionCreateFab section="declutter" text={t("decl.hv.sell")} round />;
}

// Polish audit 11-27 #7: the full-size section pill there cut the title to "Declu…" at 375. FTUD-228: plain text read
// as a word, not the way to sell, so it is a compact filled "+ Sell" pill: the 44px tap area is the link, the pill
// inside it is narrow (small plus, tight padding), about 16px wider than the old text button.
export function GuestTitleRowSell() {
  const { t } = useLanguage();
  return (
    <Link to={SELL_START_PATH} data-guest-sell="" className="inline-flex min-h-11 shrink-0 items-center pl-1 text-ds-15 font-semibold">
      <span className="inline-flex items-center gap-0.5 rounded-full bg-primary py-1 pl-2 pr-3 text-primary-foreground" data-guest-sell-pill="">
        <Plus aria-hidden className="h-3.5 w-3.5" />{t("decl.hv.sell")}
      </span>
    </Link>
  );
}

export function DeclutterGuestHome() {
  const desktop = useIsWebDesktop();
  // Polish audit 11-27 #7: on the web a guest's phone already has the site bar (Jobs, Declutter and Gifts icons), so the
  // "Jobs | Declutter" chips under the title were a second header row. There "+ Sell" sits in the title row beside the
  // search and Filters, and the chip row is gone. The app (no site bar) keeps the switch row.
  const siteBar = useGuestPublicFrame();
  // FTU-1312 / FTU-0706: a shared Free-tab link (/declutter?tab=free) opens Browse on free items only
  // (browseStateFromParams), with one plain line saying so. No sign-up words (owner 11-27).
  const [params] = useSearchParams();
  const freeLink = params.get("tab") === "free" || params.get("free") === "1";
  const deliverLink = params.get("tab") === "deliver" || params.get("view") === "deliver";
  // Owner 11-20 (site polish A3): a guest has Browse alone, so a lone "Browse 41" tab read as a tab row of one. The row
  // says "41 items" plainly (nothing while the list loads), with the same search and Filters at its end.
  const chrome = (browse: DeclutterBrowseHeader): DeclutterChrome => desktop ? {
    tabs: (
      // Owner 11-21 (header polish): the count, search, location and Filters on ONE centre line (items-center), with
      // the same 4px under them as above the hairline.
      // Visual check 12-03 (problem 3): the intro sits where Jobs' does on desktop, under the title and above the count
      // row (it sat under the row's hairline, just above the photos), with Jobs' 12px (mb-3) under it.
      <div>
        <GuestIntro at="declutter" desktop />
        <div data-testid="section-tabs" data-guest-count-row="" className="flex items-center gap-1 pb-1 border-b border-border/60">
          <p data-testid="browse-count-only" className="flex h-11 min-w-0 flex-1 items-center text-ds-15 font-semibold tabular-nums text-foreground">
            {browse.count === undefined ? null : browse.count === 1 ? t("decl.results.one") : t("decl.results.many", { n: browse.count })}
          </p>
          {guestSell()}
          {browse.end}
        </div>
      </div>
    ),
  } : {
    // M13: the "Jobs | Declutter" switch sits ABOVE the category chips (under them it read as one more filter row).
    search: siteBar ? <div className="flex min-w-0 items-center justify-end" data-guest-title-row-sell="">{browse.search}<GuestTitleRowSell /></div> : browse.search,
    // Owner 11-25: no category chips under it any more (they are in Filters), so the row is the whole strip.
    // First launch 12-03: underline tabs. No -mt-2: the header's own gap-1 puts the row at y58 under the 54px bar, the
    // same y as Jobs' row (one up overlapped the bar by 4px). Owner 12-12: the tabs only; "+ Sell" is the round "+" (`fab`).
    tabs: siteBar ? undefined : <GuestSectionSwitch at="declutter" />,
  };
  // First launch 12-03: the two intro lines on top (GuestIntroLines: Jobs and Declutter, one line each), the text "How it
  // works" after the end card; phone web (site bar) and desktop too. Its Safety / Fees / Help row only in the app (no
  // site bar): on the web, phone and desktop, the site footer below already lists them (review 12-03). No Suspense of
  // its own: Browse reveals it and the gift banner under it together, so neither pushes the other (review 12-03).
  return (
    <Suspense fallback={<DeclutterHomeSkeleton />}>
      <DeclutterBrowse
        userId={null}
        chrome={chrome}
        // Owner 12-12 (Marketplace / Vinted): where the tab row is (the app), ONE round "+" at the bottom right named
        // "Sell an item", the member Browse's own button; SectionScreen's `fab` adds the room under the last row.
        fab={desktop || siteBar ? undefined : <GuestSellFab />}
        // The top sits in SectionScreen's gap-4 column, and Browse's zero-height results anchor after it adds a second
        // gap; the wrapper's -mb-4 takes that one back, so the photos sit where the skeleton draws them (one gap).
        top={<div className="flex flex-col gap-4 -mb-4">{!desktop && <GuestIntro at="declutter" inGapColumn />}<DeclutterGuestBrowseJoin />
          {deliverLink && <Suspense fallback={null}><GuestDeliverIntroLazy /></Suspense>}
          {freeLink && <p className="text-ds-13 text-muted-foreground" data-guest-free-line="">{t("decl.guestFreeLine")}</p>}</div>}
        after={<GuestHowItWorksLazy at="declutter" links={!siteBar} oneLine={desktop} />}
      />
    </Suspense>
  );
}
