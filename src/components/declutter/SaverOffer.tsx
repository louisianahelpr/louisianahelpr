/**
 * Declutter top 5 #1 (owner 11-19): "N people saved this. Send them an offer" under a live priced listing on Selling.
 * One tap opens a sheet with 10 / 15 / 20% off and the price they will see; Send offer gives each saver a private offer
 * in their Offers (declutter_send_saver_offer, once per item per 24 hours). After a send the line says how many got it
 * until the next one may go.
 *
 * The save counts are the Browse hearts' read (declutter_item_save_counts, which counts the seller's own items too);
 * the last sends are the seller's own rows of declutter_saver_offer_sends. Both are read once for the whole list.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { fetchManageState, fetchSaverOfferState, type DeclutterItem } from "@/lib/declutter/api";
import { fetchSaverFloors, saverOfferHasRoom } from "@/lib/declutter/sellerTools";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { buyerPriceLabel } from "./BuyerPrice";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import {
  SAVER_OFFER_PERCENTS, saverOfferAllowed, saverOfferCents, sendSaverOffer, setAutoLikerOffer,
} from "@/lib/declutter/sellerTools";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enDeclTop5";
import { t } from "@/lib/i18n/language";

/** The save counts and last sends for the seller's live priced listings: one read each for the whole list. */
/**
 * Audit 12-1 #36: savers browse at fee-included prices, so "They see" names the buyer's one price for the offer and
 * the listing (buyerPriceLabel, the buyNowTotalCents rule), and "You get" the seller's offer price. Display only.
 */
export function saverOfferPriceLine(priceCents: number, pct: number): string {
  const offer = saverOfferCents(priceCents, pct);
  return `${t("dt5.so.theySee", { price: buyerPriceLabel(offer), was: buyerPriceLabel(priceCents) })} ${t("dt5.so.youGet", { amount: formatPrice(offer) })}`;
}

/**
 * DEC-079: the seller's own lowest price for a listing, read only while a sheet is open (same key as the Manage sheet,
 * so an open Manage sheet already has it). On prod most listings store lowest = price (drops off), and the server
 * refuses any offer under it (below_your_lowest), so the sheets pass it to saverOfferAllowed and say why when no
 * discount fits. Null while loading, before the read is deployed, or with no row: the server still decides.
 */
function useSaverFloor(itemId: string): number | null {
  // FTUD-15: the saver floor (a lowest the seller never chose reads as none), the same rule the server's Send uses. Before
  // that read is on prod (null), the Manage sheet's stored lowest, as before.
  const saver = useQuery({ queryKey: ["declutter", "saver-floors", itemId], queryFn: () => fetchSaverFloors([itemId]) });
  const q = useQuery({ queryKey: ["declutter", "manage", itemId], queryFn: () => fetchManageState(itemId), enabled: saver.data === null });
  if (saver.data) return saver.data.get(itemId) ?? null;
  const d = q.data;
  return d && typeof d === "object" ? d.floor_price_cents : null;
}

/** DEC-079: the line that replaces the percent chips when the lowest price leaves room for none of them. */
function NoRoomLine({ floor }: { floor: number }) {
  return <span className="block text-ds-13 text-muted-foreground" data-saver-offer-no-room="">{t("dt5.so.noRoom", { floor: formatPrice(floor) })}</span>;
}

export function useSaverOfferData(userId: string, items: DeclutterItem[] | undefined) {
  const ids = (items ?? []).filter((i) => i.status === "live" && i.current_price_cents >= 200).map((i) => i.id);
  const state = useQuery({
    queryKey: ["declutter", "saver-offer-sends", userId, ids.join(",")],
    queryFn: () => fetchSaverOfferState(userId, ids),
    enabled: ids.length > 0,
  });
  // FTUD-15: each listing's saver floor, so a row offers "Send them an offer" only where 10% or more can go.
  const floors = useQuery({ queryKey: ["declutter", "saver-floors", ids.join(",")], queryFn: () => fetchSaverFloors(ids), enabled: ids.length > 0 });
  return { saves: state.data?.saves ?? null, sends: state.data?.sends ?? null, auto: state.data?.auto ?? null, floors: floors.data ?? null };
}

/**
 * FTUD-15: `floors` is useSaverOfferData's map (null while loading or before the read is on prod: the button shows, as
 * before). When no percent fits above the listing's saver floor the row says so and offers Change price (onChangePrice,
 * the Manage sheet) instead of a Send that opens onto "no room for a discount".
 */
export function SaverOfferLine({ item, saves, lastSend, floors = null, onChangePrice }: {
  item: DeclutterItem; saves: number; lastSend: { at: string; sent: number } | undefined;
  floors?: Map<string, number | null> | null; onChangePrice?: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (item.status !== "live" || item.current_price_cents < 200) return null;
  // Polish audit 11-27 #11: "Auto-offer new savers" left the row for the Manage sheet (AutoLikerOfferRow below, passed
  // in by Selling), so a row shows a saver line only when someone saved the listing.
  if (lastSend) {
    return (
      <p className="text-ds-13 text-muted-foreground" data-saver-offer-sent="">
        {lastSend.sent === 1 ? t("dt5.so.sent1") : t("dt5.so.sentN", { n: lastSend.sent })}
      </p>
    );
  }
  if (saves < 1) return null;
  if (floors && floors.has(item.id) && !saverOfferHasRoom(item.current_price_cents, floors.get(item.id) ?? null)) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-saver-offer-no-room-row="">
        <p className="text-ds-13 text-muted-foreground">
          {saves === 1 ? t("dt5.so.saved1") : t("dt5.so.savedN", { n: saves })} {t("dt5.so.lowerAsk")}
        </p>
        {onChangePrice && (
          <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={onChangePrice} data-saver-offer-change-price="">
            {t("dt5.so.changePrice")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <>
      {/* Post-merge check 11-20 #10: a real 44px button, not a 19px underlined link inside the line. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-saver-offer="">
        <p className="text-ds-13 text-muted-foreground">{saves === 1 ? t("dt5.so.saved1") : t("dt5.so.savedN", { n: saves })}</p>
        <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)} data-saver-offer-open="">
          {t("dt5.so.send")}
        </Button>
      </div>
      {open && <SaverOfferSheet item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Owner 2026-11-25 ("they can do auto offers like depop"): "Auto-offer new savers: Off" (or "15% off") with a button that
 * opens a sheet of 10 / 15 / 20% and Turn off. While on, each member who saves the listing gets one private offer at
 * once (declutter_set_auto_liker_offer + the server's save trigger, 20261126002822). Polish audit 11-27 #11: drawn in
 * the Manage sheet (ManageListingSheet's autoOffer), not on every Selling row. Live priced listings only.
 */
/**
 * Audit 12-1 #38: the item page's Manage listing sheet reads the seller's auto row itself, so the sheet carries
 * "Auto-offer new savers" from both entries (Selling's chevron passes the pct it already read). Rendered only while
 * the sheet is open, so the read runs only then.
 */
export function ItemPageAutoLikerOfferRow({ item }: { item: DeclutterItem }) {
  const data = useSaverOfferData(item.seller_id, [item]);
  return <AutoLikerOfferRow item={item} pct={data.auto?.get(item.id) ?? null} />;
}

export function AutoLikerOfferRow({ item, pct }: { item: DeclutterItem; pct: number | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-auto-liker-offer={pct ?? "off"}>
        <p className="text-ds-13 text-muted-foreground">
          {pct ? t("dt5.ao.on", { pct }) : t("dt5.ao.off")}
        </p>
        <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setOpen(true)} data-auto-liker-offer-open="">
          {pct ? t("dt5.ao.change") : t("dt5.ao.turnOn")}
        </Button>
      </div>
      {open && <AutoLikerOfferSheet item={item} current={pct} onClose={() => setOpen(false)} />}
    </>
  );
}

function AutoLikerOfferSheet({ item, current, onClose }: { item: DeclutterItem; current: number | null; onClose: () => void }) {
  const qc = useQueryClient();
  const price = item.current_price_cents;
  const floor = useSaverFloor(item.id);
  const allowed = SAVER_OFFER_PERCENTS.filter((p) => saverOfferAllowed(price, p, floor));
  const [picked, setPct] = useState<number | null>(current);
  const pct = picked ?? allowed[0] ?? SAVER_OFFER_PERCENTS[0];
  const save = useMutation({
    mutationFn: (to: number | null) => setAutoLikerOffer(item.id, to),
    onSuccess: (r) => {
      toast(r ? t("dt5.ao.toastOn", { pct: r.percent_off }) : t("dt5.ao.toastOff"));
      void qc.invalidateQueries({ queryKey: ["declutter", "saver-offer-sends"] });
      onClose();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <ConfirmSheet
      pair
      open
      plain
      title={t("dt5.ao.title", { title: item.title })}
      confirmLabel={t("dt5.ao.confirm")}
      pending={save.isPending}
      confirmDisabled={!saverOfferAllowed(price, pct, floor)}
      onConfirm={() => save.mutate(pct)}
      onClose={onClose}
      testId="declutter-auto-liker-offer"
    >
      <span className="block space-y-3">
        <span className="block">{t("dt5.ao.body")}</span>
        {allowed.length === 0 && floor !== null ? <NoRoomLine floor={floor} /> : (<>
        <span role="group" aria-label={t("dt5.ao.turnOn")} className="flex flex-wrap gap-2">
          {SAVER_OFFER_PERCENTS.map((p) => (
            <ToggleChip key={p} pressed={pct === p} disabled={!saverOfferAllowed(price, p, floor)} onClick={() => setPct(p)} data-auto-liker-offer-pct={p}>
              {t("dt5.so.pctOff", { pct: p })}
            </ToggleChip>
          ))}
        </span>
        <span className="block font-semibold tabular-nums text-foreground" data-auto-liker-offer-price="">
          {saverOfferPriceLine(price, pct)}
        </span>
        </>)}
        {current !== null && (
          <Button type="button" variant="ghost" size="sm" className="-ml-3" disabled={save.isPending} onClick={() => save.mutate(null)} data-auto-liker-offer-off="">
            {t("dt5.ao.turnOff")}
          </Button>
        )}
      </span>
    </ConfirmSheet>
  );
}

function SaverOfferSheet({ item, onClose }: { item: DeclutterItem; onClose: () => void }) {
  const qc = useQueryClient();
  const price = item.current_price_cents;
  const floor = useSaverFloor(item.id);
  const allowed = SAVER_OFFER_PERCENTS.filter((p) => saverOfferAllowed(price, p, floor));
  const [picked, setPct] = useState<number | null>(null);
  const pct = picked ?? allowed[0] ?? SAVER_OFFER_PERCENTS[0];
  const send = useMutation({
    mutationFn: () => sendSaverOffer(item.id, pct),
    onSuccess: (r) => {
      toast(r.sent === 1 ? t("dt5.so.toast1") : t("dt5.so.toastN", { n: r.sent }));
      void qc.invalidateQueries({ queryKey: ["declutter", "saver-offer-sends"] });
      void qc.invalidateQueries({ queryKey: ["declutter", "my-offers"] });
      onClose();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  return (
    <ConfirmSheet
      pair
      open
      plain
      title={t("dt5.so.title", { title: item.title })}
      confirmLabel={t("dt5.so.confirm")}
      pending={send.isPending}
      confirmDisabled={!saverOfferAllowed(price, pct, floor)}
      onConfirm={() => send.mutate()}
      onClose={onClose}
      testId="declutter-saver-offer"
    >
      <span className="block space-y-3">
        <span className="block">{t("dt5.so.body")}</span>
        {allowed.length === 0 && floor !== null ? <NoRoomLine floor={floor} /> : (<>
        <span role="group" aria-label={t("dt5.so.send")} className="flex flex-wrap gap-2">
          {SAVER_OFFER_PERCENTS.map((p) => (
            <ToggleChip key={p} pressed={pct === p} disabled={!saverOfferAllowed(price, p, floor)} onClick={() => setPct(p)} data-saver-offer-pct={p}>
              {t("dt5.so.pctOff", { pct: p })}
            </ToggleChip>
          ))}
        </span>
        <span className="block font-semibold tabular-nums text-foreground" data-saver-offer-price="">
          {saverOfferPriceLine(price, pct)}
        </span>
        </>)}
      </span>
    </ConfirmSheet>
  );
}
