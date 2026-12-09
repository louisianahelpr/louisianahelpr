import { ShopsGate } from "@/components/shops/shopsUi";
import ShopEditView from "@/components/shops/ShopEditView";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005). */
export default function ShopEditPage() {
  // SHO-014 (review): the gate's header reads "Mi tienda" in Spanish, the same word ShopEditView's own header uses.
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("sed.title.mine")} backTo="/shops">
      <ShopEditView />
    </ShopsGate>
  );
}
