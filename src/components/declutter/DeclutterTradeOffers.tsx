/**
 * Declutter trades (owner 10-31), slice 3: the trade cards, both sides.
 *  - TradeOffersSection side="seller" (Selling, with the offers to answer): each open trade offer, the buyer's item
 *    offered for the seller's, with Accept / Decline (declutter_respond_swap). Accepting holds both items; each side
 *    then picks up the other's item from the cart, free.
 *  - TradeOffersSection side="buyer" (Buying): each trade offer from the last 7 days and what became of it, with
 *    Take it back while it is open.
 * Nothing is charged on any of these screens: an item-for-item trade moves no money. Before 20261106163703 is on the
 * server the read is empty and nothing shows.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeftRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { sellerErrorMessage } from "@/lib/declutter/sellerErrors";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { FallbackImg } from "./FallbackImg";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { useMyTrades } from "./useMyTrades";
import { itemPriceLabel, milesBetween, milesLabel } from "@/lib/declutter/distance";
import { photoPublicUrl } from "@/lib/declutter/api";
import { squarePhotoUrl } from "@/lib/declutter/photoSizes";
import { CONDITION_LABEL } from "@/lib/declutter/conditionLabels";
import type { MsgKey } from "@/lib/i18n/en";
import { deadlineWords, orderWhen } from "@/lib/declutter/timeLeft";
import { respondSwap, tradeStatusWords, type MyTrade, type SwapAction } from "@/lib/declutter/trades";
import { tradeBucket, underChip } from "@/lib/declutter/buyingBucket";
import type { OrderBucket } from "./OrderSteps";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSellTabs";
import "@/lib/i18n/enDeclutter"; // FTUD-164: decl.cond.* for the offered item's condition


/** Selling's "To answer" chip counts the open trade offers too (the same read and key the section uses). */
export function useTradeOffersToAnswer(userId: string | null): number {
  // DEC-105: a trade past its answer-by time has no buttons (TradeCard), so it is not counted as waiting either.
  const now = Date.now();
  return (useMyTrades("seller", userId).data ?? []).filter((t) => t.status === "open" && new Date(t.respond_by).getTime() > now).length;
}

/** F360c: the cart checkout holding this trade's item, scrolled to and focused; false when it is not on this page. */
function goToTradeCheckout(itemId: string | null | undefined): boolean {
  if (!itemId) return false;
  const box = document.querySelector<HTMLElement>(`[data-cart-item="${CSS.escape(itemId)}"]`)?.closest<HTMLElement>("[data-checkout-seller]");
  if (!box) return false;
  box.scrollIntoView?.({ behavior: "smooth", block: "start" });
  box.setAttribute("tabindex", "-1");
  box.focus({ preventScroll: true });
  return true;
}

type TradeItem = NonNullable<MyTrade["offered"]>;

/**
 * FTUD-164: what the seller needs to judge an offered item: its first photo, its condition and how far it is from the
 * seller's own item (where both pickups start). Each part shows only when the read brought it.
 */
function offeredFacts(get: TradeItem, give: MyTrade["item"]): { photo: string | null; line: string } {
  const first = [...(get.photos ?? [])].sort((a, b) => a.position - b.position)[0];
  const original = first ? photoPublicUrl(first.storage_path) : null;
  const photo = original ? squarePhotoUrl(original, 96) ?? original : null;
  const cond = get.condition_stars && CONDITION_LABEL[get.condition_stars] ? tr(`decl.cond.${get.condition_stars}` as MsgKey) : null;
  const where = [get.area_lat, get.area_lng, give?.area_lat, give?.area_lng].every((n) => typeof n === "number")
    ? milesLabel(milesBetween({ lat: give!.area_lat as number, lng: give!.area_lng as number }, { lat: get.area_lat as number, lng: get.area_lng as number }), true)
    : null;
  return { photo, line: [cond, where ?? get.area_label ?? null].filter(Boolean).join(" · ") };
}

/**
 * FTUD-165: one timeline for both pickups of an accepted trade, on the card itself (the seller's own pickup step used to
 * hide in "your cart"). Each side's $0 line is in_cart until that side chooses how to pick up, then paid.
 */
function PickupTimeline({ t }: { t: MyTrade }) {
  if (t.status !== "accepted" || !t.my_line_status) return null;
  const give = (t.my_side === "seller" ? t.item : t.offered)?.title ?? tr("dsl.tr.anItem");
  const get = (t.my_side === "seller" ? t.offered : t.item)?.title ?? tr("dsl.tr.anItem");
  const mineSet = t.my_line_status === "paid";
  const theirsSet = t.their_line_status === "paid";
  return (
    <ol className="space-y-1 text-ds-13" data-trade-timeline="">
      <li data-trade-step="mine" data-done={mineSet ? "" : undefined}>{tr(mineSet ? "dsl.tr.tl.meDone" : "dsl.tr.tl.meTodo", { item: get })}</li>
      {t.their_line_status != null && (
        <li data-trade-step="theirs" data-done={theirsSet ? "" : undefined} className="text-muted-foreground">{tr(theirsSet ? "dsl.tr.tl.themDone" : "dsl.tr.tl.themTodo", { item: give })}</li>
      )}
    </ol>
  );
}

function Pair({ t }: { t: MyTrade }) {
  const give = t.my_side === "seller" ? t.item : t.offered;
  const get = t.my_side === "seller" ? t.offered : t.item;
  // Area 06 L8 (11-18): a finished trade says what happened, not what will.
  const done = t.status === "completed";
  // FTUD-164: only the seller judges an offered item; the buyer offered their own.
  const facts = t.my_side === "seller" && get ? offeredFacts(get, give) : null;
  return (
    <ul className="divide-y divide-border text-ds-13" data-trade-pair="">
      <li className="flex min-h-11 items-center gap-3 py-2">
        <span className="shrink-0 text-muted-foreground">{done ? tr("dsl.tr.youGave") : tr("dsl.tr.youGive")}</span>
        <span className="min-w-0 flex-1 break-words font-semibold">{give?.title ?? tr("dsl.tr.anItem")}</span>
        {give && <span className="shrink-0 tabular-nums text-muted-foreground">{itemPriceLabel(give.current_price_cents)}</span>}
      </li>
      <li className="flex min-h-11 items-center gap-3 py-2">
        <span className="shrink-0 text-muted-foreground">{done ? tr("dsl.tr.youGot") : tr("dsl.tr.youGet")}</span>
        {get && facts && (
          // DA-15: an offered item with no photo shows the one missing-photo look, never a blank gap.
          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-photo-empty" data-trade-tile="">
            <PhotoPlaceholder icon={categoryIcon(null)} seed={get.title} className="absolute inset-0 h-full w-full" iconClassName="h-5 w-5" />
            {facts.photo && <FallbackImg loading="lazy" src={facts.photo} alt="" width={44} height={44} className="relative h-full w-full object-cover" data-trade-photo="" />}
          </span>
        )}
        {get ? (
          <span className="min-w-0 flex-1">
            <Link to={`/declutter/item/${get.id}`} className="block break-words font-semibold underline-offset-2 hover:underline" title={get.title}>{get.title}</Link>
            {facts?.line && <span className="block text-ds-13 text-muted-foreground" data-trade-facts="">{facts.line}</span>}
          </span>
        ) : <span className="min-w-0 flex-1 font-semibold">{tr("dsl.tr.anItem")}</span>}
        {get && <span className="shrink-0 tabular-nums text-muted-foreground">{itemPriceLabel(get.current_price_cents)}</span>}
      </li>
    </ul>
  );
}

/**
 * Trades audit 11-08 #10: the trade's one order chat, on both trade cards (DeclutterPage opens ?order_talk=, the same
 * chat as the order card's "Message ..." button). No new chat: it is the existing Declutter order chat.
 */
function TradeTalkButton({ orderId }: { orderId: string }) {
  const [params, setParams] = useSearchParams();
  const open = () => {
    const next = new URLSearchParams(params);
    next.set("order_talk", orderId);
    setParams(next);
  };
  return <Button type="button" variant="outline" size="sm" className="rounded-full" data-trade-talk={orderId} onClick={open}>{tr("dsl.tr.message")}</Button>;
}

function TradeCard({ t }: { t: MyTrade }) {
  useLanguage();
  const qc = useQueryClient();
  const open = t.status === "open" && new Date(t.respond_by).getTime() > Date.now();
  // Walk 3 DS3-2: the seller's two answers ask first, as a cash offer's do (DeclutterOffersSection's sheets).
  const [asking, setAsking] = useState<"accept" | "decline" | "withdraw" | null>(null);
  const act = useMutation({
    mutationFn: (a: SwapAction) => respondSwap(t.id, a),
    onSettled: () => setAsking(null),
    onSuccess: (_r, a) => {
      toast(a === "accept" ? tr("dsl.tr.accepted") : a === "decline" ? tr("dsl.tr.declined") : tr("dsl.tr.takenBack"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => toast.error(t.my_side === "seller" ? sellerErrorMessage(err) : declutterErrorMessage(err)),
  });
  return (
    <li data-trade-card={t.id} data-trade-status={t.status} className="space-y-3 rounded-2xl border border-border bg-card p-4">
      <p className="flex items-start gap-2 text-ds-13">
        <ArrowLeftRight className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="font-semibold">{t.my_side === "seller" ? tr("dsl.tr.offer") : tr("dsl.tr.yourOffer")}</span>
          {/* Audit 11-10 F401: a sentence with the deadline, not "Answer: 119 hours left" (a label with no value). */}
          {" "}{open ? tr(t.my_side === "seller" ? "dsl.tr.answerBy" : "dsl.tr.waitingUntil", { when: t.my_side === "seller" ? deadlineWords(t.respond_by) : orderWhen(t.respond_by) }) : tradeStatusWords(t)}
        </span>
      </p>
      {/* F356 follow-up (owner 11-11): the seller sees who offered the trade, first name + last initial only, no link. */}
      {t.my_side === "seller" && t.buyer_display && <p className="text-ds-13 text-foreground" data-trade-buyer="">{tr("dsl.tr.from", { name: t.buyer_display })}</p>}
      <Pair t={t} />
      <PickupTimeline t={t} />
      {open && t.my_side === "seller" && (
        <div className="flex flex-wrap gap-2">
          {/* F401: the no is a real outlined button, the same height as Accept, never plain text that looks disabled.
              Walk 3 DS3-2: the cash offer's words and 44px height ("Say no" / "Accept"), and each opens its sheet. */}
          <Button type="button" variant="outline" size="sm" data-trade-decline="" disabled={act.isPending} onClick={() => setAsking("decline")}>{tr("dsl.tr.decline")}</Button>
          {/* DEC-367: a paused listing keeps its trade offers, but the server accepts only while it is on sale. */}
          {t.item?.status === "paused"
            ? <p className="w-full text-ds-13 text-muted-foreground" data-trade-paused="">{tr("dsl.tr.pausedAccept")}</p>
            : <Button type="button" size="sm" className="btn-grad-primary" data-trade-accept="" disabled={act.isPending} onClick={() => setAsking("accept")}>{tr("dsl.tr.accept")}</Button>}
        </div>
      )}
      {t.my_side === "seller" && open && (
        <>
          <ConfirmSheet open={asking === "accept"} pending={act.isPending} onConfirm={() => act.mutate("accept")} onClose={() => setAsking(null)}
            title={t.item?.title && t.offered?.title ? tr("dsl.tr.acceptQ", { give: t.item.title, get: t.offered.title }) : tr("dsl.tr.acceptQPlain")}
            confirmLabel={tr("dsl.tr.accept")} cancelLabel={tr("core.notNow")} testId="accept-trade" plain>
            {tr("dsl.tr.acceptBody")}
          </ConfirmSheet>
          <ConfirmSheet open={asking === "decline"} pending={act.isPending} onConfirm={() => act.mutate("decline")} onClose={() => setAsking(null)}
            title={tr("dsl.tr.declineQ")} confirmLabel={tr("dsl.tr.decline")} cancelLabel={tr("core.notNow")} testId="decline-trade" plain>
            {tr("dsl.tr.declineBody")}
          </ConfirmSheet>
        </>
      )}
      {open && t.my_side === "buyer" && (
        <Button type="button" variant="outline" data-trade-withdraw="" disabled={act.isPending} onClick={() => setAsking("withdraw")}>{tr("dsl.tr.takeBack")}</Button>
      )}
      {/* DEC-110: a trade offer asks before it is taken back, as a cash offer does. */}
      {open && t.my_side === "buyer" && (
        <ConfirmSheet open={asking === "withdraw"} pending={act.isPending} onConfirm={() => act.mutate("withdraw")} onClose={() => setAsking(null)}
          title={tr("dsl.tr.takeBackQ")} confirmLabel={tr("dsl.tr.takeBack")} cancelLabel={tr("dsl.tr.keepIt")} testId="withdraw-trade" plain>
          {tr("dsl.tr.takeBackBody")}
        </ConfirmSheet>
      )}
      {/* Only while this member's own $0 line still waits for its pickup choice (checked out: the order card has it). */}
      {/* Audit 11-10 F360c: the accepted trade is also the cart's trade checkout, which holds the one pickup step. This
          link opens that checkout (scrolled to and focused when it is on the page) instead of a second, differently worded
          action that only reloaded the Buying tab. */}
      {t.status === "accepted" && t.my_line_status === "in_cart" && (
        <Link to="/declutter?tab=buying" data-trade-pickup="" className="flex min-h-11 w-full items-center text-ds-14 font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2"
          onClick={(e) => { if (goToTradeCheckout((t.my_side === "seller" ? t.offered : t.item)?.id)) e.preventDefault(); }}>
          {tr("dsl.tr.goToCart")}
        </Link>
      )}
      {/* Area 06b M7 (design audit 11-18): once this side's line is checked out, its order card carries the one
          "Message the …" button for the same chat, so the trade card no longer shows a second one. */}
      {t.talk_order_id && t.my_line_status !== "paid" && <TradeTalkButton orderId={t.talk_order_id} />}
    </li>
  );
}

/**
 * Audit 11-10 F359f: on the owner's own item page, the open trade offers for THIS listing with Accept / Decline (the page
 * said only "Your listing is for sale" while a trade waited). The same read, key and card as Selling's section.
 */
export function ItemTradeOffers({ itemId, userId }: { itemId: string; userId: string }) {
  const rows = (useMyTrades("seller", userId).data ?? []).filter((t) => t.status === "open" && t.item?.id === itemId);
  if (!rows.length) return null;
  return (
    <section className="space-y-2" aria-label={tr("dsl.tr.offers")} data-item-trade-offers={itemId}>
      <ul className="space-y-3">{rows.map((t) => <TradeCard key={t.id} t={t} />)}</ul>
    </section>
  );
}

/** Selling: open trade offers to answer and accepted ones. Buying: each trade offer from the last 7 days. */
/** only (audit 11-10 F374, Buying's chips): just the trades that chip files (tradeBucket); nothing at all when none. */
export function TradeOffersSection({ side, userId, only = null }: { side: "buyer" | "seller"; userId: string | null; only?: OrderBucket | null }) {
  useLanguage();
  const q = useMyTrades(side, userId);
  // Area 06 L9 (11-18): a trade that ran out (or ended) sat on top of the ones still to answer; it goes below them.
  const now = Date.now();
  const ended = (t: MyTrade) => (t.status === "open" ? new Date(t.respond_by).getTime() <= now : t.status !== "accepted");
  const rows = [...underChip(q.data ?? [], only, (t) => tradeBucket(t, side))].sort((a, b) => Number(ended(a)) - Number(ended(b)));
  // DEC-094: on Selling a failed read shows a retry (these must be answered within 48 hours); on Buying it says nothing.
  if (side === "seller" && q.isError) {
    return <ErrorState variant="inline" title={tr("dsl.tr.loadFailed")} body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />;
  }
  if (!rows.length) return null;
  const title = side === "seller" ? tr("dsl.tr.offers") : tr("dsl.tr.yourOffers");
  return (
    <section className="space-y-2" aria-label={title} data-trade-offers={side}>
      <h2 className="text-base font-semibold">{title}</h2>
      <ul className="space-y-3">{rows.map((t) => <TradeCard key={t.id} t={t} />)}</ul>
    </section>
  );
}
