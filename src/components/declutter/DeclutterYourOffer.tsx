/**
 * The item page when the buyer already has something going on this item (deep audit 2026-10-28, #3 and #4):
 *   - YourOfferBox: an open offer of theirs. Waiting for the seller: "Your offer $25", the time left, and
 *     "Change my offer" (the server lets a buyer only take an offer back while it is the seller's turn, so a
 *     change is: take it back here, after an in-app confirm, then enter the new amount). The seller answered with
 *     a price: their price, the time left, and "Answer it" in Buying, where Accept / Answer with a price / Say no live.
 *   - ReservedForYou: the item is reserved to THIS buyer (their own Buy now or accepted offer), so the page says
 *     "Reserved for you, not paid yet" with the time left and a link to checkout, never "Someone is buying this item."
 * Members see no fee numbers here, only amounts they offered or were offered.
 */
import { NextStep } from "@/components/ui/NextStep";
import { orderWhen } from "@/lib/declutter/timeLeft";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { respondOffer, type CartLine, type MyOffer } from "@/lib/declutter/api";
import { checkoutLinkFor, holdHasNoStrike } from "@/lib/declutter/buyNowHold";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { oneItemTotalDollars } from "./BuyerPrice";
import { timeLeft } from "@/lib/declutter/timeLeft";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { isTradeLine } from "@/lib/declutter/tradeLine";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclOffers";

/** The buyer's own open offer on this item, or null. */
export function myOpenOfferOn(offers: readonly MyOffer[] | undefined, itemId: string): MyOffer | null {
  return offers?.find((o) => o.item_id === itemId && o.my_side === "buyer" && o.status === "open") ?? null;
}

/** The buyer's own cart line holding this item (not paid yet), or null. */
export function myHoldOn(cart: readonly CartLine[] | undefined, itemId: string): CartLine | null {
  return cart?.find((l) => l.item_id === itemId && l.my_side === "buyer" && l.status === "in_cart") ?? null;
}

const CHECKOUT_LINK = "/declutter?tab=buying";

/** The panel's place while the hold read is in flight (no "Someone is buying" flash, no layout jump). */
export function HoldChecking() {
  return (
    <div role="status" aria-busy="true" className="h-[88px] rounded-2xl border border-border bg-card" data-hold-checking="">
      <span className="sr-only">{t("dof.yo.checking")}</span>
    </div>
  );
}

export function ReservedForYou({ line, free }: { line: CartLine; free: boolean }) {
  const by = orderWhen(line.checkout_by); // F367
  // Audit 1110 F359e: an accepted trade is not a purchase. Its $0 line goes back with no strike when the 48 hours run
  // out, and the whole trade ends (declutter_deadline_sweep, trades #2 in 20261108195151).
  const trade = isTradeLine(line);
  return (
    <section className="rounded-2xl border border-border bg-card p-4 space-y-3" aria-label={t("dof.yo.reservedLabel")} data-reserved-for-you="">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-ds-15 font-semibold text-foreground">
        <span>{t(trade ? "dof.yo.tradeHead" : free ? "dof.yo.freeHead" : "dof.yo.reservedHead")}</span>
        <span className="text-ds-13 font-semibold tabular-nums text-[hsl(var(--burnt-sienna))]">{timeLeft(line.checkout_by)}</span>
      </p>
      {/* DEC-051 (fix queue 1203, Q4-44): the agreed price (an accepted $20 offer is $21.70), so a buyer reading the
          list price above knows the offer stuck. Not for a free item or a trade (nothing to pay). */}
      {!free && !trade && line.price_cents > 0 && (
        <p className="text-ds-15 font-semibold tabular-nums text-foreground" data-reserved-price="">{t("dof.yo.yourPrice", { amount: oneItemTotalDollars(line.price_cents) })}</p>
      )}
      <p className="text-ds-13 text-muted-foreground">
        {/* DA-12: a free item goes back up with no strike when its 48 hours run out (declutter_deadline_sweep).
            DB-5: so does a Buy now line (source "buy"); only an accepted offer still carries a strike. */}
        {t(trade ? "dof.yo.tradeBy" : free ? "dof.yo.freeBy" : holdHasNoStrike([line]) ? "dof.yo.payBy" : "dof.yo.checkoutBy", { when: by })}
      </p>
      <Button asChild size="wrap" className="w-full rounded-full">
        <Link to={free ? CHECKOUT_LINK : checkoutLinkFor(line.seller_id)}>{t(free || trade ? "dof.yo.choosePickup" : "dof.yo.goCheckout")}</Link>
      </Button>
    </section>
  );
}

export function YourOfferBox({ offer, onChange }: { offer: MyOffer; onChange: () => void }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const sellerAnswered = offer.awaiting === "buyer";
  const takeBack = useMutation({
    mutationFn: () => respondOffer(offer.offer_id, "withdraw"),
    onSuccess: () => {
      setAsking(false);
      toast(t("dof.yo.takenBack"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      onChange();
    },
    onError: (err) => {
      setAsking(false);
      toast.error(declutterErrorMessage(err));
    },
  });
  return (
    <div className="rounded-[20px] border border-border bg-background p-3 space-y-2" data-your-offer={sellerAnswered ? "answered" : "waiting"}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-ds-14 font-semibold text-foreground">{t(sellerAnswered ? "dof.yo.sellerAnswered" : "dof.yo.yourOffer")}</p>
        <p className="text-ds-20 font-bold leading-tight tabular-nums text-[hsl(var(--burnt-sienna))]">{/* Audit 11-30 #6: the buyer sees their offer in the one price they typed, fee included. */}{oneItemTotalDollars(offer.amount_cents)}</p>
      </div>
      {/* The shared next-step line (owner 11-01 12:02 PM): the buyer's move, or who it waits on, with the time left. */}
      <NextStep
        className="!text-ds-13"
        value={sellerAnswered
          ? { who: "you", text: t("dof.yo.answerSeller"), by: timeLeft(offer.respond_by) }
          : { who: "them", text: t("dof.yo.waitingSeller"), by: timeLeft(offer.respond_by) }}
      />
      {sellerAnswered ? (
        <Button asChild variant="outline" size="wrap" className="w-full rounded-full">
          <Link to={`${CHECKOUT_LINK}&offer=${encodeURIComponent(offer.offer_id)}`}>{t("dof.yo.answerIt")}</Link>
        </Button>
      ) : (
        <Button type="button" variant="outline" size="wrap" className="w-full rounded-full" disabled={takeBack.isPending} onClick={() => setAsking(true)}>
          {t("dof.yo.change")}
        </Button>
      )}
      <ConfirmSheet
        open={asking}
        pending={takeBack.isPending}
        title={t("dof.yo.takeBackQ", { amount: oneItemTotalDollars(offer.amount_cents) })}
        confirmLabel={t("dof.yo.takeBackYes")}
        onConfirm={() => takeBack.mutate()}
        onClose={() => setAsking(false)}
        testId="change-offer"
      >
        {t("dof.yo.takeBackBody")}
      </ConfirmSheet>
    </div>
  );
}
