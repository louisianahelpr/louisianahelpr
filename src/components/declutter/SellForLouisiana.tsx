/**
 * FTUD-12 (12-11): nothing said "Louisiana only" before a seller took photos and signed up. The first Sell screen says
 * who it is for, before the photos. With the US ship-only switch on (declutter_us_ship_only_sellers, created OFF by
 * 20261212040000) it also says that sellers anywhere else in the US can list what they ship. The server decides either
 * way (the posting trigger: pickup_address_not_in_louisiana / ship_only_outside_louisiana).
 */
import { useFeature } from "@/hooks/useFeature";
import "@/lib/i18n/enDeclSell";
import { t } from "@/lib/i18n/language";

/** Whether a listing's own address may be outside Louisiana (ship only). False while loading, signed out and off. */
export function useShipOnlyOutsideLouisiana(): boolean {
  return useFeature("declutter_us_ship_only_sellers");
}

export function SellForLouisianaLine() {
  const usShip = useShipOnlyOutsideLouisiana();
  return (
    <p className="text-ds-13 text-muted-foreground" data-sell-for-louisiana={usShip ? "us-ship" : "la"}>
      {t(usShip ? "sf.forLouisianaUsShip" : "sf.forLouisiana")}
    </p>
  );
}
