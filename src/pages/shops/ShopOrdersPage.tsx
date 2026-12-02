import { ShopsGate } from "@/components/shops/shopsUi";
import ShopMyOrdersView from "@/components/shops/ShopMyOrdersView";
import AppPage from "@/components/AppPage";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005). */
export default function ShopOrdersPage() {
  // Audit 12-01 #190: the title in the member's language (it said "My orders" in English over Spanish content).
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("shb.ord.myOrders")} backTo="/shops">
      {/* The page owns its frame; the list inside is the same one the Shops
          section's Orders tab shows (owner, 2026-10-19: one component per thing). */}
      <AppPage title={t("shb.ord.myOrders")} backTo="/shops">
        <ShopMyOrdersView embedded />
      </AppPage>
    </ShopsGate>
  );
}
