/**
 * SHO-041 (deep audit 12-03, fix queue Q2-06): what stops an edit on /shops/mine is said at the TOP of the page, before
 * the member fills anything in, instead of only under the button after every field was typed.
 *   * Shops strikes: the member's own strikes (ShopMyStrikes, the dashboard's card). At the limit Shops is paused for
 *     them (shops_assert_owner_eligible refuses shop_strikes_blocked), so "Open my shop" / "Save my shop", the photo
 *     pickers and every section's own save (pickup address, permit, questions, daily limit, items) are disabled and
 *     say why. Removing a photo, taking an item down and closing the shop still work (the server allows them).
 *   * A hidden shop (an admin hid it, shops_admin_set_hidden): the reason and a Contact support link. Name, About, town,
 *     hours, the pickup address, permit and daily limit still save, and an item can be taken down. Photos, questions,
 *     adding or editing items and closing are disabled and say why (the server refuses shop_hidden; it would still
 *     let a photo be removed, which stays off with the rest of the photos).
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

/** The hidden shop's notice, on Edit my shop and (SMA-12) at the top of the Shop tab. */
export function HiddenShopNotice({ hiddenReason }: { hiddenReason: string | null }) {
  const { t } = useLanguage();
  return (
        <div data-testid="shop-hidden-notice">
          <ShopsNotice tone="warn" title={t("shb.edit.hiddenTitle")}>
            {hiddenReason && <p>{t("shb.edit.hiddenReason", { reason: hiddenReason })}</p>}
            <p>{t("shb.edit.hiddenBody")}</p>
            <p className="mt-2">
              <Link to="/support" className="font-medium text-foreground underline underline-offset-2">{t("shb.edit.contactSupport")}</Link>
            </p>
          </ShopsNotice>
        </div>
  );
}

export function ShopEditNotices({ hidden, hiddenReason }: { hidden: boolean; hiddenReason: string | null }) {
  return (
    <>
      <ShopMyStrikes />
      {hidden && <HiddenShopNotice hiddenReason={hiddenReason} />}
    </>
  );
}
