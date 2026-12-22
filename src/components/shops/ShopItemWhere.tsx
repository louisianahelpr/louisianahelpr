/**
 * SHO-353 (fix queue 12-03 Q1-24): "Where do you do this work?" for EVERY service type (it was asked only for carpet
 * or furniture cleaning, and only after the item's first save). At the buyer's place, the buyer gives the work address
 * when they order (shop-checkout), the shop reads it once it accepts (shops_order_service_address), and the item takes
 * no delivery. The server rule is shops_set_item_at_buyer (any service, 20261207114756).
 */
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** The service types that are nearly always done at the customer's place: a new item starts there. */
export const AT_BUYER_BY_DEFAULT: readonly string[] = ["home_service", "trade_work", "outdoor_work", "pet_care", "event_service"];

/** Where a NEW service item starts before the owner picks: the buyer's place for the types above. */
export function defaultAtBuyer(subtype: string): boolean {
  return AT_BUYER_BY_DEFAULT.includes(subtype);
}

export function ShopItemWhere({ id = "item-where", value, disabled, onChange }: { /** One per form on the page. */ id?: string; value: boolean; disabled?: boolean; onChange: (atBuyer: boolean) => void }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{t("shb.edit.whereLabel")}</Label>
      <NativeSelect id={id} value={value ? "buyer" : "shop"} disabled={disabled} onChange={(e) => onChange(e.target.value === "buyer")}>
        <option value="shop">{t("shb.edit.whereShop")}</option>
        <option value="buyer">{t("shb.edit.whereBuyer")}</option>
      </NativeSelect>
      <p className="text-ds-11 text-muted-foreground">{t("shb.edit.whereHint")}</p>
    </div>
  );
}
