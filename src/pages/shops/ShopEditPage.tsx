import { ShopsGate } from "@/components/shops/shopsUi";
import ShopEditView from "@/components/shops/ShopEditView";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005). */
export default function ShopEditPage() {
  // SHO-511: "Mi tienda" in Español, as the Shops tab says it.
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("shb.tab.myShop")} backTo="/shops">
      <ShopEditView />
    </ShopsGate>
  );
}
