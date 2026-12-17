/**
 * Order from a shop (Shops M1; docs/specs/local-shops-prep.md L17-L22, L37/F1,
 * L41 + O2). Shown on a shop's page to everyone but its owner, while the shop
 * sells and is not paused.
 *
 * The buyer picks quantities of the live items, a ready date (closed weekdays,
 * full days and days before the longest lead time are greyed out, the same
 * rules shops_request_order applies), reads the shop's cancel rule BEFORE
 * paying, and is sent to Stripe's page, where the card is HELD, not charged.
 * The shop has 24 hours to accept; only then is the card charged.
 *
 * Delivery (20261106180902): when the shop delivers, the buyer picks pickup or
 * delivery and types the drop-off address; shop-checkout geocodes it, the SQL
 * refuses one past the shop's radius and adds the shop's fee.
 *
 * Helpr delivery (slice 3; shop-checkout 'helpr_quote', 20261106223244): when the shop offers it, the buyer can
 * have a Helpr deliver instead. The price ($6 + $1.50 a road mile from the shop) is looked up on the server for
 * the typed address BEFORE the order; the order sends that price and the server refuses it if it moved.
 *
 * The server re-checks every rule (shops_request_order): nothing here is the
 * protection. Styling is today's shared components only (no visual pass yet).
 */
import { useId, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DatePickerField } from "@/components/DatePickerField";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { fetchShopItems, formatItemPrice, hasNothingToDeliver } from "@/lib/shops/items";
import { fetchItemOptions } from "@/lib/shops/variants";
import { deliveryAddressProblem, fetchDeliveryOffer, fetchHelprDeliveryQuote, shopHelprDeliveryWords, type HelprQuote } from "@/lib/shops/delivery";
import {
  buyerFeeCents,
  cancelPolicyText,
  ORDER_HOLD_TEXT,
  earliestReadyDate,
  fetchOrderTerms,
  firstOpenReadyDate,
  formatCents,
  readyDateProblem,
  withClosedForToday,
  requestOrder,
  fetchMyOrderStatus,
  SHOP_SERVICE_FEE_INCLUDED,
} from "@/lib/shops/orders";
import { isLouisianaZip } from "@/lib/shipping/policy";
import type { ShopHour } from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { getLang, t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import "@/lib/i18n/enShopOrders";
import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import { ShopsNotice } from "./shopsUi";
import ShopMyStrikes from "./ShopMyStrikes";
import { fetchMyShopStrikes, SHOP_STRIKE_LIMIT } from "@/lib/shops/strikes";
import { fetchHandoverMode } from "@/lib/shops/handover";
import { useShopsPausedForMe } from "./ShopEditNotices";
import { HandoverModeNote } from "./ShopHandoverModePicker";
import ShopOrderOptions, { QuantityStepper } from "./ShopOrderOptions";
import { chosenLines, isItemKey, markShopCartSent, MAX_PER_LINE, maxFor, orderableItems, preorderMax, useHasShopCart, useShopCart } from "./shopCart";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { fetchItemPreorders, preorderLabel, requestPreorder } from "@/lib/shops/preorders";
import { fetchHandoverMode } from "@/lib/shops/handover";
import { PreorderChargeBox } from "./ShopPreorderBits";
import { orderMissingLine, refundTimeLine } from "./shopOrderSheetWords";

const NOTE_MAX = 500;
// SHO-186: the order card wears the page's card look (ShopCard: shadow-sm, the same heading), in every state.
const SHEET_CARD = "rounded-2xl border border-border bg-card p-4 shadow-sm";
const SHEET_HEAD = "font-sans text-base font-bold not-italic text-foreground";
// SHO-205: at 1440 the form keeps a readable width instead of stretching across the page column.
const SHEET_WIDTH = "lg:max-w-2xl";
// SHO-198: after the phone payment page closes, read the order every 1.5 s for up to 15 s (11 reads).
const AFTER_PAY_EVERY_MS = 1500;
const AFTER_PAY_READS = 11;
// SHO-216: the order section's heading matches the page's other section heads (ShopCard, Items): 16px bold.
const SHEET_HEAD = "font-sans text-base font-bold not-italic text-foreground";

/**
 * SHO-192 (12-03 review): the hint a stock, closed-today or delivery-distance refusal carries, in the member's language.
 * Only these known sentences: any other hint (or one reworded on the server) shows nothing extra, so no English-only
 * or database wording reaches the toast. The shapes are the SQL's (shops_request_order, 20261118055433).
 */
function orderRefusalDetail(err: unknown): string | null {
  const e = err as { message?: unknown; hint?: unknown } | null;
  const hint = typeof e?.hint === "string" ? e.hint.trim() : "";
  if (!hint) return null;
  const left = /^Only (\d+) of "(.+)" left\.$/.exec(hint);
  if (e?.message === "out_of_stock" && left) return tr("shb.ord.hintOnlyLeft", { n: left[1], item: left[2] });
  if (e?.message === "ready_date_too_soon" && hint === "The shop has closed for today. Pick another day.") return tr("shb.ord.hintClosedToday");
  const radius = /^This shop delivers within (\d+) miles\. Choose pickup\.$/.exec(hint);
  if (e?.message === "delivery_too_far" && radius) return tr("shb.ord.hintShopRadius", { n: radius[1] });
  if (e?.message === "delivery_too_far" && hint === "A Helpr delivers within 50 miles of the shop. Choose pickup.") return tr("shb.ord.hintHelprRadius");
  return null;
}

/**
 * SHO-155 (deep audit 12-03): the anchor the Review order bar watches and scrolls to wraps EVERY state of the sheet
 * (loading, error, no open days, ready). The id sat only on the ready <section>, so on a first visit (sheet still
 * loading when the bar mounted) the bar's observer never attached and the bar covered the note box and hold terms
 * again (S2-028), and in the error / no-open-days states its tap scrolled nowhere.
 */
export default function ShopOrderSheet(props: { shopId: string; /** The shop's hours (Q2793: today greys out after closing). */ hours?: readonly ShopHour[]; /** Q3-47 (V-449): the shop's area, for the pickup box. */ areaLabel?: string | null }) {
  return (
    <div id="shop-order-sheet" className="scroll-mt-20 empty:hidden">
      <ShopOrderSheetBody {...props} />
    </div>
  );
}

function ShopOrderSheetBody({ shopId, hours, areaLabel }: { shopId: string; hours?: readonly ShopHour[]; areaLabel?: string | null }) {
  // SHO-197: re-draws when the member switches language; the words come from tr().
  useLanguage();
  // The first-time account setup fee shop-checkout adds (20261105181603 B; Declutter's BuyerTotal reads the same hook).
  const setupFeeOwed = useFirstPayoutFeeCents();
  const setupFeeKnown = useFirstPayoutFeeKnown();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // One heading id per instance (A0-L1), for whichever state is showing.
  const headId = useId();
  // SHO-420: at the strike limit Shops is paused for the member; the sheet says so and offers nothing to fill in
  // (the server still refuses shop_strikes_blocked on its own).
  const struck = useShopsPausedForMe();
  const items = useQuery({ queryKey: ["shops", "items", shopId], queryFn: () => fetchShopItems(shopId), enabled: !!shopId });
  const terms = useQuery({ queryKey: ["shops", "order-terms", shopId], queryFn: () => fetchOrderTerms(shopId), enabled: !!shopId });
  // SHO-074 (12-15): the shop's handover rule as HandoverModeNote read it (the same query), sent with the terms so a
  // switch to "left out" after the buyer read "in person" is refused before any payment page (terms_changed).
  const shownHandover = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId), enabled: !!shopId });
  // Items with option lists (variants): their combinations, prices and stock.
  const options = useQuery({ queryKey: ["shops", "item-options", shopId], queryFn: () => fetchItemOptions(shopId), enabled: !!shopId });
  // Preorders (20261108184654): ordered one item at a time, paid in full now, ready on the shop's ready-by date.
  const preorders = useQuery({ queryKey: ["shops", "item-preorders", shopId], queryFn: () => fetchItemPreorders(shopId), enabled: !!shopId });
  // S026: the page's one order (ShopCartProvider), shared with the item sheet and the Review order bar.
  const { qty, setQty } = useShopCart();
  // SHO-164: on the shop page (one shared order) items are added from the cards above, so this form lists only the
  // chosen lines; it is not a second, competing list of every item at 0.
  const sharesOrder = useHasShopCart();
  const [readyDate, setReadyDate] = useState("");
  const [note, setNote] = useState("");
  const [opening, setOpening] = useState(false);
  // H8 (b): where an at-home carpet or furniture cleaning is done (taxed there).
  const [svc, setSvc] = useState({ line1: "", city: "", postal_code: "" });
  // Delivery: the shop's offer (its own query; a failed read just offers pickup), the buyer's choice and address.
  const offer = useQuery({ queryKey: ["shops", "delivery-offer", shopId], queryFn: () => fetchDeliveryOffer(shopId), enabled: !!shopId });
  // SHO-218: the pickup box (HandoverModeNote) and the strikes notice read these; the sheet waits for them too, so
  // nothing pops in and pushes the form under the buyer's finger. Same keys as those components (one read each).
  const handover = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId), enabled: !!shopId });
  // SHO-209: same key and options as ShopMyStrikes. At the limit the server refuses (shop_strikes_blocked), so the
  // button says so before the buyer fills the sheet in. Not waited on: a side note, and a failed read never blocks.
  const strikes = useQuery({ queryKey: ["shops", "my-strikes"], queryFn: fetchMyShopStrikes, staleTime: 60_000, retry: false });
  const [wantsDelivery, setWantsDelivery] = useState(false);
  const [addr, setAddr] = useState({ line1: "", line2: "", city: "", postal_code: "" });
  // Helpr delivery: the buyer's choice and the server's price for ONE address (a changed address needs a new price).
  const [wantsHelpr, setWantsHelpr] = useState(false);
  const [quote, setQuote] = useState<{ for: string; q: HelprQuote } | null>(null);
  const [quoting, setQuoting] = useState(false);

  const orderable = useMemo(
    // A closed or full preorder can't be ordered (its card says so). Digital downloads are bought on their own
    // (ShopDigitalBuy), never in a dated order.
    () => orderableItems(items.data, preorders.data),
    [items.data, preorders.data],
  );
  const chosen = chosenLines(orderable, options.data, qty);
  const chosenIds = new Set(chosen.map((l) => l.item.id));
  const listed = sharesOrder ? orderable.filter((i) => chosenIds.has(i.id)) : orderable;
  // A preorder is ordered on its own: one item, no day to pick, pickup only (v1).
  const preorder = chosen.length === 1 ? preorders.data?.get(chosen[0].item.id) ?? null : null;
  const preorderChosen = chosen.some((l) => preorders.data?.has(l.item.id));
  const orderablePreorders = orderable.filter((i) => preorders.data?.has(i.id)).length;
  const leadDays = chosen.reduce((m, l) => Math.max(m, l.item.lead_time_days), 0);
  const itemsCents = chosen.reduce((sum, l) => sum + l.unit * l.n, 0);
  const t = terms.data ? withClosedForToday(terms.data, hours) : undefined;
  const dateProblem = t && readyDate ? readyDateProblem(readyDate, t, leadDays) : null;
  const firstDate = t ? firstOpenReadyDate(t, leadDays) : null;

  if (items.isLoading || terms.isLoading || options.isLoading || preorders.isLoading || offer.isLoading || handover.isLoading) {
    return (
      <section className={`space-y-3 ${SHEET_CARD} ${SHEET_WIDTH}`} aria-labelledby={headId} role="status" aria-label={tr("sho.sheet.loading")}>
        {/* V-452 (audit 12-16): the order heading is a section heading like About and Items, and the hold line is readable. */}
        <h2 id={headId} className={SHEET_HEAD}>{tr("sho.sheet.yourOrder")}</h2>
        {/* SHO-218: the sheet's rough shape (lines, day, totals), not one short block everything jumps below. */}
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-28 w-full rounded-xl" />
      </section>
    );
  }
  if (terms.isError || !t || options.isError || preorders.isError) {
    return (
      <section className={`space-y-2 ${SHEET_CARD} ${SHEET_WIDTH}`} aria-labelledby={headId}>
        <h2 id={headId} className={SHEET_HEAD}>{tr("sho.sheet.yourOrder")}</h2>
        <div role="alert" className="space-y-2">
          <p className="text-ds-13">{shopsErrorMessage(terms.error ?? options.error ?? preorders.error)}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => { void terms.refetch(); void options.refetch(); void preorders.refetch(); }} disabled={terms.isFetching || options.isFetching || preorders.isFetching}>
            {tr("sho.tryAgain")}
          </Button>
        </div>
      </section>
    );
  }
  if (orderable.length === 0) return null;
  if (t.open_weekdays.length === 0) {
    return (
      <ShopsNotice title={tr("sho.sheet.noDaysTitle")}>
        <p>{tr("sho.sheet.noDaysBody")}</p>
      </ShopsNotice>
    );
  }

  const policy = cancelPolicyText(t.cancel_policy, t.ready_tap_cancel);
  const feeCents = itemsCents > 0 ? buyerFeeCents(itemsCents) : 0;
  const setupFeeCents = itemsCents > 0 ? setupFeeOwed : 0;
  const atHome = chosen.some((l) => l.item.at_buyer === true);
  // One address per calculation: an at-home cleaning is ordered on its own (the server refuses a mix too).
  const atHomeMixed = atHome && chosen.length > 1;
  const svcOk = svc.line1.trim().length >= 3 && svc.city.trim().length >= 2 && /^[0-9]{5}$/.test(svc.postal_code.trim()) && isLouisianaZip(svc.postal_code);
  // Restack (l106 + delivery): work done at the buyer's place has nothing to deliver (the server refuses it too).
  // SHO-355: neither does a haircut, a lesson or lawn care (any service that hands nothing back).
  const noDelivery = chosen.some((l) => hasNothingToDeliver(l.item));
  const delivers = offer.data?.delivers === true && !noDelivery && !preorderChosen;
  // SHO-093: only while the shop's pickup address is on the map too (shop_set_order_helpr_delivery refuses it otherwise).
  const helprOffered = offer.data?.helpr_delivery === true && offer.data.helpr_ready !== false && !noDelivery && !preorderChosen;
  const delivering = delivers && wantsDelivery;
  const helpring = helprOffered && wantsHelpr;
  const deliveryCents = delivering ? offer.data?.fee_cents ?? 0 : 0;
  const addrProblem = delivering || helpring ? deliveryAddressProblem(addr) : null;
  const dropoff = { line1: addr.line1.trim(), ...(addr.line2.trim() ? { line2: addr.line2.trim() } : {}), city: addr.city.trim(), postal_code: addr.postal_code.trim() };
  const addrKey = JSON.stringify(dropoff);
  // The price shown is the price sent: only a quote for the address as typed now counts.
  const helprCents = helpring && quote && quote.for === addrKey ? quote.q.delivery_cents : null;
  // Launch pass 1: "pick it up" only when the buyer picks it up (a service is done by the shop; a delivery comes to them).
  // SHO-196: the same test as isServiceOrder, for the lines about to be ordered.
  const service = chosen.some((l) => l.item.kind === "service" || l.item.at_buyer === true);
  // SHO-072: a rental is handed over in person too (the server moves a porch order with one to in person).
  const rental = chosen.some((l) => l.item.kind === "rental");
  const dayPlaceholder = service ? tr("sho.sheet.dayService")
    : delivering || helpring ? tr("sho.sheet.dayDelivery") : tr("sho.sheet.dayPickup");
  // SHO-209: at the strike limit, the day Shops opens again (the soonest strike that brings the count under the limit).
  const strikeRows = strikes.data ?? [];
  const strikeBlocked = strikeRows.length >= SHOP_STRIKE_LIMIT;
  const opensAgain = strikeBlocked ? strikeRows[strikeRows.length - SHOP_STRIKE_LIMIT]?.expires_at ?? null : null;
  const canSend = strikeBlocked ? false : preorder
    ? note.length <= NOTE_MAX && !opening
    : !preorderChosen && chosen.length > 0 && !!readyDate && dateProblem === null && note.length <= NOTE_MAX && !opening && addrProblem === null
      && (!atHome || (svcOk && !atHomeMixed)) && (!helpring || helprCents !== null);
  // SHO-195: the refund cutoff for the day picked. SHO-200: why the button below can't be tapped yet.
  const refundLine = preorder || dateProblem !== null ? null : refundTimeLine(t, readyDate);
  const missing = opening ? null : strikeBlocked ? tr("sho.need.strikes", { date: opensAgain ? new Date(opensAgain).toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { month: "short", day: "numeric" }) : "" }) : orderMissingLine({
    preorder: !!preorder, preorderMixed: !preorder && preorderChosen, items: chosen.length, service, anyOpenDay: firstDate !== null, readyDate, dateProblem,
    atHome, atHomeMixed, workAddressOk: svcOk, addressProblem: addrProblem, needsHelprPrice: helpring && helprCents === null,
    noteTooLong: note.length > NOTE_MAX,
  });
  const choose = (how: "pickup" | "shop" | "helpr") => {
    setWantsDelivery(how === "shop");
    setWantsHelpr(how === "helpr");
  };
  const lookUpHelprPrice = async () => {
    setQuoting(true);
    try {
      const q = await fetchHelprDeliveryQuote(shopId, dropoff);
      setQuote({ for: addrKey, q });
    } catch (err) {
      toast.error(shopsErrorMessage(err));
    } finally {
      setQuoting(false);
    }
  };

  // SHO-198 (12-03): on the phone app, the payment page closing is not proof of payment (Done without paying closes it
  // too). Read the order every 1.5 s for up to 15 s (the webhook marks it held after paying, and a cold start can take
  // several seconds): paid goes to My orders with the "Order sent" words; still unpaid stays here with the cart. We
  // can't know it wasn't paid, so the words never say "nothing was charged" (Q2-02 review). Unknown: My orders, as before.
  const afterPaymentPage = async (orderId: string | null, sentFlag: string) => {
    let status: string | null = null;
    if (orderId) {
      try {
        for (let i = 0; i < AFTER_PAY_READS; i++) {
          status = await fetchMyOrderStatus(orderId);
          if ((status && status !== "awaiting_hold") || i === AFTER_PAY_READS - 1) break;
          await new Promise((r) => window.setTimeout(r, AFTER_PAY_EVERY_MS));
        }
      } catch (readErr) {
        console.warn("[shops] could not read the order after the payment page", readErr);
        status = null;
      }
    }
    setOpening(false);
    void qc.invalidateQueries({ queryKey: ["shops", "my-orders"] });
    if (orderId && (status === "awaiting_hold" || status === "superseded")) {
      toast(tr("shb.ord.leftPaymentUnsure"));
      return;
    }
    navigate(orderId && status ? `/shops/orders?sent=${sentFlag}` : "/shops/orders");
  };

  const send = async () => {
    setOpening(true);
    let orderId: string | null = null;
    try {
      const url = preorder ? await requestPreorder({
        shopId, itemId: preorder.item_id, quantity: chosen[0].n, readyBy: preorder.ready_by, note,
        terms: { cancel_policy: t.cancel_policy, ready_tap_cancel: t.ready_tap_cancel },
        onOrderId: (id) => { orderId = id; },
      }) : await requestOrder({
        shopId,
        lines: chosen.map((l) => (l.variantId ? { item_id: l.item.id, variant_id: l.variantId, quantity: l.n } : { item_id: l.item.id, quantity: l.n })),
        readyDate,
        note,
        // The cancel terms shown above: shop-checkout refuses (terms_changed) if the shop changed them since.
        terms: { cancel_policy: t.cancel_policy, ready_tap_cancel: t.ready_tap_cancel, handover_mode: shownHandover.data },
        ...(atHome ? { serviceAddress: { line1: svc.line1.trim(), city: svc.city.trim(), postal_code: svc.postal_code.trim() } } : {}),
        // SHO-214: the shop's fee the buyer saw goes with it; shop-checkout refuses (delivery_rate_changed) if it moved.
        ...(delivering
          ? { delivery: dropoff, shopDeliveryCents: deliveryCents }
          : {}),
        ...(helpring && helprCents !== null ? { delivery: dropoff, helprCents } : {}),
        onOrderId: (id) => { orderId = id; },
      });
      // SHO-212: My orders' "order sent" return clears this shop's saved order.
      markShopCartSent(shopId);
      await openExternalUrl(url, () => {
        void afterPaymentPage(orderId, preorder ? "preorder" : "1");
      });
    } catch (err) {
      // terms_changed included: the toast says so and the terms above reload before the buyer pays.
      // SHO-192: two codes whose copy speaks to a shop owner get the buyer's words here.
      const why = (err as { message?: unknown } | null)?.message;
      const said = why === "shop_not_selling" ? tr("shb.ord.shopNotSelling")
        : why === "under_18" ? shopsErrorMessage({ message: "under_18_to_order" }) : shopsErrorMessage(err);
      // SHO-192 (12-03 review): the server's detail (how many are left, closed for today, how far it delivers) after it.
      // One line, no description: a toast title with a description is a label (toastCopy.test.ts), and these are sentences.
      const detailMessage = orderRefusalDetail(err);
      toast.error(detailMessage ? `${said} ${detailMessage}` : said);
      // delivery_rate_changed: the old Helpr price is gone; the buyer looks it up again before sending.
      if ((err as { message?: unknown } | null)?.message === "delivery_rate_changed") {
        setQuote(null);
        // SHO-214: a shop that changed its own delivery fee: the button and the total show the new one.
        void qc.invalidateQueries({ queryKey: ["shops", "delivery-offer", shopId] });
      }
      // SHO-192: the note filter's refusal puts the buyer back in the note, with what they typed kept.
      if ((err as { code?: unknown } | null)?.code === "23514") document.getElementById("shop-order-note")?.focus();
      setOpening(false);
      void qc.invalidateQueries({ queryKey: ["shops", "order-terms", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "item-preorders", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "handover-mode", shopId] });
      // SHO-371: a stock refusal means the counts on screen are old; read the items and their options again.
      void qc.invalidateQueries({ queryKey: ["shops", "items", shopId] });
      void qc.invalidateQueries({ queryKey: ["shops", "item-options", shopId] });
    }
  };

  return (
    <section className={`space-y-4 ${SHEET_CARD} ${SHEET_WIDTH}`} aria-labelledby={headId} data-testid="shop-order-sheet-card">
      <div className="space-y-1">
        <h2 id={headId} className={SHEET_HEAD}>{tr("sho.sheet.yourOrder")}</h2>
        {/* SHO-382: a shop whose only orderable items are preorders never promises a card hold (a preorder is paid
            in full); a mix says so beside the hold line. */}
        {preorder ? <p className="text-ds-14 text-foreground">{tr("sho.sheet.preorderNow")}</p>
          : orderablePreorders === orderable.length ? <p className="text-ds-14 text-foreground" data-order-sheet-all-preorders="">{tr("sho.sheet.allPreorders")}</p> : (
          <p className="text-ds-14 text-foreground" data-testid="shop-order-hold-text">
            {shopWords(ORDER_HOLD_TEXT)}
            {orderablePreorders > 0 && <> {tr("sho.sheet.somePreorders")}</>}
          </p>
        )}
      </div>
      {/* Q2110: a buyer with Shops strikes sees them here, and at the strike limit the day Shops opens again. */}
      <ShopMyStrikes />
      {struck ? null : (<>

      {sharesOrder && chosen.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground" data-testid="shop-order-empty">{tr("sho.sheet.tapAnItem")}</p>
      ) : (<>
      <ul className="space-y-3">
        {listed.map((i) => {
          const opts = options.data?.get(i.id);
          if (opts) {
            return (
              <ShopOrderOptions key={i.id} item={i} options={opts} qty={qty} maxPerLine={MAX_PER_LINE}
                // SHO-204: like a plain item (and the item sheet), an item with options can't join a preorder.
                locked={preorderChosen && !Object.entries(qty).some(([k, n]) => n > 0 && isItemKey(k, i.id))}
                onQty={(key, n) => setQty((q) => ({ ...q, [key]: n }))} />
            );
          }
          const pre = preorders.data?.get(i.id);
          // A preorder is ordered on its own: while one kind is chosen, the other kind's steppers stay at 0.
          const locked = (qty[i.id] ?? 0) === 0 && chosen.length > 0 && (pre ? true : preorderChosen);
          return (
            <li key={i.id} className="flex items-center justify-between gap-3" data-order-item={i.id}>
              <div className="min-w-0">
                <p className="text-ds-13 font-semibold [overflow-wrap:anywhere]">{i.title}</p>
                <p className="text-ds-11 text-muted-foreground">{tr("sho.sheet.each", { price: formatItemPrice(i.price_cents) })}{pre ? ` · ${preorderLabel(pre)}` : ""}</p>
                {locked && <p className="text-ds-11 text-muted-foreground">{pre ? tr("sho.sheet.preorderAlone") : tr("sho.sheet.notWithPreorder")}</p>}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <QuantityStepper label={i.title} max={locked ? 0 : pre ? preorderMax(pre) : maxFor(i)} value={qty[i.id] ?? 0}
                  onChange={(n) => setQty((q) => ({ ...q, [i.id]: n }))} />
                {sharesOrder ? (
                  <InlineTextButton className="tap-44 text-ds-11" onClick={() => setQty((q) => ({ ...q, [i.id]: 0 }))} aria-label={tr("sho.sheet.removeItem", { item: i.title })}>
                    {tr("sho.sheet.remove")}
                  </InlineTextButton>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {delivers || helprOffered ? (
        <div className="space-y-2" data-testid="shop-order-delivery">
          <p className="text-ds-13 font-semibold">{tr("sho.sheet.how")}</p>
          <div className={`grid gap-2 ${delivers && helprOffered ? "grid-cols-3" : "grid-cols-2"}`} role="group" aria-label={tr("sho.sheet.how")}>
            <Button type="button" variant={!wantsDelivery && !wantsHelpr ? "default" : "outline"}
              className={`${!wantsDelivery && !wantsHelpr ? "btn-grad-primary " : ""}h-auto whitespace-normal py-2`}
              aria-pressed={!wantsDelivery && !wantsHelpr} onClick={() => choose("pickup")}>
              {tr("sho.sheet.pickupBtn")}
            </Button>
            {delivers ? (
              <Button type="button" variant={wantsDelivery ? "default" : "outline"}
                className={`${wantsDelivery ? "btn-grad-primary " : ""}h-auto whitespace-normal py-2`}
                aria-pressed={wantsDelivery} onClick={() => choose("shop")}>
                {/* SHO-224: each choice names its cost on the button; the totals keep "Shop delivery" / "Helpr delivery". */}
                {offer.data && offer.data.fee_cents > 0 ? tr("sho.sheet.shopDeliversFor", { price: formatCents(offer.data.fee_cents) }) : tr("sho.sheet.shopDeliversFree")}
              </Button>
            ) : null}
            {helprOffered ? (
              <Button type="button" variant={wantsHelpr ? "default" : "outline"}
                className={`${wantsHelpr ? "btn-grad-primary " : ""}h-auto whitespace-normal py-2`}
                aria-pressed={wantsHelpr} onClick={() => choose("helpr")}>
                {tr("sho.sheet.helprBtn", shopHelprDeliveryWords())}
              </Button>
            ) : null}
          </div>
          {delivering || helpring ? (
            <div className="space-y-2">
              <p className="text-ds-11 text-muted-foreground">
                {helpring
                  ? tr("sho.sheet.helprAbout", shopHelprDeliveryWords())
                  : tr("sho.sheet.shopAbout", { n: offer.data?.radius_miles ?? 0 })}
              </p>
              <div className="space-y-1">
                <Label htmlFor="shop-order-addr1">{tr("sho.sheet.street")}</Label>
                <Input id="shop-order-addr1" autoComplete="address-line1" value={addr.line1} onChange={(e) => setAddr((a) => ({ ...a, line1: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="shop-order-addr2">{tr("sho.sheet.apt")}</Label>
                <Input id="shop-order-addr2" autoComplete="address-line2" value={addr.line2} onChange={(e) => setAddr((a) => ({ ...a, line2: e.target.value }))} />
              </div>
              <div className="grid grid-cols-[1fr_8rem] gap-2">
                <div className="space-y-1">
                  <Label htmlFor="shop-order-city">{tr("sho.sheet.city")}</Label>
                  <Input id="shop-order-city" autoComplete="address-level2" value={addr.city} onChange={(e) => setAddr((a) => ({ ...a, city: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="shop-order-zip">{tr("sho.sheet.zip")}</Label>
                  <Input id="shop-order-zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={addr.postal_code}
                    onChange={(e) => setAddr((a) => ({ ...a, postal_code: e.target.value }))} />
                </div>
              </div>
              {addrProblem && (addr.line1 || addr.city || addr.postal_code) ? (
                <p className="text-ds-11 text-muted-foreground">{addrProblem}</p>
              ) : null}
              {helpring ? (
                <div className="flex items-center justify-between gap-2" data-testid="shop-order-helpr-price">
                  <p className="text-ds-13" aria-live="polite">
                    {helprCents !== null && quote
                      ? tr(quote.q.delivery_miles === 1 ? "sho.sheet.helprPrice1" : "sho.sheet.helprPrice", { price: formatCents(helprCents), n: quote.q.delivery_miles })
                      : tr("sho.sheet.seePriceHelp")}
                  </p>
                  <Button type="button" variant="outline" size="sm" disabled={addrProblem !== null || quoting || helprCents !== null}
                    onClick={() => void lookUpHelprPrice()}>
                    {quoting ? tr("sho.sheet.looking") : tr("sho.sheet.seePrice")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {atHome && (
        <fieldset className="space-y-2" data-testid="shop-order-service-address">
          <legend className="text-ds-13 font-semibold">{tr("sho.sheet.where")}</legend>
          {atHomeMixed && (
            <p className="text-ds-11 text-destructive-ink">{tr("sho.sheet.mixed")}</p>
          )}
          <div className="space-y-1">
            <Label htmlFor="shop-order-svc-line1">{tr("sho.sheet.street")}</Label>
            <Input id="shop-order-svc-line1" autoComplete="address-line1" maxLength={120} value={svc.line1}
              onChange={(e) => setSvc((a) => ({ ...a, line1: e.target.value }))} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="shop-order-svc-city">{tr("sho.sheet.city")}</Label>
              <Input id="shop-order-svc-city" autoComplete="address-level2" maxLength={60} value={svc.city}
                onChange={(e) => setSvc((a) => ({ ...a, city: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="shop-order-svc-zip">{tr("sho.sheet.zipCode")}</Label>
              <Input id="shop-order-svc-zip" autoComplete="postal-code" inputMode="numeric" maxLength={5} value={svc.postal_code}
                onChange={(e) => setSvc((a) => ({ ...a, postal_code: e.target.value }))} />
            </div>
          </div>
          <p className="text-ds-11 text-muted-foreground">{tr("sho.sheet.svcHelp")}</p>
        </fieldset>
      )}

      {preorder ? null : (
      <div className="space-y-1">
        {/* SHO-203: the day is named for what happens on it, now that the choice above it is made. */}
        <Label htmlFor="shop-order-date">{service ? tr("sho.sheet.serviceDay") : delivering || helpring ? tr("sho.sheet.deliveryDay") : tr("sho.sheet.pickupDay")}</Label>
        <DatePickerField
          id="shop-order-date"
          value={readyDate}
          onChange={setReadyDate}
          min={earliestReadyDate(t, leadDays)}
          // SHO-210: the calendar opens on the month of the first day the shop can do it.
          openAt={firstDate ?? undefined}
          isDateDisabled={(iso) => readyDateProblem(iso, t, leadDays) !== null}
          placeholder={firstDate ? dayPlaceholder : tr("sho.sheet.noOpenDays")}
          aria-invalid={dateProblem !== null}
          aria-describedby="shop-order-date-help"
        />
        <p id="shop-order-date-help" className="text-ds-11 text-muted-foreground">
          {dateProblem === "too_soon"
            ? tr("sho.sheet.tooSoon")
            : dateProblem === "closed"
              ? tr("sho.sheet.closedDay")
              : dateProblem === "full"
                ? tr("sho.sheet.dayFull")
                : dateProblem === "too_far"
                  ? tr("sho.sheet.tooFar")
                  : tr("sho.sheet.greyed")}
        </p>
      </div>
      )}

      <div className="space-y-1">
        <Label htmlFor="shop-order-note">{tr("sho.sheet.note")}</Label>
        <Textarea
          id="shop-order-note"
          value={note}
          maxLength={NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          placeholder={service ? tr("sho.sheet.notePhService") : tr("sho.sheet.notePh")}
        />
        <p className="text-ds-11 text-muted-foreground">{tr("shb.ord.noteHint", { n: note.length, max: NOTE_MAX })}</p>
      </div>

      {/* SHO-203: one "What happens next" group: how the handover goes, then the cancel rule. */}
      <div className="space-y-2" data-testid="shop-order-next">
        <p className="text-ds-13 font-semibold">{tr("sho.sheet.next")}</p>
        {delivering || helpring ? null : service ? (
          // SHO-196: a service is done, not picked up or left out.
          <p className="rounded-xl bg-muted/60 p-3 text-ds-11 text-muted-foreground" data-testid="shop-order-service-how">
            {atHome ? tr("sho.sheet.serviceHowHome") : tr("sho.sheet.serviceHow")}
          </p>
        ) : <HandoverModeNote shopId={shopId} areaLabel={areaLabel} inPerson={rental} />}
        {preorder ? <PreorderChargeBox preorder={preorder} /> : (
          <div className="space-y-1 rounded-xl bg-muted/60 p-3" data-testid="shop-order-cancel-policy">
            <p className="text-ds-13 font-semibold">{policy.label}</p>
            {/* SHO-219: before the shop accepts the card is only held, so withdrawing is free under every rule (My orders'
                "Withdraw order", shops_cancel_order_request). until_accept's own words already say so. */}
            <p className="text-ds-11 text-muted-foreground">
              {t.cancel_policy === "until_accept" ? policy.detail : `${tr("sho.sheet.withdrawFree")} ${policy.detail}`}
            </p>
            {refundLine && <p className="text-ds-11 font-semibold" data-testid="shop-order-refund-time">{refundLine}</p>}
          </div>
        )}
      </div>

      {/* SHO-220: with nothing picked there is no total to show; the blocker line under the button says what to do. */}
      {itemsCents > 0 ? (
      <dl className="space-y-1 text-ds-13 lg:ml-auto lg:max-w-sm" data-testid="shop-order-totals">
        <div className="flex justify-between"><dt>{tr("sho.sheet.items")}</dt><dd>{formatCents(itemsCents)}</dd></div>
        {delivering ? <div className="flex justify-between"><dt>{tr("sho.sheet.shopDelivery")}</dt><dd>{deliveryCents > 0 ? formatCents(deliveryCents) : tr("sho.sheet.free")}</dd></div> : null}
        {helpring && helprCents !== null ? <div className="flex justify-between"><dt>{tr("sho.sheet.helpr")}</dt><dd>{formatCents(helprCents)}</dd></div> : null}
        {/* Shops audit 11-08 #8: shop-checkout adds the first-time setup fee as its own line (Declutter's BuyerTotal rule). */}
        {setupFeeCents > 0 ? <div className="flex justify-between"><dt>{tr("sho.sheet.setupFee")}</dt><dd data-testid="shop-order-setup-fee">{formatCents(setupFeeCents)}</dd></div> : null}
        <div className="flex justify-between font-semibold"><dt>{tr("sho.sheet.total")}</dt><dd data-testid="shop-order-total">{formatCents(itemsCents + feeCents + deliveryCents + (helprCents ?? 0) + setupFeeCents)}</dd></div>
        {/* S010 (Shops audit 11-12): no fee row or formula (10-25 rule); the total says in words a service fee is in it. */}
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-fee-words">{`${shopWords(SHOP_SERVICE_FEE_INCLUDED)} ${setupFeeKnown ? tr("sho.sheet.taxAdded") : tr("sho.sheet.taxSetupAdded")}`}</p>
        {/* SHO-506 (owner 12-03 #1 A): Shops opens without gift cards; shop-checkout refuses gift_card_id until SHOP_GIFT_CARDS is on. */}
        <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-no-gift-cards">{tr("sho.sheet.noGiftCards")}</p>
      </dl>
      ) : null}

      <Button type="button" className="btn-grad-primary w-full" disabled={!canSend} aria-describedby={missing ? "shop-order-missing" : undefined} onClick={() => void send()}>
        {opening ? tr("sho.sheet.opening") : preorder ? tr("sho.sheet.payPreorder") : tr("sho.sheet.send")}
      </Button>
      {!preorder && (
        <p className="flex items-center justify-center gap-1.5 text-center text-ds-13 text-muted-foreground" data-testid="shop-order-charged-only-if">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {tr("sho.sheet.chargedOnlyIf")}
        </p>
      )}
      {missing && <p id="shop-order-missing" className="text-center text-ds-11 text-muted-foreground" data-testid="shop-order-missing">{missing}</p>}
      </>)}
      </>)}
    </section>
  );
}
