import { ShopsGate } from "@/components/shops/shopsUi";
import ShopEditView from "@/components/shops/ShopEditView";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopEdit";

/** "Opens soon" unless the hidden 'shops' switch is on (ShopsGate, Q2005). */
export default function ShopEditPage() {
  // SHO-049: the title while Shops loads, is Coming soon or couldn't be checked reads "Mi tienda" in Español.
  const { t } = useLanguage();
  return (
    <ShopsGate title={t("sed.title.mine")} backTo="/shops">
      <ShopEditView />
    </ShopsGate>
  );
}
