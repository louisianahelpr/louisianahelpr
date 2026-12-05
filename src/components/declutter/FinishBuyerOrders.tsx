import { useBuyingTracker } from "./BuyingOrders";
import { PaidOrders } from "./DeclutterTabParts";

/** FTU-1156: the buyer's paid orders, with the Buying tab's card views (one action button, folded detail). */
export function FinishBuyerOrders() {
  const trk = useBuyingTracker();
  return <PaidOrders side="buyer" views={trk.views} />;
}
