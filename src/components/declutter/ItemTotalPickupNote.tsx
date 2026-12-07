import { useQuery } from "@tanstack/react-query";
import { fetchItemHandovers, type SellerHandover } from "@/lib/declutter/api";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enItemPage";

/**
 * V-211 (fix queue 12-03, Q3-18 review): "That's the total if you pick it up" only where the buyer can pick it up.
 * A pickup way is porch or a safe meeting spot (pickup at the door is no longer a seller tick, 2026-10-28). No ways
 * recorded (null) is an older item: porch or the door, both pickups. A paid item with no ticks is Helpr delivery only
 * (DEC-045), so it gets no note. Still loading: nothing yet.
 */
export function offersPickup(ways: SellerHandover[] | null | undefined): boolean {
  if (ways === undefined) return false;
  if (ways === null) return true;
  return ways.includes("porch") || ways.includes("meetup");
}

/** The same query and key as ItemPickupBlock, so the item page reads the ways once. */
export function ItemTotalPickupNote({ itemId }: { itemId: string }) {
  useLanguage();
  const ways = useQuery({ queryKey: ["declutter", "item-handovers", itemId], queryFn: () => fetchItemHandovers(itemId) });
  if (!offersPickup(ways.data)) return null;
  return <span data-item-total-note="" className="mt-0.5 text-ds-13 font-medium text-muted-foreground">{t("ip.totalPickup")}</span>;
}
