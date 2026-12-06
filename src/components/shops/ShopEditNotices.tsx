/**
 * SHO-041 (deep audit 12-03, fix queue Q2-06): what stops an edit on /shops/mine is said at the TOP of the page, before
 * the member fills anything in, instead of only under the button after every field was typed.
 *   * Shops strikes: the member's own strikes (ShopMyStrikes, the dashboard's card). At the limit Shops is paused for
 *     them (shops_assert_owner_eligible refuses shop_strikes_blocked), so "Open my shop" / "Save my shop", the photo
 *     pickers, "Save questions" and "Close my shop" are disabled and say why.
 *   * A hidden shop (an admin hid it, shops_admin_set_hidden): the reason and a Contact support link. Name, About, town
 *     and hours still save; photos, questions and closing are refused by the server (shop_hidden), so they are
 *     disabled here and say why.
 * The server stays the protection: every one of those RPCs refuses on its own.
 */
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { fetchMyShopStrikes, SHOP_STRIKE_LIMIT } from "@/lib/shops/strikes";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import ShopMyStrikes from "./ShopMyStrikes";
import { ShopsNotice } from "./shopsUi";

/** True when the member has SHOP_STRIKE_LIMIT or more active Shops strikes (the same read as ShopMyStrikes). */
export function useShopsPausedForMe(): boolean {
  const strikes = useQuery({ queryKey: ["shops", "my-strikes"], queryFn: fetchMyShopStrikes, staleTime: 60_000, retry: false });
  return (strikes.data?.length ?? 0) >= SHOP_STRIKE_LIMIT;
}

export function ShopEditNotices({ hidden, hiddenReason }: { hidden: boolean; hiddenReason: string | null }) {
  const { t } = useLanguage();
  return (
    <>
      <ShopMyStrikes />
      {hidden && (
        <div data-testid="shop-hidden-notice">
          <ShopsNotice tone="warn" title={t("shb.edit.hiddenTitle")}>
            {hiddenReason && <p>{t("shb.edit.hiddenReason", { reason: hiddenReason })}</p>}
            <p>{t("shb.edit.hiddenBody")}</p>
            <p className="mt-2">
              <Link to="/support" className="font-medium text-foreground underline underline-offset-2">{t("shb.edit.contactSupport")}</Link>
            </p>
          </ShopsNotice>
        </div>
      )}
    </>
  );
}
