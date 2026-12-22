import type { MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { giftGuides as G } from "@/content/giftGuides";
import type { CatalogGuide } from "@/content/giftGuideCatalog";
import { GiftGuidesMenu } from "./GiftGuidesSidebar";
import { GiftGuideTools } from "./GiftGuideShare";

/** The search is the sheet's first field: opening the menu focuses the sheet itself, so no keyboard pops up over it. */
const noFieldFocus = (e: Event) => {
  e.preventDefault();
  (e.currentTarget as HTMLElement | null)?.focus();
};

/**
 * The phone's menu sheet (owner 2026-11-21; 11-22 opened by the head row's three-line icon): the whole grouped menu,
 * plus My Wish List, in the shared bottom Sheet. Its own chunk, loaded on the first tap (GuidesMenuButton), so the dialog stack never rides the guide page's critical path
 * (train 1121g build: it put /gift-guides/<slug> at 369 KB gz against a 336 KB budget).
 * Guard: src/test/giftGuidesPhoneNav1121.test.tsx.
 */
export function GiftGuidesPhoneSheet({ open, onClose, active, myList, page, idPrefix, join }: {
  open: boolean;
  onClose: () => void;
  active: CatalogGuide | null;
  myList: boolean;
  page?: string;
  idPrefix: string;
  /** Polish audit 11-27 #7: set (any words) for a signed-out visitor: the first row is "Join free / Log in" (FTU-0904 wording) and the Louisiana Helpr block follows. */
  join?: string;
}) {
  // FTU-0913: "Join / Log in" brings the new member back to this guide (Signup honours ?redirect=).
  const location = useLocation();
  // A link tapped in the sheet closes it (the page underneath changes).
  const closeOnLink = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest("a")) onClose();
  };
  // Polish audit 11-27 #7: a guest's phone has no site bar on the guides' pages, so the menu's first row is the bar's
  // "Join / Log in" (the same sign-up screen, whose Log in tab is one tap away).
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" className="gg gg-sheet-menu" onOpenAutoFocus={noFieldFocus} data-gift-menu-sheet="">
        <SheetHero title={G.menuSheetTitle} />
        {/* Not a <nav>: the sheet IS the menu, a dialog opened from the head row's three-line button. */}
        <div className="gg-sheet-menu-body" onClick={closeOnLink} role="presentation">
          {/* FTU-1510 (audit 12-3): the phone landing had no search anywhere, so the menu opens on it. */}
          <div className="gg-sheet-search"><GiftGuideTools inSheet path={location.pathname} title={G.title} heart={false} share={false} /></div>
          {join && <Link to={`/signup?redirect=${encodeURIComponent(location.pathname + location.search)}`} className="gg-sheet-join" data-gift-menu-join="">
            {G.sheetAbout.join}<small data-gift-menu-join-sub="">{G.sheetAbout.joinSub}</small>
          </Link>}
          {/* FTU-0904 / FTU-1497 (fix queue 1203 Q3-11): a guest's phone has no site bar on the guides, so the menu says
              what Louisiana Helpr is (the locked landing subhead) and gives the four ways into the rest of the app. */}
          {join && (
            <div className="gg-sheet-about" data-gift-menu-about="">
              <p className="gg-side-h" id={`${idPrefix}-helpr`}>{G.sheetAbout.title}</p>
              <p className="gg-sheet-about-line">{G.sheetAbout.line}</p>
              <ul aria-labelledby={`${idPrefix}-helpr`}>
                <li><Link to="/" data-gift-menu-about-link="/">{G.sheetAbout.home}</Link></li>
                <li><Link to="/post-job" data-gift-menu-about-link="/post-job">{G.sheetAbout.hire}</Link></li>
                <li><Link to="/browse" data-gift-menu-about-link="/browse">{G.sheetAbout.work}</Link></li>
                <li><Link to="/declutter" data-gift-menu-about-link="/declutter">{G.sheetAbout.declutter}</Link></li>
              </ul>
            </div>
          )}
          <GiftGuidesMenu active={active} myList={myList} page={page} idPrefix={idPrefix} wishList />
        </div>
      </SheetContent>
    </Sheet>
  );
}
