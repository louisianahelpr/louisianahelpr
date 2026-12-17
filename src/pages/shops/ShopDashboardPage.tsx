import { ShopsGate } from "@/components/shops/shopsUi";
import ShopDashboardView from "@/components/shops/ShopDashboardView";
import { MyShopActions, ShopSettings } from "@/components/shops/ShopTabExtras";
import AppPage from "@/components/AppPage";
import { FullProfileGate } from "@/components/FullProfileGate";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005), or (SHO-004, L91) the member has an open order.
 * FTU-0886: the full profile is asked only past ShopsGate, so a closed section shows Coming soon right away. */
export default function ShopDashboardPage() {
  // Audit 12-01 #190: the title in the member's language (it said "Shop" in English over Spanish content).
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("shb.dash.pageTitle")} backTo="/shops" allowOpenOrders>
      {/* One name (shops audit 11-10 F12): "Shop", the tab this same view fills under /shops. The page owns its frame; the dashboard inside is the same one the
          Shops section's Shop tab shows (owner, 2026-10-19). */}
      <FullProfileGate>
        <AppPage title={t("shb.dash.pageTitle")} backTo="/shops">
          {/* SHO-099: the same header and footer the Shop tab passes (See my shop / Share my shop, Licensed & Insured). */}
          <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} />
        </AppPage>
      </FullProfileGate>
    </ShopsGate>
  );
}
