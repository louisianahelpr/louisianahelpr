/** Self-contained pieces of the paid-order card (split out of DeclutterHandoverViews.tsx to keep it under the size line). */
import { useQueries } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/ui/ErrorState";
import type { CartLine } from "@/lib/declutter/api";
import { fetchItemAddress } from "@/lib/declutter/handover";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { OrderTalkButton } from "@/components/declutter/DeclutterOrderTalk";
import { PickupStatus } from "./DeclutterPorchHandover";
import { isFreeClaim, isTradeOrder, type PaidOrder } from "./paidOrders";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBuy";
import "@/lib/i18n/enDeclSell";
// DEC-383: re-exported so the card imports it beside its other self-contained bits.
export { CancelFreePickup } from "./DeclutterCancelFreePickup";
export { SellerMoveHelpr } from "./SellerMoveHelpr";

/**
 * The exact address is stored per ITEM, so a multi-item order can have more
 * than one (authz review 2.7): every line's address is read, and each distinct
 * address is listed with the items picked up there.
 */
export function PickupAddresses({ lines }: { lines: CartLine[] }) {
  const results = useQueries({
    // A line whose listing is gone (its seller deleted their account, Q2307) has no address to read.
    queries: lines.map((l) => ({ queryKey: ["declutter", "address", l.item_id], queryFn: () => (l.item_id ? fetchItemAddress(l.item_id) : Promise.resolve(null)) })),
  });
  const failed = results.find((r) => r.isError);
  // An error with a retry (audit 2026-10-28: the pickup address failing was one line with no way to try again).
  if (failed) return <ErrorState variant="inline" title={t("dbk.addrFailed")} body={declutterErrorMessage(failed.error)} onRetry={() => void failed.refetch()} />;
  const byAddress = new Map<string, string[]>();
  results.forEach((r, i) => {
    const a = r.data?.pickup_address;
    if (a) byAddress.set(a, [...(byAddress.get(a) ?? []), lines[i].item_title]);
  });
  if (byAddress.size === 0) return null;
  if (byAddress.size === 1) {
    const [only] = byAddress.keys();
    return <p className="text-ds-13">{t("dbk.address")} <span className="font-medium">{only}</span></p>;
  }
  return (
    <div className="text-ds-13">
      <p>{t("dbk.differentAddresses")}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5">
        {[...byAddress.entries()].map(([a, titles]) => (
          <li key={a}><span className="font-medium">{a}</span> ({titles.join(", ")})</li>
        ))}
      </ul>
    </div>
  );
}

/** A pickup at the door (big items): short safety tips for both sides (owner 2026-10-18). Polish audit 11-27 #12:
 *  plain 14px lines on the card, not a bordered box inside it (owner rule: no cards in cards). */
export function DoorPickupTips({ side }: { side: "buyer" | "seller" }) {
  useLanguage();
  return (
    <div className="text-ds-14 text-muted-foreground" data-door-tips="">
      <p className="font-medium text-foreground">{t("dbk.door")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {/* Night audit sold states #3: the buyer picks the slot; the seller is never told to. */}
        {side === "buyer" && <li>{t("dbk.daytime")}</li>}
        <li>{side === "seller" ? t("dbk.someoneHome") : t("dbk.bringSomeone")}</li>
        <li>{t("dbk.meetDoor")}</li>
        {/* Audit 11-10 F384: no "Add a Helpr below" promise here; the Add a Helpr panel carries its own heading when it applies. */}
      </ul>
    </div>
  );
}

/** DEC-166 (deep audit 12-03): the same short tips as the door, for a paid meetup at a safe spot (both sides). */
export function MeetupTips({ side }: { side: "buyer" | "seller" }) {
  useLanguage();
  return (
    <div className="text-ds-14 text-muted-foreground" data-meetup-tips="">
      <p className="font-medium text-foreground" data-meetup-tips-head="">{t("dbk.door")}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>{t("dbk.meet.daylight")}</li>
        <li>{t("dbk.bringSomeone")}</li>
        {side === "buyer" && <li>{t("dbk.meet.check")}</li>}
        <li>{side === "buyer" ? t("dbk.meet.payInApp") : t("dbk.meet.takeInApp")}</li>
      </ul>
    </div>
  );
}

/**
 * NIGHT-SELL-soldstates-3 (B18's order): on the seller's open pickup sale, the money note and Message the buyer
 * come AFTER the next actions (DeclutterHandoverViews' OrderCard renders this only when sellerNextFirst).
 */
export function SellerAfterActions({ order, booking, itemsCents, problemOpen, refunded, children }: {
  order: PaidOrder;
  booking: { slot_start?: string | null; pickup_day?: string | null } | null | undefined;
  itemsCents: number;
  problemOpen: boolean;
  refunded: boolean;
  /** Polish audit 11-27 #12: the card's other secondary actions (They didn't show, Report a problem), in the same row. */
  children?: ReactNode;
}) {
  return (
    <div className="space-y-2" data-seller-after-actions="">
      <PickupStatus orderId={order.orderId} handover={order.handover as "porch" | "pickup_home" | "meetup"} side="seller" slot={booking?.slot_start ?? null}
        day={booking?.pickup_day ?? null} itemsCents={itemsCents} itemCount={order.lines.length} problemOpen={problemOpen} refunded={refunded} part="money" />
      {/* Polish audit 11-27 #12: one row of 14px text buttons instead of three stacked outline pills; every action stays
          (each keeps its own rules for when it shows), and the next step above is the card's one filled button. */}
      <div className="flex flex-wrap items-center gap-x-5" data-sale-secondary="">
        <OrderTalkButton orderId={order.orderId} side={order.side} trade={isTradeOrder(order)} free={isFreeClaim(order)} quiet />
        {children}
      </div>
      {/* DSE-06: a paid sale can't be cancelled by the seller, and nothing said what to do when the item broke or is gone. */}
      {itemsCents > 0 && !problemOpen && !refunded && (
        <p className="text-ds-13 text-muted-foreground" data-cant-hand-over="">
          {t("dho.cantHandOver")}{" "}
          <Link to={`/support?topic=declutter_order&subject=${encodeURIComponent(t("dho.cantHandOverSubject", { item: order.lines[0]?.item_title ?? "", id: order.orderId.slice(0, 8) }))}`}
            className="font-semibold text-foreground underline underline-offset-2">{t("dho.cantHandOverLink")}</Link>
        </p>
      )}
    </div>
  );
}
