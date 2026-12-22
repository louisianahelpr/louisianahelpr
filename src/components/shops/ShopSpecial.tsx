/**
 * SHO-502: the special a shop is running, on its page for members (ShopView) and for anyone with the link
 * (PublicShopView). One read, shops_shop_special, which answers only for a shop the viewer may see. No special running
 * today, no card. A failed read shows no card either: the special is an extra, and an error box above the shop's own
 * page would say the page is broken when it isn't.
 */
import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchShopSpecial, shopSpecialKey } from "@/lib/shops/specials";
import { shortDate } from "@/lib/shops/preorders";
import { ShopCard } from "./ShopProfile";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ShopSpecial({ shopId }: { shopId: string }) {
  const headId = useId();
  const { t } = useLanguage();
  const special = useQuery({ queryKey: shopSpecialKey(shopId), queryFn: () => fetchShopSpecial(shopId) });
  const s = special.data;
  if (!s?.live) return null;
  return (
    <ShopCard id={headId} title={t("shb.special.title")}>
      <div className="space-y-1" data-testid="shop-special">
        <p className="text-ds-14 font-semibold text-foreground [overflow-wrap:anywhere]">{s.title}</p>
        {s.body && <p className="whitespace-pre-line text-ds-13 text-muted-foreground [overflow-wrap:anywhere]">{s.body}</p>}
        <p className="text-ds-13 text-muted-foreground">{t("shb.special.through", { day: shortDate(s.ends_on) })}</p>
      </div>
    </ShopCard>
  );
}
