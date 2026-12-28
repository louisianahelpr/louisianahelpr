/**
 * The words of one Shops order's handover (shops audit 11-08 #3 and #14). A service or work at the buyer's place is
 * "done", never "handed over" or "picked up": the server freezes such an order to the in-person step (no ready photo,
 * no porch photo rule; 20261108200421_shops_services_in_person.sql), so its completion is the shop's "Mark complete", then
 * the buyer's "It's done" or the 48-hour auto-confirm.
 */
import type { ShopOrder } from "./orders";
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/currentLang";
import { louisianaNow } from "./louisianaClock";

const HOUR_MS = 3_600_000;

/** Midnight at the start of a `YYYY-MM-DD` day in Louisiana, as epoch ms (orders.ts louisianaMidnightMs; kept here so
 * this leaf never pulls orders.ts). NaN for a bad date. */
function dayStartMs(iso: string): number {
  const [y, m, d] = iso.split("T")[0].split("-").map(Number);
  for (const offsetH of [6, 5]) {
    const t = Date.UTC(y, m - 1, d, offsetH);
    if (Number.isFinite(t) && louisianaNow(new Date(t)).hhmm === "00:00") return t;
  }
  return Number.NaN;
}

function plusDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("T")[0].split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** SHO-253: left out applies to pickup goods only (a delivery is in person on the server, 20261206172127). */
function leftOut(order: Pick<ShopOrder, "handover_mode"> & Partial<Pick<ShopOrder, "fulfillment" | "shop_order_lines">>): boolean {
  return order.handover_mode === "porch" && (order.fulfillment ?? "pickup") === "pickup"
    && !(order.shop_order_lines && isServiceOrder({ shop_order_lines: order.shop_order_lines }));
}

const locale = () => (getLang() === "es" ? "es-US" : "en-US");

/** "Fri, Dec 5" for a calendar day (no time zone drift). */
export function handoverDay(iso: string): string {
  const [y, m, d] = iso.split("T")[0].split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

/** "Fri, Dec 5 at 3:10 PM" for a moment, in Louisiana time. */
function handoverWhen(ms: number): string {
  const day = new Date(ms).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
  const time = new Date(ms).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
  return getLang() === "es" ? `${day} a las ${time}` : `${day} at ${time}`;
}

/**
 * SHO-304: a deadline in words. One at midnight in Louisiana (every date rule's cutoff) reads "the end of Wed, Dec 3",
 * never "Thu, Dec 4 at 12:00 AM"; any other moment reads as handoverWhen.
 */
export function handoverUntil(ms: number): string {
  if (louisianaNow(new Date(ms)).hhmm === "00:00") {
    const day = new Date(ms - 60_000).toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", timeZone: "America/Chicago" });
    return getLang() === "es" ? `el final del ${day}` : `the end of ${day}`;
  }
  return handoverWhen(ms);
}

/**
 * SHO-270 (Shops audit 12-03): the moment the buyer's 48 hours end and the shop is paid on its own, as
 * shop_handover_sweep counts it: in person 48 hours after the shop's "Handed over"; left out 48 hours after the ready
 * photo, or after the ready day starts if that is later. null while that clock has not started.
 */
export function buyerWindowEndsMs(
  order: Pick<ShopOrder, "handover_mode" | "ready_date"> & Partial<Pick<ShopOrder, "fulfillment" | "shop_order_lines">>,
  h: { ready_at?: string | null; ready_photo_path?: string | null; shop_confirmed_at?: string | null } | null,
): number | null {
  if (leftOut(order)) {
    if (!h?.ready_photo_path || !h.ready_at) return null;
    const start = Math.max(Date.parse(h.ready_at), dayStartMs(order.ready_date));
    return Number.isFinite(start) ? start + 48 * HOUR_MS : null;
  }
  if (!h?.shop_confirmed_at) return null;
  const t = Date.parse(h.shop_confirmed_at);
  return Number.isFinite(t) ? t + 48 * HOUR_MS : null;
}

/** SHO-270: the last day a left-out order's ready photo can come (shop_refund_sweep refunds from the start of ready + 4). */
function porchPhotoLastDay(readyDate: string): string {
  return plusDays(readyDate, 3);
}

/** SMA-18: the last day a preorder can be marked ready (shop_preorder_sweep refunds from the start of ready-by + 8). */
function preorderLastDay(readyBy: string): string {
  return plusDays(readyBy, 7);
}

/**
 * SSH-01: the ready day is over and the shop neither marked the order ready nor handed it over. The buyer's card then says
 * so and leads with "I didn't get it" (which holds the money); a cancel now would pay the shop. Not a preorder (it can be
 * cancelled for everything back until it is ready), nor one a Helpr brings.
 */
export function readyDayMissed(
  order: Pick<ShopOrder, "ready_date"> & Partial<Pick<ShopOrder, "preorder_item_id" | "fulfillment" | "helpr_unfilled_at">>,
  h: { ready_at?: string | null; shop_confirmed_at?: string | null } | null,
  today: string,
): boolean {
  if (order.preorder_item_id || (order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at)) return false;
  return today > order.ready_date.slice(0, 10) && !h?.ready_at && !h?.shop_confirmed_at;
}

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
  order: Pick<ShopOrder, "shop_order_lines" | "handover_mode" | "fulfillment" | "helpr_unfilled_at"> & Partial<Pick<ShopOrder, "ready_date" | "preorder_item_id">>,
  h: { ready_photo_path: string | null; shop_confirmed_at?: string | null } | null,
): string | null {
  if (isServiceOrder(order)) return null;
  const pickup = order.fulfillment !== "shop_delivers" && !(order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at);
  if (!pickup) return null;
  if (order.handover_mode === "porch") {
    if (h?.ready_photo_path) return null;
    // SHO-277: with the dates, "not out yet" is said in days (the shop has all of the ready day).
    // A preorder runs on its own clock (shop_preorder_sweep), so it keeps the plain line.
    if (order.ready_date && !order.preorder_item_id) {
      const day = handoverDay(order.ready_date);
      const last = handoverDay(porchPhotoLastDay(order.ready_date));
      return wordInLang("sho.ho.safetyPorchDates",
        `Not out yet? The shop has all of ${day} to leave it out and post a photo. If there's no photo by the end of ${last}, your card is refunded in full.`,
        { day, last });
    }
    return wordInLang("sho.ho.safetyPorch", "If the shop hasn't posted its ready photo 3 days after the ready day, your card is refunded in full.");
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
  /** SHO-270: the shop's line after its tap, with the moment it is paid on its own. */
  shopMarkedWaitUntil: (when: string) => string;
  /** SHO-270: the buyer's line after the shop's tap, with the moment their 48 hours end. Starts with a space. */
  buyerShopSaysDoneBy: (when: string) => string;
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
  buyerGotItBody: wordInLang("sho.ho.goods.buyerGotItBody", "Only tap this once you have it. If something is wrong, you have 24 hours after to tell us; then the shop is paid."),
  buyerProblem: wordInLang("sho.ho.goods.buyerProblem", "I didn't get it"),
  buyerProblemPlaceholder: wordInLang("sho.ho.goods.buyerProblemPlaceholder", "Nobody was there at pickup"),
  shopMarkedWaitUntil: (when) => wordInLang("sho.ho.goods.shopMarkedWaitUntil",
    `You marked it handed over. You're paid ${when} unless the buyer reports a problem (sooner if they tap "I got it").`, { when }),
  buyerShopSaysDoneBy: (when) => ` ${wordInLang("sho.ho.goods.buyerShopSaysDoneBy",
    `The shop says you have it. If you don't, or something is wrong with it, tell us by ${when}. After that the shop is paid.`, { when })}`,
});

/** SHO-280 (Shops audit 12-03): a delivered order is "Delivered", never "Handed over" or "Nobody was there at pickup". */
const deliveryWords = (): HandoverWords => ({
  shopDone: wordInLang("sho.ho.delivery.shopDone", "Delivered"),
  shopDoneToast: wordInLang("sho.ho.delivery.shopDoneToast", "Marked delivered. The buyer has 48 hours to report a problem."),
  shopDoneBody: wordInLang("sho.ho.delivery.shopDoneBody", "Only tap this once the buyer has the order. They have 48 hours to report a problem; then you're paid."),
  shopMarkedWait: wordInLang("sho.ho.delivery.shopMarkedWait", "You marked it delivered. You're paid 48 hours after that unless the buyer reports a problem."),
  shopOpenWait: wordInLang("sho.ho.delivery.shopOpenWait", "The buyer taps \"I got it\", or you tap \"Delivered\" once they have it. Until one of you does, the money stays held."),
  buyerShopSaysDone: ` ${wordInLang("sho.ho.delivery.buyerShopSaysDone", "The shop says it was delivered. If you didn't get it, tell us within 48 hours.")}`,
  buyerGotIt: wordInLang("sho.ho.goods.buyerGotIt", "I got it"),
  buyerGotItBody: wordInLang("sho.ho.goods.buyerGotItBody", "Only tap this once you have it. If something is wrong, you have 24 hours after to tell us; then the shop is paid."),
  buyerProblem: wordInLang("sho.ho.goods.buyerProblem", "I didn't get it"),
  buyerProblemPlaceholder: wordInLang("sho.ho.delivery.buyerProblemPlaceholder", "It never came"),
  shopMarkedWaitUntil: (when) => wordInLang("sho.ho.delivery.shopMarkedWaitUntil",
    `You marked it delivered. You're paid ${when} unless the buyer reports a problem (sooner if they tap "I got it").`, { when }),
  buyerShopSaysDoneBy: (when) => ` ${wordInLang("sho.ho.delivery.buyerShopSaysDoneBy",
    `The shop says it was delivered. If you don't have it, or something is wrong with it, tell us by ${when}. After that the shop is paid.`, { when })}`,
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
  buyerGotItBody: wordInLang("sho.ho.service.buyerGotItBody", "Only tap this once the work is finished. If something is wrong, you have 24 hours after to tell us; then the shop is paid."),
  buyerProblem: wordInLang("sho.ho.service.buyerProblem", "Something's wrong"),
  buyerProblemPlaceholder: wordInLang("sho.ho.service.buyerProblemPlaceholder", "The work wasn't done"),
  shopMarkedWaitUntil: (when) => wordInLang("sho.ho.service.shopMarkedWaitUntil",
    `You marked it done. You're paid ${when} unless the buyer reports a problem (sooner if they tap "It's done").`, { when }),
  buyerShopSaysDoneBy: (when) => ` ${wordInLang("sho.ho.service.buyerShopSaysDoneBy",
    `The shop says the work is done. If something's wrong, tap "Something's wrong" by ${when}. After that the shop is paid.`, { when })}`,
});

/** A delivery by the shop, or by a Helpr who took it (an unfilled Helpr delivery became a pickup). */
export function isDeliveryOrder(order: Partial<Pick<ShopOrder, "fulfillment" | "helpr_unfilled_at">>): boolean {
  return order.fulfillment === "shop_delivers" || (order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at);
}

export function handoverWords(order: Pick<ShopOrder, "shop_order_lines"> & Partial<Pick<ShopOrder, "fulfillment" | "helpr_unfilled_at">>): HandoverWords {
  if (isServiceOrder(order)) return serviceWords();
  return isDeliveryOrder(order) ? deliveryWords() : goodsWords();
}

/**
 * The shop's wait line under its buttons (SHO-270, SHO-271, SHO-272/SHO-280): always the words that match the buttons
 * it can see, with the payday as a date once the clock runs.
 */
export function shopWaitLine(
  order: Pick<ShopOrder, "shop_order_lines" | "handover_mode" | "fulfillment" | "helpr_unfilled_at" | "ready_date"> & Partial<Pick<ShopOrder, "preorder_item_id">>,
  h: { ready_at?: string | null; ready_photo_path?: string | null; shop_confirmed_at?: string | null } | null,
  today: string,
): string {
  const w = handoverWords(order);
  const ends = buyerWindowEndsMs(order, h);
  const service = isServiceOrder(order);
  // A Helpr delivery has no shop tap: the Helpr's drop-off ends it.
  if (!service && order.fulfillment === "helpr_delivers" && !order.helpr_unfilled_at) {
    return wordInLang("sho.ho.helprWait", "A Helpr picks it up from you and delivers it. You're paid once the buyer has it.");
  }
  // SMA-18: a preorder past its date is refunded 7 days later unless it is marked ready; "the money stays held" is not true.
  if (order.preorder_item_id && today > order.ready_date && !h?.ready_at && !h?.shop_confirmed_at) {
    const vars = { day: handoverDay(order.ready_date), last: handoverDay(preorderLastDay(order.ready_date)) };
    return wordInLang("sho.ho.latePreorder",
      `This preorder was due ${vars.day}. Mark it ready by the end of ${vars.last}, or the buyer is refunded in full and the card processing cost comes out of your next payout.`, vars);
  }
  if (leftOut(order)) {
    if (ends !== null) {
      const when = handoverWhen(ends);
      return wordInLang("sho.ho.porchWaitAfter", `Your photo is in. You're paid ${when} unless the buyer reports a problem (sooner if they tap "I got it").`, { when });
    }
    if (order.preorder_item_id) return wordInLang("sho.ho.porchWait", "The buyer taps \"I got it\". With your photo in, you're paid 48 hours after the photo (or after the ready day starts, if that is later) unless the buyer reports a problem.");
    const last = handoverDay(porchPhotoLastDay(order.ready_date));
    return wordInLang("sho.ho.porchWaitBefore",
      `Leave it out and take the photo on the ready day. With no photo by the end of ${last}, the buyer is refunded in full and it counts as a Shops strike.`,
      { last });
  }
  if (h?.shop_confirmed_at) return ends !== null ? w.shopMarkedWaitUntil(handoverWhen(ends)) : w.shopMarkedWait;
  // SHO-271: before the ready date there is no "Handed over" button yet, so the line says when it comes.
  if (!service && today < order.ready_date) {
    const date = handoverDay(order.ready_date);
    return isDeliveryOrder(order)
      ? wordInLang("sho.ho.delivery.shopOpenWaitEarly", `The buyer taps "I got it" when they have it. You can tap "Delivered" from ${date}.`, { date })
      : wordInLang("sho.ho.goods.shopOpenWaitEarly", `The buyer taps "I got it" when they have it. You can tap "Handed over" from ${date}.`, { date });
  }
  return w.shopOpenWait;
}

/** SHO-270: the buyer's line once the clock runs (the shop's tap, or a left-out order's photo), with the date. */
export function buyerClockLine(
  order: Pick<ShopOrder, "shop_order_lines" | "handover_mode" | "fulfillment" | "helpr_unfilled_at" | "ready_date">,
  h: { ready_at?: string | null; ready_photo_path?: string | null; shop_confirmed_at?: string | null } | null,
): string {
  const ends = buyerWindowEndsMs(order, h);
  const w = handoverWords(order);
  if (leftOut(order)) {
    if (ends === null) return "";
    const when = handoverWhen(ends);
    return ` ${wordInLang("sho.ho.porchBuyerBy", `It's out. If you didn't get it, or something is wrong with it, tell us by ${when}. After that the shop is paid.`, { when })}`;
  }
  if (!h?.shop_confirmed_at) return "";
  return ends !== null ? w.buyerShopSaysDoneBy(handoverWhen(ends)) : w.buyerShopSaysDone;
}
