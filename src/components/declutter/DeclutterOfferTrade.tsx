/**
 * Declutter trades (owner 10-31): "Offer a trade" on a listing that is Open to trades. The buyer picks ONE of their
 * own live, priced listings in a sheet (the shared Sheet + RadioCardList) and sends it (declutter_offer_swap,
 * 20261106163703); the seller accepts or declines within 48 hours. Free: no money changes hands, and each side then
 * picks up the other's item like a free item.
 *
 * Shown only when the listing takes trades (the item read's accepts_trades; trades audit 11-08 #22 folded the extra
 * read into it) and the viewer can act on it; the buyer's own listings load only when the sheet opens, so the item page
 * reads nothing extra.
 */
import { useMemo, useState } from "react";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction, SheetSecondaryAction } from "@/components/ui/sheet";
import { fetchPhotos, type DeclutterItem } from "@/lib/declutter/api";
import { ListingThumb } from "./ListingThumb";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { offerSwap, tradePickupReady, tradeableListings } from "@/lib/declutter/trades";
import { focusSheetItself } from "./focusSheetItself";
import { myItemsQuery } from "./myItemsQuery";
import { SELL_START_PATH } from "@/lib/declutter/sellChooser";
import { timeLeft } from "@/lib/declutter/timeLeft";
import { useMyTrades } from "./useMyTrades";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enOfferTrade";
import { useLanguage } from "@/lib/i18n/language";

export function OfferTradeButton({ item, userId }: { item: Pick<DeclutterItem, "id" | "title" | "accepts_trades">; userId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const onOpenChange = (o: boolean) => { if (!send.isPending) setOpen(o); };
  // C2 (flow audit 11-23): phone Back / swipe-back closes this overlay, not the Declutter item page.
  useCloseOnBack(open, () => onOpenChange(false));
  const [picked, setPicked] = useState("");
  const mine = useQuery({ ...myItemsQuery(userId), enabled: open });
  // FTUD-44: a listing with no porch or home pickup can't be traded (the server refuses it at Send). It shows greyed,
  // with the reason, instead of failing after the whole sheet with "one of these items".
  const listed = tradeableListings(mine.data ?? [], item.id);
  const choices = listed.filter(tradePickupReady);
  const notReady = listed.filter((c) => !tradePickupReady(c));
  // Walk 3 (12-1) DB3-2: most buyers have nothing listed. The sheet then ends in "List an item" (the way forward), not
  // a greyed "Send trade offer" that can never be pressed.
  const nothingToTrade = mine.isSuccess && choices.length === 0 && notReady.length === 0;
  // Design audit r3 #10: each row shows its listing's cover, so "Throw pillows" and "Table lamp" don't look alike. The
  // photos read the Selling list uses (fetchPhotos), only while the sheet is open.
  const choiceIds = listed.map((c) => c.id);
  const photos = useQuery({ queryKey: ["declutter", "photos", choiceIds.join(",")], queryFn: () => fetchPhotos(choiceIds), enabled: open && choiceIds.length > 0 });
  const cover = useMemo(() => {
    const out = new Map<string, string>();
    for (const p of photos.data ?? []) if (!out.has(p.item_id)) out.set(p.item_id, p.storage_path);
    return out;
  }, [photos.data]);
  // Audit 1110 F359f: an open trade offer of the viewer's on this item was invisible here ("Offer a trade" as if none
  // was sent), unlike a cash offer's "Your offer". The same read and key as Buying's trade section, only on a listing
  // that takes trades.
  const myTrades = useMyTrades("buyer", item.accepts_trades === true ? userId : null);
  const myOpen = myTrades.data?.find((t) => t.status === "open" && t.item?.id === item.id) ?? null;
  const send = useMutation({
    mutationFn: (offeredId: string) => offerSwap(item.id, offeredId),
    onSuccess: () => {
      toast(t("dp.tradeSent"));
      setOpen(false);
      setPicked("");
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    // FTUD-44: name the item that isn't set up for pickup (the server's words can only say "one of these items").
    onError: (err, offeredId) => {
      const offered = (mine.data ?? []).find((m) => m.id === offeredId);
      const needsPickup = err instanceof Error && err.message === "trade_needs_pickup";
      toast.error(needsPickup ? t("dp.tradeNeedsPickup", { title: offered && !tradePickupReady(offered) ? offered.title : item.title }) : declutterErrorMessage(err));
    },
  });
  if (item.accepts_trades !== true) return null;
  if (myOpen) {
    return (
      <div className="rounded-[20px] border border-border bg-background p-3 space-y-1" data-my-open-trade="">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-ds-14 font-semibold text-foreground">
          <span className="[overflow-wrap:anywhere]">{t("dp.youOffered", { title: myOpen.offered?.title ?? t("dp.yourListing") })}</span>
          <span className="text-ds-13 tabular-nums text-muted-foreground">{timeLeft(myOpen.respond_by)}</span>
        </p>
        <p className="text-ds-13 text-muted-foreground">
          {t("dp.waitingSeller")} <Link to="/declutter?tab=buying" className="font-semibold underline underline-offset-2">{t("dp.seeInBuying")}</Link>
        </p>
      </div>
    );
  }

  return (
    <div data-offer-trade="">
      {/* FTU-0800: a text link, not a third full-width button under Make offer / Buy now (a trade is the rare case). */}
      <Button type="button" variant="link" size="inlineTap" className="font-semibold" onClick={() => setOpen(true)}>
        {t("dp.orOfferTrade")}
      </Button>
      {/* Audit 11-10 F359g: what a trade is, before the sheet. Trades move no money and are pickup only
          (declutter_checkout_free for the $0 lines; TRADE_CHECKOUT_LINE in the cart). */}
      <p className="text-ds-13 text-muted-foreground" data-offer-trade-what="">
        {t("dp.tradeWhat")}
      </p>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-offer-trade-sheet="">
          <SheetHero title={t("dp.offerTrade")} />
          <p className="text-ds-14 text-muted-foreground [overflow-wrap:anywhere]">
            {t("dp.tradePick", { title: item.title })}
          </p>
          {/* FTUD-46: what keeps each side safe in a trade, before anyone sends one. */}
          <p className="mt-2 text-ds-13 text-muted-foreground" data-offer-trade-safety="">{t("dp.tradeSafety")}</p>
          {mine.isLoading && <p role="status" className="mt-3 text-ds-13 text-muted-foreground">{t("dp.loadingListings")}</p>}
          {mine.isError && <p role="alert" className="mt-3 text-ds-13 text-destructive-ink">{declutterErrorMessage(mine.error)}</p>}
          {nothingToTrade && (
            <p className="mt-3 text-ds-14" data-offer-trade-empty="">
              {t("dp.noListings")} {t("dp.listAnItem")} {t("dp.first")}
            </p>
          )}
          {choices.length > 0 && (
            <div className="mt-3">
              <RadioCardList
                label={t("dp.tradeListLabel")}
                required
                options={choices.map((c) => ({ value: c.id, label: c.title, sub: formatPrice(c.current_price_cents), media: <ListingThumb small path={cover.get(c.id)} category={c.category} /> }))}
                value={picked}
                onChange={(v) => setPicked(v)}
              />
            </div>
          )}
          {notReady.length > 0 && (
            <div className="mt-3 space-y-1" data-offer-trade-not-ready="">
              <p className="text-ds-13 font-semibold text-muted-foreground">{t("dp.tradeNotReadyHead")}</p>
              <ul className="space-y-1">
                {notReady.map((c) => (
                  <li key={c.id} aria-disabled="true" className="flex items-center gap-3 rounded-2xl border border-dashed border-border bg-muted p-3 text-muted-foreground" data-offer-trade-not-ready-item={c.id}>
                    <ListingThumb small path={cover.get(c.id)} category={c.category} />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-ds-14 font-semibold">{c.title}</span>
                      <span className="block text-ds-13 text-muted-foreground">{t("dp.tradeNotReadyWhy")}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Design audit r3 #2: Cancel left + Send right side by side, pinned to the bottom of the scrolling sheet like
              the Report dialog's, so it isn't 9 rows down. Deep audit 11-22 #41: the shared footer row lays them out (no
              grid of two fixed halves), so a label wider than its half wraps onto its own row instead of running to the
              screen edge. Walk 3 (12-1) DB3-2 (and audit 12-1 #153): max-sm:mb-0. The phone sheet (.sheet-floor) has
              only the safe-area inset at its bottom, so the -mb-4 had no padding to eat and the pinned footer covered
              the last 16 px of the sheet (the last row, or the "no listings" line). */}
          <SheetFooter className="sticky bottom-0 -mx-4 -mb-4 border-t border-border bg-background px-4 pb-4 pt-3 sm:-mx-5 sm:-mb-5 sm:px-5 sm:pb-5 max-sm:mb-0" data-offer-trade-footer="">
            <SheetSecondaryAction disabled={send.isPending} onClick={() => setOpen(false)}>{t("dp.cancel")}</SheetSecondaryAction>
            {/* One main button (the shared sheet row has one): with nothing to trade it is the way forward, never a dead Send. */}
            <SheetPrimaryAction
              disabled={!nothingToTrade && (!picked || send.isPending)}
              onClick={nothingToTrade ? () => { setOpen(false); navigate(SELL_START_PATH); } : () => picked && send.mutate(picked)}
            >
              {nothingToTrade ? t("dp.listAnItem") : send.isPending ? t("dp.sending") : t("dp.sendTrade")}
            </SheetPrimaryAction>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
