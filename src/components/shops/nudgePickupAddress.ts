/**
 * SHO-038 (deep audit 12-03): an item can go live before the shop has a pickup address, and then every buyer is
 * refused at Pay. Right after it goes live, a shop with no address is told so, with a way to the address (publishing
 * ends on Edit my shop, where #pickup is: the #add-item screen goes back there on done). A toast with an action is one
 * the toast policy shows. A failed read says nothing: the setup card on the shop page still asks.
 * Split out of ShopItemEditor.tsx (a god component) on 2026-12-03.
 */
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchMyPickupAddress } from "@/lib/shops/pickupAddress";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** SHO-038: the "Add pickup address" toast action, which scrolls Edit my shop to its #pickup section. */
function pickupAddressAction(label: string) {
  return { label, onClick: () => document.getElementById("pickup")?.scrollIntoView({ block: "start" }) };
}

/**
 * SHO-353: the owner's shop page reads takes_orders (shop_takes_orders), which turns on an item going live, being
 * withdrawn or changing where its work is done. Every "page" copy is refreshed so the setup card and the buyer's
 * "not taking orders yet" line follow it.
 */
export function refreshShopTakesOrders(qc: QueryClient): void {
  void qc.invalidateQueries({ queryKey: ["shops", "page"] });
}

/**
 * `atHome`: the item that just went live is a service done at the buyer's place (at_buyer). Nothing is picked up
 * for it, so it takes orders with no pickup address (SHO-353) and no nudge is shown.
 */
export async function nudgePickupAddress(qc: QueryClient, atHome: boolean): Promise<void> {
  refreshShopTakesOrders(qc);
  if (atHome) return;
  let address: unknown;
  try {
    address = await qc.fetchQuery({ queryKey: ["shops", "my-pickup-address"], queryFn: fetchMyPickupAddress, staleTime: 30_000 });
  } catch (err) {
    console.warn("[shops] pickup address check after publishing did not run", err instanceof Error ? err.name : "unknown");
    return;
  }
  if (address !== null) return;
  toast.success(t("shb.setup.itemLiveNoPickup"), {
    action: pickupAddressAction(t("shb.setup.addPickup")),
  });
}
