/**
 * The Declutter item page's lazily loaded parts (the rows under the item, the seller's panel, questions, trades, the
 * free-item panels, the admin take-down), moved out of DeclutterItemView.tsx unchanged (component size ratchet, Q184).
 */
import { lazy, Suspense, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { loadModule, untilReload } from "@/lib/loadModule";
import { Skeleton } from "@/components/ui/skeleton";
import type { DeclutterItem } from "@/lib/declutter/api";

// Q178 (critical-path budget, 12-12): the rows under the item (more from this seller, similar, newest, the sold card) load
// after the first paint, so their code (and the profile-link and card helpers they pull in) is not on the cold path.
export const DeclutterItemRows = lazy(() => import("./DeclutterItemRows").then((m) => ({ default: m.DeclutterItemRows })));
export const NewestItemsRow = lazy(() => import("./DeclutterItemRows").then((m) => ({ default: m.NewestItemsRow })));
export const SimilarToGoneRow = lazy(() => import("./DeclutterItemRows").then((m) => ({ default: m.SimilarToGoneRow })));
export const SoldItemCard = lazy(() => import("./DeclutterItemRows").then((m) => ({ default: m.SoldItemCard })));

// B67 (DECL-ITEM-SPEED): only the seller sees the manage panel, so its edit flow (sell steps, handover choices)
// loads when it shows, not on every buyer's and guest's cold item page.
// Below the photos and price: the questions list and a past buyer's own notice load after the first screen (critical-path
// budget 12-12; the FTUD batch had put /declutter/item/:id 10 KB over).
export const DeclutterQuestions = lazy(() => import("./DeclutterQuestions").then((m) => ({ default: m.DeclutterQuestions })));
export const ItemBoughtNotice = lazy(() => import("./ItemBoughtNotice").then((m) => ({ default: m.ItemBoughtNotice })));
export const ItemOrderProblemLink = lazy(() => import("./ItemBoughtNotice").then((m) => ({ default: m.ItemOrderProblemLink })));
export const SellerListingPanel = lazy(() => import("./DeclutterManageListing").then((m) => ({ default: m.SellerListingPanel })));
// Off the critical path (Q178: the item page went 400 -> 441 KB gz with it eager). The button shows only after its own
// "open to trades" read answers, so loading its chunk alongside that read adds no visible wait.
export const ItemTradeOffers = lazy(() => import("./DeclutterTradeOffers").then((m) => ({ default: m.ItemTradeOffers })));
export const OfferTradeButton = lazy(() => import("./DeclutterOfferTrade").then((m) => ({ default: m.OfferTradeButton })));
// Q178 (Builder 2, 11-11): the free-item panels (DeclutterFreeClaim.tsx, 26 KB source) load only on a free listing, not on
// every paid item page. The claim panel holds its place with a bone of its own height while its chunk arrives.
// Q178 (11-20): the "In demand" / shop-sale line (#4779) loads on use. It waits on its own read after the page is up and
// draws nothing below its thresholds, so it never needed to ride the item page's first chunk.
export const DemandLine = lazy(() => import("./DemandLine").then((m) => ({ default: m.DemandLine })));
// DEC-590: the admin's take-down (a dialog with a reason) loads only for an admin viewing someone else's listing.
export const AdminTakeDownLazy = lazy(() => import("@/components/admin/adminReports/DeclutterTakeDown").then((m) => ({ default: m.AdminItemTakeDown })));
const FreeClaimPanelLazy = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeClaimPanel })));
const FreeRequestsForGiverLazy = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeRequestsForGiver })));
export function FreeClaimPanel({ item }: { item: DeclutterItem }) {
  return (
    <Suspense fallback={<div className="rounded-2xl border border-border bg-card p-4 space-y-2" aria-hidden="true"><Skeleton className="h-11 w-full rounded-full" /><Skeleton className="h-4 w-2/3" /></div>}>
      <FreeClaimPanelLazy item={item} />
    </Suspense>
  );
}
export function FreeRequestsForGiver({ item }: { item: DeclutterItem }) {
  return <Suspense fallback={null}><FreeRequestsForGiverLazy item={item} /></Suspense>;
}
// FTU-1763: after the pick, who is coming and when (DeclutterFreeClaim's chunk, loaded only on the giver's own page).
export const FreeGiverPicked = lazy(() => import("./DeclutterFreeClaim").then((m) => ({ default: m.FreeGiverPicked })));

// Q178 (12-22): Relist, Fix, Put back on sale and Take down show only to the seller of a listing that is off sale, so no
// buyer's item page downloads them. An unseen button of the same height holds the row while they load.
type Reopen = typeof import("./DeclutterReopenListing");
const reopenBone = <Button type="button" size="sm" disabled aria-hidden="true" className="invisible" />;
const ReopenListingButtonLazy = lazy(() => loadModule(() => import("./DeclutterReopenListing")).then((m) => (m ? { default: m.ReopenListingButton } : untilReload())));
const PutBackOnSaleButtonLazy = lazy(() => loadModule(() => import("./DeclutterReopenListing")).then((m) => (m ? { default: m.PutBackOnSaleButton } : untilReload())));
const HeldTakeDownButtonLazy = lazy(() => loadModule(() => import("./DeclutterReopenListing")).then((m) => (m ? { default: m.HeldTakeDownButton } : untilReload())));
export function ReopenListingButton(props: ComponentProps<Reopen["ReopenListingButton"]>) {
  return <Suspense fallback={reopenBone}><ReopenListingButtonLazy {...props} /></Suspense>;
}
export function PutBackOnSaleButton(props: ComponentProps<Reopen["PutBackOnSaleButton"]>) {
  return <Suspense fallback={reopenBone}><PutBackOnSaleButtonLazy {...props} /></Suspense>;
}
export function HeldTakeDownButton(props: ComponentProps<Reopen["HeldTakeDownButton"]>) {
  return <Suspense fallback={reopenBone}><HeldTakeDownButtonLazy {...props} /></Suspense>;
}
