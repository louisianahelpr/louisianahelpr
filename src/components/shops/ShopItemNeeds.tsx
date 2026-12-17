import { Link } from "react-router-dom";
import { ShopsNotice } from "./shopsUi";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enShopEdit";

/** SHO-123: what the SHOP still needs before any item can sell (read by Edit my shop; unknown parts are false). */
export interface ShopSellNeeds { sellingOff: boolean; noHours: boolean; noPickup: boolean }

/**
 * SHO-123: the shop's own needs, said before any typing (moved out of ShopItemEditor, size ratchet). Selling switched
 * off is refused at Save and Publish (shop_not_selling), no open days at Publish (order_days_required, not for a
 * download); both hold Publish. A missing pickup address is only said: the server lets the item go live and refuses
 * at checkout (SHO-038 nudges after), and an at-home service needs none (SHO-353).
 */
export function shopItemNeeds(shopNeeds: ShopSellNeeds | undefined, digital: boolean, atHomeService: boolean) {
  const needs = [
    ...(shopNeeds?.sellingOff ? [{ key: "selling", words: wordInLang("sed.ie.needSelling", "Turn on 'Buy from your price list' (What buyers can do)."), to: "/shops/mine", blocks: true }] : []),
    ...(shopNeeds?.noHours && !digital ? [{ key: "hours", words: wordInLang("sed.ie.needHours", "Add the days your shop fills orders."), to: "/shops/mine#shop-hours", blocks: true }] : []),
    ...(shopNeeds?.noPickup && !digital && !atHomeService ? [{ key: "pickup", words: wordInLang("sed.ie.needPickup", "Add your pickup address so buyers can order."), to: "/shops/mine#pickup", blocks: false }] : []),
  ];
  return needs;
}

/** SHO-123: "Before you can sell", with a link to each place that fixes one. */
export function ShopItemNeedsNotice({ needs }: { needs: ReturnType<typeof shopItemNeeds> }) {
  if (needs.length === 0) return null;
  return (
      <ShopsNotice title={wordInLang("sed.ie.needsTitle", "Before you can sell")} tone="warn">
        <ul className="list-disc space-y-1 pl-5" data-testid="item-shop-needs">
          {needs.map((n) => (
            <li key={n.key}>
              {n.words}{" "}
              <Link to={n.to} className="link-standard font-semibold underline underline-offset-2">{wordInLang("sed.ie.needGo", "Go there")}</Link>
            </li>
          ))}
        </ul>
      </ShopsNotice>
  );
}
