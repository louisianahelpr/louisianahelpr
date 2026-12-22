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
import { useSearchParams } from "react-router-dom";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { GuestSectionSwitch } from "@/components/sections/GuestSectionSwitch";
import { GuestFootRow } from "@/components/sections/GuestFootRow";
import { SectionAddLink } from "@/components/sections/SectionAddLink";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { loadModule, untilReload } from "@/lib/loadModule";
import { optionalLazy } from "@/lib/optionalLazy";
import { useLanguage } from "@/lib/i18n/language";
import type { DeclutterBrowseHeader, DeclutterChrome } from "./DeclutterBrowseView";
import { DeclutterGuestBrowseJoin } from "./DeclutterGuest";
import { DeclutterHomeSkeleton } from "./DeclutterSkeletons";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enDeclBrowse";

// The same module DeclutterHomeView's member Browse and src/boot/declutterRoute.ts start, so one chunk serves all three.
const DeclutterBrowse = lazy(() => loadModule(() => import("./DeclutterBrowseView")).then((m) => (m ? { default: m.DeclutterBrowse } : untilReload())));
// FTU-1266: a guest's Deliver for pay link shows the Deliver explainer on top (its own chunk, only for that link). Through
// guestDeliverIntroLoad.ts, so the explainer's preload list rides that tiny chunk, not every member's Declutter page.
const GuestDeliverIntroLazy = optionalLazy(() => loadModule(() => import("./guestDeliverIntroLoad")).then((m) => (m ? m.loadGuestDeliverIntro() : untilReload())), "GuestDeliverIntro");

/**
 * Deep audit 11-22 #11: guest Declutter had no way to sell. Since 11-21 a guest fills in a listing first and signs up at
 * the end, so the guest screen offers the member's own "+ Sell something": in the count row on desktop, and at the left
 * of the bottom row (GuestFootRow) on every width, in place of the round "+" that floated over the photos (owner 12-21).
 */
// Visual check 2 (12-03): a component, not an element made once: it reads t() when it draws and re-draws when Spanish
// lands (useLanguage). Guard: src/test/firstLaunchPolish1203.test.tsx.
function GuestSell() {
  const { t } = useLanguage();
  return <SectionAddLink to={SELL_START_PATH} label={t("decl.sellSomething")} data-guest-sell="" />;
}
export function DeclutterGuestHome() {
  const desktop = useIsWebDesktop();
  const { t } = useLanguage();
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
      // Owner 12-21 (quiet list): no intro line above it; what Declutter is sits in "How it works" at the foot.
      <div data-testid="section-tabs" data-guest-count-row="" className="flex items-center gap-1 pb-1 border-b border-border/60">
        <p data-testid="browse-count-only" className="flex h-11 min-w-0 flex-1 items-center text-ds-15 font-semibold tabular-nums text-foreground">
          {browse.count === undefined ? null : browse.count === 1 ? t("decl.results.one") : t("decl.results.many", { n: browse.count })}
        </p>
        <GuestSell />
        {browse.end}
      </div>
    ),
  } : {
    // Owner 12-21 (quiet list): the row is Jobs' own, "Jobs (4) | Declutter" with search then Filters at its right end;
    // the bar above holds the logo and "Join / Log in" only. Every phone, the app and phone web alike.
    tabs: <GuestSectionSwitch at="declutter" end={browse.search} />,
  };
  // Owner 12-21 (quiet list): the photos start straight under the row. "Sell something" and "How it works" are the last
  // row of the screen (on a phone it stays at the bottom, as on Jobs; on desktop it follows the list).
  return (
    <Suspense fallback={<DeclutterHomeSkeleton />}>
      <DeclutterBrowse
        userId={null}
        chrome={chrome}
        foot={<GuestFootRow at="declutter" to={SELL_START_PATH} label={t("decl.sellSomething")} pinned={!desktop} />}
        // The top sits in SectionScreen's gap-4 column, and Browse's zero-height results anchor after it adds a second
        // gap; the wrapper's -mb-4 takes that one back, so the photos sit where the skeleton draws them (one gap).
        top={<div className="flex flex-col gap-4 -mb-4"><DeclutterGuestBrowseJoin />
          {deliverLink && <Suspense fallback={null}><GuestDeliverIntroLazy /></Suspense>}
          {freeLink && <p className="text-ds-13 text-muted-foreground" data-guest-free-line="">{t("decl.guestFreeLine")}</p>}</div>}
      />
    </Suspense>
  );
}
