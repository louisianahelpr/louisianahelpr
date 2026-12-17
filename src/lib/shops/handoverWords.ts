/**
 * The words of one Shops order's handover (shops audit 11-08 #3 and #14). A service or work at the buyer's place is
 * "done", never "handed over" or "picked up": the server freezes such an order to the in-person step (no ready photo,
 * no porch photo rule; 20261108200421_shops_services_in_person.sql), so its completion is the shop's "Mark complete", then
 * the buyer's "It's done" or the 48-hour auto-confirm.
 */
import type { ShopOrder } from "./orders";
import { wordInLang } from "@/lib/i18n/inLang";

/** A service or at-home order: done by the shop, never handed over. Rentals keep the goods words (they are handed over). */
export function isServiceOrder(order: Pick<ShopOrder, "shop_order_lines">): boolean {
  return order.shop_order_lines.some((l) => l.kind === "service" || !!l.at_buyer);
}

/**
 * How the order reaches the buyer, in one short line (#14: never "Pick up in person" on a delivery).
 * SHO-268: in the reader's own words. The shop's card says what the SHOP does ("The buyer picks it up from you."), the
 * buyer's card what happens for the BUYER; the shop never reads a buyer instruction about itself in the third person.
 */
export function handoverIntro(
  order: Pick<ShopOrder, "shop_order_lines" | "handover_mode" | "fulfillment" | "helpr_unfilled_at">,
  side: "buyer" | "shop" = "buyer",
): string {
  if (side === "shop") {
    if (isServiceOrder(order)) return wordInLang("sho.ho.shopIntroService", "You mark it done when the work is finished.");
    if (order.fulfillment === "shop_delivers") return wordInLang("sho.ho.shopIntroShopDelivers", "You deliver this order to the buyer.");
    if (order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at) return wordInLang("sho.ho.shopIntroHelpr", "A Helpr picks it up from you and delivers it.");
    return order.handover_mode === "porch"
      ? wordInLang("sho.ho.shopIntroPorch", "You leave it out for the buyer and take a photo.")
      : wordInLang("sho.ho.shopIntroInPerson", "The buyer picks it up from you.");
  }
  if (isServiceOrder(order)) return wordInLang("sho.ho.introService", "The shop marks it done when the work is finished.");
  if (order.fulfillment === "shop_delivers") return wordInLang("sho.ho.introShopDelivers", "The shop delivers it to you.");
  if (order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at) return wordInLang("sho.ho.introHelpr", "A Helpr brings it to you.");
  return order.handover_mode === "porch" ? wordInLang("sho.ho.introPorch", "The shop leaves it out for you to pick up.") : wordInLang("sho.ho.introInPerson", "You pick it up from the shop.");
}

/**
 * S055 (Shops audit 11-12): the buyer's safety net differs by handover, so the order says which one applies. Left out:
 * no ready photo by 3 days after the ready day refunds the card in full on its own (shop_refund_sweep,
 * 'no_ready_photo', full_shop_pays_fee). In person: nothing pays on its own; the money stays held until "I got it" or
 * the shop's "Handed over". Pickup goods only (a delivery or a service has its own words), and only before the step
 * it describes has happened. null: nothing to add.
 */
export function buyerHandoverSafety(
  order: Pick<ShopOrder, "shop_order_lines" | "handover_mode" | "fulfillment" | "helpr_unfilled_at">,
  h: { ready_photo_path: string | null; shop_confirmed_at?: string | null } | null,
): string | null {
  if (isServiceOrder(order)) return null;
  const pickup = order.fulfillment !== "shop_delivers" && !(order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at);
  if (!pickup) return null;
  if (order.handover_mode === "porch") {
    return h?.ready_photo_path ? null
      : wordInLang("sho.ho.safetyPorch", "If the shop hasn't posted its ready photo 3 days after the ready day, your card is refunded in full.");
  }
  return h?.shop_confirmed_at ? null
    : wordInLang("sho.ho.safetyInPerson", "The shop is paid only after you tap \"I got it\" or the shop marks it handed over, so the money stays held if the pickup doesn't happen.");
}

export interface HandoverWords {
  shopDone: string;
  shopDoneToast: string;
  shopDoneBody: string;
  shopMarkedWait: string;
  shopOpenWait: string;
  buyerShopSaysDone: string;
  buyerGotIt: string;
  buyerGotItBody: string;
  buyerProblem: string;
  buyerProblemPlaceholder: string;
}

/** The goods words, read in the member's language on each call (SHO-511). */
const goodsWords = (): HandoverWords => ({
  shopDone: wordInLang("sho.ho.goods.shopDone", "Handed over"),
  shopDoneToast: wordInLang("sho.ho.goods.shopDoneToast", "Marked handed over. The buyer has 48 hours to report a problem."),
  shopDoneBody: wordInLang("sho.ho.goods.shopDoneBody", "Only tap this once the buyer has the order. They have 48 hours to report a problem; then you're paid."),
  shopMarkedWait: wordInLang("sho.ho.goods.shopMarkedWait", "You marked it handed over. You're paid 48 hours after that unless the buyer reports a problem."),
  shopOpenWait: wordInLang("sho.ho.goods.shopOpenWait", "The buyer taps \"I got it\", or you tap \"Handed over\" once they have it. Until one of you does, the money stays held."),
  buyerShopSaysDone: ` ${wordInLang("sho.ho.goods.buyerShopSaysDone", "The shop says you have it. If you didn't get it, tell us within 48 hours.")}`,
  buyerGotIt: wordInLang("sho.ho.goods.buyerGotIt", "I got it"),
  buyerGotItBody: wordInLang("sho.ho.goods.buyerGotItBody", "The shop is paid now and the order is final. Only tap this once you have it."),
  buyerProblem: wordInLang("sho.ho.goods.buyerProblem", "I didn't get it"),
  buyerProblemPlaceholder: wordInLang("sho.ho.goods.buyerProblemPlaceholder", "Nobody was there at pickup"),
});

/** The service words (SHO-511: in the member's language). */
const serviceWords = (): HandoverWords => ({
  shopDone: wordInLang("sho.ho.service.shopDone", "Mark complete"),
  shopDoneToast: wordInLang("sho.ho.service.shopDoneToast", "Marked done. The buyer has 48 hours to report a problem."),
  shopDoneBody: wordInLang("sho.ho.service.shopDoneBody", "Only tap this once the work is finished. The buyer has 48 hours to report a problem; then you're paid."),
  shopMarkedWait: wordInLang("sho.ho.service.shopMarkedWait", "You marked it done. You're paid 48 hours after that unless the buyer reports a problem."),
  shopOpenWait: wordInLang("sho.ho.service.shopOpenWait", "Tap \"Mark complete\" when the work is finished. The buyer confirms, or it confirms itself 48 hours after your tap unless they report a problem."),
  buyerShopSaysDone: ` ${wordInLang("sho.ho.service.buyerShopSaysDone", "The shop says the work is done. If something's wrong, tell us within 48 hours.")}`,
  buyerGotIt: wordInLang("sho.ho.service.buyerGotIt", "It's done"),
  buyerGotItBody: wordInLang("sho.ho.service.buyerGotItBody", "The shop is paid now and the order is final. Only tap this once the work is finished."),
  buyerProblem: wordInLang("sho.ho.service.buyerProblem", "Something's wrong"),
  buyerProblemPlaceholder: wordInLang("sho.ho.service.buyerProblemPlaceholder", "The work wasn't done"),
});

export function handoverWords(order: Pick<ShopOrder, "shop_order_lines">): HandoverWords {
  return isServiceOrder(order) ? serviceWords() : goodsWords();
}
