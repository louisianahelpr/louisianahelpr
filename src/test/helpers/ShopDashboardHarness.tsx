import { ShopsGate } from "@/components/shops/shopsUi";
import ShopDashboardView from "@/components/shops/ShopDashboardView";
import { MyShopActions, ShopSettings } from "@/components/shops/ShopTabExtras";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** The Shop tab's dashboard on its own, as ShopsHomeView draws it (SHO-250: /shops/dashboard only forwards there now). */
export default function ShopDashboardHarness() {
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("shb.dash.pageTitle")} backTo="/shops" allowOpenOrders>
      <h1 className="text-page-title">{t("shb.dash.pageTitle")}</h1>
      <ShopDashboardView embedded header={(id) => <MyShopActions shopId={id} />} footer={<ShopSettings />} />
    </ShopsGate>
  );
}
