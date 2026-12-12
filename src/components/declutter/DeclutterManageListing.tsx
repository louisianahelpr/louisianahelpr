/**
 * Board 158 (2026-10-20): "Manage a listing" and Paused -> Relist.
 *
 * The rows are only what the server really does (migration
 * 20261020064354_declutter_manage_listing.sql):
 *   Change price or lowest price -> declutter_set_listing_price
 *   Lower the price if it doesn't sell? (on = drops) -> declutter_set_listing_drops
 *   Pause listing / Relist       -> declutter_pause_listing / declutter_relist_listing
 *   Mark sold elsewhere / Delete -> declutter_withdraw_item (takes it down, no fees)
 * Left off the board's sheet until the server supports them: "Edit listing"
 * for a live listing (an edit has to clear the photo check and the four tax
 * confirmations, B19) and relisting a SOLD item as a copy. The paused card
 * shows no "N people saved it": no read gives the seller that count.
 */
import { Link } from "react-router-dom";
import { useId, useState, type ReactNode } from "react";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { StickyActionBar } from "@/components/ui/StickyActionBar";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ShareListingRow, shareListing } from "./DeclutterShareCard";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ListRow, LIST_ROW_FLUSH, LIST_ROW_TINT } from "@/components/ui/ListRow";
import { LowerPriceWays } from "./LowerPriceWays";
import {
  Sheet,
  SheetContent,
  SheetDestructiveAction,
  SheetFooter,
  SheetHero,
  SheetPrimaryAction,
  SheetSecondaryAction,
} from "@/components/ui/sheet";
import { DEFAULT_DROP_PCT, dropPctOf } from "@/lib/declutter/priceDrop";
import { suggestedDropCents } from "@/lib/declutter/priceNudge";
import {
  fetchItemDropState,
  fetchItemHandovers,
  fetchManageState,
  pauseListing,
  relistListing,
  setListingDrops,
  setListingPrice,
  withdrawItem,
  markSoldElsewhere,
  type DeclutterItem,
} from "@/lib/declutter/api";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice, itemPriceLabel } from "@/lib/declutter/distance";
import { buyerPriceLabel } from "./BuyerPrice";
import { centsToDollars, dollarsToCents } from "@/lib/declutter/money";
import { priceEditorFloorCents } from "@/lib/declutter/priceFloor";
import { ItemDeliveryRow } from "./SellerDeliverySettings";
import { AutoFreeRow } from "./AutoFreeRow";
import { HaulAwayOptInRow } from "./HaulAwayOptInRow";
import { ShipItRow } from "./ShipItRow";
import { BumpRow } from "./BumpRow";
import { DeclutterOfferRules } from "./DeclutterOfferRules";
import { DeclutterTradeRules } from "./DeclutterTradeRules";
import { KeepUpRow } from "./KeepUpRow";
import { FallbackImg } from "./FallbackImg";
import { oneItemTotalDollars } from "./BuyerPrice";
import "@/lib/i18n/enDeclutter";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { DeclutterEditListing } from "./DeclutterEditListing";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import "@/lib/i18n/enListingParts";
import "@/lib/i18n/enDeclPanels";
import "@/lib/i18n/enDeclSell";
import { t } from "@/lib/i18n/language";
import { handoverWays } from "./manageListingWays";
import { focusSheetItself } from "./focusSheetItself";
import { ItemPageAutoLikerOfferRow } from "./SaverOffer";
import { DropPctChips, PauseConfirm, PutBackOnSale, ShopSaleNote, useDropChoice, useOnSaleSince } from "./ManageListingParts";

type View = "menu" | "price" | "sold" | "delete" | "edit";

/** The grouped list's rows (Q2709): the shared flush ListRow; its non-button siblings wear the same tokens. */
const ROW = LIST_ROW_FLUSH;
const MANAGE_GROUP = "divide-y divide-border overflow-hidden rounded-[20px] border border-border bg-card";

/** F336: one headed group of Manage listing rows; hidden when none of its rows render. */
function ManageGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5 [&:not(:has(li))]:hidden" data-manage-group={title}>
      <h3 className="px-1 text-ds-13 font-semibold text-muted-foreground">{title}</h3>
      <ul className={MANAGE_GROUP}>{children}</ul>
    </section>
  );
}

function useManageState(itemId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["declutter", "manage", itemId],
    queryFn: () => fetchManageState(itemId),
    enabled,
  });
}

/** What changed, in the words the toast uses, and a fresh read of every Declutter list. */
function useListingAction<V>(fn: (v: V) => Promise<unknown>, done: string, after?: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      toast(done);
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      after?.();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
}

export function ManageListingSheet({
  item,
  coverUrl,
  open,
  onOpenChange,
  startOn = "menu",
  suggestDrop = false,
  onDeleted,
  autoOffer,
}: {
  item: DeclutterItem;
  coverUrl: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startOn?: View;
  /** CMP-5: opened from the "drop the price?" nudge: Change price starts at the suggested price (the seller saves it). */
  suggestDrop?: boolean;
  /** Audit 11-10 F335: after Delete, the item page leaves (to Selling) instead of showing the dead listing. */
  onDeleted?: () => void;
  /**
   * Polish audit 11-27 #11: Selling's "Auto-offer new savers" row, moved off every listing row into this sheet (under
   * Price). Selling passes it; the seller's own item page has none.
   */
  autoOffer?: ReactNode;
}) {
  const [view, setView] = useState<View>(startOn);
  // FTU-1776: the less-used settings start folded under "Selling extras".
  const [extras, setExtras] = useState(false);
  const extrasId = useId();
  const close = () => onOpenChange(false);
  // DEC-376: typed edits and held photos in the edit view are not dropped without asking.
  const [editDirty, setEditDirty] = useState(false);
  const [leaveTo, setLeaveTo] = useState<"close" | "menu" | null>(null);
  // C2 (flow audit 11-23): phone Back / swipe-back closes this overlay, not the page under it.
  useCloseOnBack(open, () => { onOpenChange(false); setView(startOn); });
  const state = useManageState(item.id, open);
  // Before migration 20261020064354 reaches prod only "take it down" works (withdraw).
  const deployed = state.data !== "not_deployed";
  const manage = state.data && state.data !== "not_deployed" ? state.data : null;
  // Owner 2026-10-28: a listing put up with drops OFF (drop_pct 0, its lowest price = its price) never drops,
  // so it reads as stopped here, and the switch cannot claim "back on" (money review 2026-10-28 #3).
  const dropState = useQuery({ queryKey: ["declutter", "drop-state", item.id], queryFn: () => fetchItemDropState(item.id), enabled: open });
  const listedOff = dropState.data ? dropPctOf(dropState.data) === 0 : false;
  // A lowest price at the price can't drop whatever the switch says, so it never reads "On".
  const atFloor = !!manage && !manage.drops_stopped && !listedOff && manage.floor_price_cents >= item.current_price_cents;
  const stopped = (manage?.drops_stopped ?? false) || listedOff || atFloor;
  // Area 06 M9 (11-18): with no lowest price there is nothing to drop toward; it read "On… never below your lowest price".
  const noFloor = state.isSuccess && state.data === null;
  const drops = useListingAction((on: boolean) => setListingDrops(item.id, on), stopped ? t("lp.m.tDropsOn") : t("lp.m.tDropsOff", { price: formatPrice(item.current_price_cents) }));
  // DEC-355: the drop step, and turning drops on where the lowest price sits at the price (asks for a lower one first).
  const pct = useDropChoice(item, manage?.floor_price_cents ?? null, stopped);
  // DEC-350: "free after N days" counts time on sale only (days paused left out), as the evening sweep does.
  const onSaleSince = useOnSaleSince(item, open);
  // DEC-379: Pause asks first (it closes buyers' open offers), as the bulk bar does.
  const [pauseAsk, setPauseAsk] = useState(false);
  const pause = useListingAction(() => pauseListing(item.id), t("lp.m.tPaused"), () => { setPauseAsk(false); close(); });
  const relist = useListingAction(() => relistListing(item.id), t("lp.m.tBack"), close);
  // A2-5: "Mark sold elsewhere" keeps the listing in the seller's history; Delete stays a withdraw.
  // F335: the toast names the listing and where it went (it stays under History in Selling, with Relist).
  const takeDown = useListingAction(() => (view === "sold" ? markSoldElsewhere(item.id) : withdrawItem(item.id)),
    view === "sold" ? t("lp.m.tSoldDone") : t("lp.m.tDeleted", { title: item.title }),
    () => { close(); if (view !== "sold") onDeleted?.(); });
  const busy = drops.isPending || pct.pending || pause.isPending || relist.isPending || takeDown.isPending;
  const paused = item.status === "paused";
  // A free item (20261027170717) has no price to change, no drops and no seller delivery: only pause, relist, take down.
  const free = item.current_price_cents === 0;

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o && view === "edit" && editDirty) { setLeaveTo("close"); return; }
        onOpenChange(o);
        if (!o) setView(startOn);
      }}
    >
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto" data-manage-listing="">
        <SheetHero title={t(view === "edit" ? "lp.m.tEdit" : view === "price" ? "lp.m.tPrice" : view === "sold" ? "lp.m.tSold" : view === "delete" ? "lp.m.tDelete" : "lp.m.tMenu")} />
        {view === "menu" && (
          <div className="space-y-3">
            <ListingSummary item={item} coverUrl={coverUrl} />
            {/* Audit 11-20 night #3: a paused listing has no Preview or Edit row; this says why and what to do. */}
            {/* DEC-364: the paused listing's one main action sits right here, not under every setting. */}
            {paused && deployed && <PutBackOnSale onClick={() => relist.mutate(undefined)} pending={relist.isPending} />}
            {paused && <p className="px-1 text-ds-13 text-muted-foreground" data-manage-paused-note="">{t("lp.m.pausedEdit")}</p>}
            {/* Audit 11-10 F336: 13 rows in one list; now grouped under Price, How it gets to buyers and Listing, with
                Delete last. A group whose rows all render nothing (a setting not deployed, shipping off) hides itself. */}
            <ul className={`${MANAGE_GROUP} [&:not(:has(li))]:hidden`}>
              {/* FTUD-127: a paused listing can be previewed too (the seller can still open its page). */}
              {item.status === "live" || paused ? (
              <li>
                <Link to={`/declutter/item/${item.id}?preview=buyer`} className={`${LIST_ROW_FLUSH} ${LIST_ROW_TINT}`} data-manage-preview="" onClick={close}>
                  <RowText title={t("lp.m.preview")}>{t("lp.m.previewBody")}</RowText>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
              ) : null}
              {/* Polish audit 11-27 #11: Share moved here from the Selling row's icon button (a live listing only). */}
              {item.status === "live" && (
              <li>
                <ListRow variant="flush" onClick={() => shareListing(item, "listings")} data-manage-share="" trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <RowText title={t("lp.m.share")}>{t("lp.m.shareBody")}</RowText>
                </ListRow>
              </li>
              )}
              {/* VD-10 (owner 2026-12-11): pay $1 for 1 day or $5 for 7 days to show first in Browse and search. */}
              <BumpRow item={item} rowClassName={ROW} />
              {/* Audit 1028 D1-1: a live listing can be edited (declutter_edit_listing; the owner's review rule). */}
              {item.status === "live" && (
              <li>
                <ListRow variant="flush" onClick={() => setView("edit")} disabled={busy} trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <RowText title={t("lp.m.tEdit")}>{t("lp.m.editBody")}</RowText>
                </ListRow>
              </li>
              )}
            </ul>
              {/* FTU-0853 / FTU-1195 / FTU-1776 (fix queue 12-03 Q3-43): about 16 rows, with trades, make-it-free and haul-away
                  under "Price". Now the everyday rows show first (Price: change it, drops; Listing: pause, sold, delete) and
                  the rest sit under "Selling extras", grouped as Offers and trades, If it doesn't sell, How it gets to buyers. */}
              {deployed && !free && (
              <ManageGroup title={t("lp.m.gPrice")}>
              <li>
                <ListRow variant="flush" onClick={() => setView("price")} disabled={busy} trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <RowText title={t("lp.m.changePrice")}>
                    {t("lp.m.now", { price: itemPriceLabel(item.current_price_cents) })}
                    {manage ? ` · ${t("lp.m.lowest", { price: formatPrice(manage.floor_price_cents) })}` : ""}
                  </RowText>
                </ListRow>
              </li>
              {/* Audit DC-5: the sell form's own words and direction, on = it drops (it said "Stop price drops", on = stopped). */}
              <li className={ROW}>
                <RowText title={t("lp.dropsSwitch")} id="manage-drops">
                  {noFloor ? t("lp.m.dropsNoFloor") : listedOff ? t("lp.m.dropsListedOff") : atFloor ? t("lp.m.dropsAtFloor") : stopped ? t("lp.m.dropsStopped", { price: itemPriceLabel(item.current_price_cents) }) : t("lp.m.dropsOn")}
                </RowText>
                <Switch
                  aria-labelledby="manage-drops"
                  checked={!stopped}
                  disabled={!manage || busy || (stopped && !pct.canDrop)}
                  onCheckedChange={(on) => (on && (listedOff || atFloor) ? pct.choose(listedOff ? DEFAULT_DROP_PCT : dropPctOf(dropState.data ?? {})) : drops.mutate(on))}
                />
              </li>
              {manage && pct.canDrop && (
              <li className={ROW}><div className="min-w-0 flex-1">
                <DropPctChips value={pct.askPct ?? (stopped ? 0 : dropPctOf(dropState.data ?? {}))} disabled={busy} onChoose={pct.choose} />
                {pct.floorAsk}
              </div></li>
              )}
              {/* FTUD-276: one explainer for every way to lower a price, folded so the group stays short. */}
              <LowerPriceWays />
              </ManageGroup>
              )}
              <ManageGroup title={t("lp.m.gListing")}>
              {deployed && !paused && (
              <li>
                <ListRow variant="flush" onClick={() => setPauseAsk(true)} disabled={busy} trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <RowText title={t("lp.m.pause")}>{t("lp.m.pauseBody")}</RowText>
                </ListRow>
                <PauseConfirm open={pauseAsk} pending={pause.isPending} onConfirm={() => pause.mutate(undefined)} onClose={() => setPauseAsk(false)} />
              </li>
              )}
              <li>
                <ListRow variant="flush" onClick={() => setView("sold")} disabled={busy} trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <RowText title={t("lp.m.soldElsewhere")}>{t("lp.m.soldBody")}</RowText>
                </ListRow>
              </li>
              <li>
                <ListRow variant="flush" onClick={() => setView("delete")} disabled={busy} trailing={<ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}>
                  <span className="flex-1 min-w-0"><span className="block text-ds-15 font-semibold text-[hsl(var(--alert,4_71%_41%))]">{t("lp.m.delete")}</span><span className="block text-ds-13 text-muted-foreground">{t("lp.m.takeDownBody")}</span></span>
                </ListRow>
              </li>
              </ManageGroup>
              {deployed && (
              <section className="space-y-3" data-manage-extras="">
                {/* The disclosure is a one-row grouped list, so it wears the same flush row as the groups above (listRowShared). */}
                <div className={MANAGE_GROUP}>
                <ListRow variant="flush" aria-expanded={extras} aria-controls={extrasId} onClick={() => setExtras((o) => !o)}
                  trailing={<ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${extras ? "rotate-180" : ""}`} aria-hidden />}>
                  <RowText title={t("lp.m.extras")}>{t("lp.m.extrasBody")}</RowText>
                </ListRow>
                </div>
                {extras && (
                <div id={extrasId} className="space-y-3">
                {!free && (
                <ManageGroup title={t("lp.m.gOffers")}>
              {autoOffer && <li className={ROW} data-manage-auto-offer="">{autoOffer}</li>}
              {/* Smart offers (owner 2026-10-29): Accept offers, Lowest you'll take (with Claude's suggestion), auto answers. */}
              <DeclutterOfferRules itemId={item.id} priceCents={item.current_price_cents} acceptsOffers={item.accepts_offers} floorCents={manage?.floor_price_cents ?? null} floorReady={state.isSuccess} rowClassName={ROW} />
              {/* Declutter trades (owner 10-31): this listing's own "Open to trades", beside Accept offers. */}
              <DeclutterTradeRules itemId={item.id} rowClassName={ROW} />
                </ManageGroup>
                )}
                <ManageGroup title={t("lp.m.gUnsold")}>
              {/* Owner 2026-10-29: renews every 30 days until it sells (free listings run in the same rounds). */}
              <KeepUpRow itemId={item.id} rowClassName={ROW} />
                {!free && (
              /* OWN-FREE: make it free after Never/7/14/21/30 days if unsold (only while it is live or paused and still priced). */
              <AutoFreeRow itemId={item.id} rowClassName={ROW}
                listing={{ title: item.title, startedAt: onSaleSince, priceCents: item.current_price_cents }} />
                )}
              {/* Owner 2026-11-20: haul-away is offered only when the seller turns this on (off by default).
                  DEC-375: free items too; a free item nobody claims is the likeliest haul-away case. */}
              <HaulAwayOptInRow itemId={item.id} rowClassName={ROW} />
                </ManageGroup>
                {!free && (
                <ManageGroup title={t("lp.m.gWays")}>
              <ItemDeliveryRow itemId={item.id} rowClassName={ROW} />
              {/* Shipping (Q2259): the box a small item ships in; testers only until the owner flips declutter_shipping. */}
              <ShipItRow itemId={item.id} small={item.delivery_size === "small"} category={item.category} rowClassName={ROW} />
                </ManageGroup>
                )}
                </div>
                )}
              </section>
              )}
          </div>
        )}
        {view === "edit" && <DeclutterEditListing item={item} onDone={close} onDirty={setEditDirty} onBack={() => (editDirty ? setLeaveTo("menu") : setView("menu"))} />}
        {view === "price" && !manage && (
          state.isError ? (
            <p role="alert" className="text-ds-13 text-[hsl(var(--alert,4_71%_41%))]">{declutterErrorMessage(state.error)}</p>
          ) : noFloor ? (
            // DEC-361: no lowest price saved: the editor opens with an empty lowest-price box, and saving sets one
            // (declutter_set_listing_price makes the missing row, 20261211004000).
            <div className="space-y-3" data-manage-no-floor="">
              <p className="text-ds-15">{t("lp.m.noFloorPrice")}</p>
              <PriceEditor item={item} floorCents={0} relist={paused && startOn === "price"}
                onBack={() => (startOn === "price" ? close() : setView("menu"))}
                onSaved={() => (startOn === "price" ? close() : setView("menu"))} />
            </div>
          ) : (
            <Skeleton className="h-40 w-full rounded-[20px]" />
          )
        )}
        {view === "price" && manage && (
          <PriceEditor
            item={item}
            floorCents={manage.floor_price_cents}
            initialCents={suggestDrop ? suggestedDropCents(item.current_price_cents, manage.floor_price_cents) : null}
            relist={paused && startOn === "price"}
            onBack={() => (startOn === "price" ? close() : setView("menu"))}
            onSaved={() => (startOn === "price" ? close() : setView("menu"))}
          />
        )}
        {(view === "sold" || view === "delete") && (
          <div className="space-y-4">
            <p className="text-ds-15">
              {view === "sold"
                ? t("lp.m.soldWords")
                : t("lp.m.takeDownWords")}
            </p>
            {/* FTUD-122: take down deletes the photos; pausing loses nothing, so offer it right here. */}
            {view === "delete" && item.status === "live" && (
              <div className="space-y-1" data-manage-pause-instead="">
                <InlineTextButton className="text-ds-14 font-semibold underline underline-offset-2" onClick={() => pause.mutate(undefined)} disabled={takeDown.isPending || pause.isPending}>
                  {t("lp.m.pauseInstead")}
                </InlineTextButton>
                <p className="text-ds-13 text-muted-foreground">{t("lp.m.pauseBodyKept")}</p>
              </div>
            )}
            <SheetFooter>
              <SheetSecondaryAction onClick={() => setView("menu")} disabled={takeDown.isPending}>
                {t("lp.pp.keep")}
              </SheetSecondaryAction>
              {view === "sold" ? (
                <SheetDestructiveAction onClick={() => takeDown.mutate(undefined)} disabled={takeDown.isPending}>
                  {takeDown.isPending ? t("lp.m.working") : t("lp.m.markSold")}
                </SheetDestructiveAction>
              ) : (
                <SheetDestructiveAction onClick={() => takeDown.mutate(undefined)} disabled={takeDown.isPending}>
                  {takeDown.isPending ? t("lp.m.deleting") : t("lp.m.delete")}
                </SheetDestructiveAction>
              )}
            </SheetFooter>
          </div>
        )}
      </SheetContent>
      <ConfirmSheet open={leaveTo !== null} onClose={() => setLeaveTo(null)} title={t("dset.leaveQ")} confirmLabel={t("dset.leave")} cancelLabel={t("dset.keepEditing")} testId="leave-edit-listing" plain
        onConfirm={() => { const to = leaveTo; setLeaveTo(null); setEditDirty(false); if (to === "menu") setView("menu"); else { onOpenChange(false); setView(startOn); } }}>
        {t("lp.ed.leaveBody")}
      </ConfirmSheet>
    </Sheet>
  );
}

function ListingSummary({ item, coverUrl }: { item: DeclutterItem; coverUrl: string | null }) {
  // The item page's read has no handovers column; read the ways the seller ticked when the row doesn't carry them.
  const read = useQuery({ queryKey: ["declutter", "handovers", item.id], queryFn: () => fetchItemHandovers(item.id), enabled: item.handovers === undefined });
  return (
    <div className="flex items-center gap-3 rounded-[20px] border border-border bg-card px-4 py-3">
      <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-photo-empty">
        {/* DA-15: the one missing-photo look, the category icon, under the photo as on every card. */}
        <PhotoPlaceholder icon={categoryIcon(item.category)} seed={item.category} className="absolute inset-0 h-full w-full" iconClassName="h-6 w-6" />
        {coverUrl && <FallbackImg src={coverUrl} alt="" className="relative h-full w-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ds-15 font-semibold">{item.title}</span>
        <span className="block truncate text-ds-13 text-muted-foreground">
          {[item.area_label, ...handoverWays(item, read.data)].filter(Boolean).join(" · ")}
        </span>
        {/* FTU-1223: buyers' cards show the fee-included price; say so beside the seller's own price. */}
        {item.current_price_cents > 0 && (
          <span className="block text-ds-13 text-muted-foreground" data-manage-buyers-pay="">
            {t("dsl.item.buyersPay", { amount: oneItemTotalDollars(item.current_price_cents) })}
          </span>
        )}
      </span>
      <span className="shrink-0 text-ds-15 font-bold tabular-nums text-[hsl(var(--burnt-sienna))]">{itemPriceLabel(item.current_price_cents)}</span>
    </div>
  );
}

function RowText({ title, children, id }: { title: string; children: React.ReactNode; id?: string }) {
  return (
    <span className="flex-1 min-w-0">
      <span id={id} className="block text-ds-15 font-semibold">{title}</span>
      <span className="block text-ds-13 text-muted-foreground">{children}</span>
    </span>
  );
}

function PriceEditor({
  item,
  floorCents,
  onBack,
  onSaved,
  relist = false,
  initialCents = null,
}: {
  item: DeclutterItem;
  floorCents: number;
  relist?: boolean;
  initialCents?: number | null;
  onBack: () => void;
  onSaved: () => void;
}) {
  const [price, setPrice] = useState(centsToDollars(initialCents ?? item.current_price_cents));
  // DEC-361: 0 = no lowest price saved yet; the box starts empty. FTUD-128: a lowest price at the price is how "no
  // lowest price" is saved (drops off, no counters), so that box starts empty too.
  const [floor, setFloor] = useState(floorCents > 0 && floorCents < item.current_price_cents ? centsToDollars(floorCents) : "");
  const [touched, setTouched] = useState(false);
  const priceCents = dollarsToCents(price);
  const floorC = priceEditorFloorCents(floor, priceCents);
  const problem =
    priceCents == null || priceCents < 100 || priceCents > 100_000
      ? t("lp.m.pBetween")
      : floorC != null && floorC >= 100 && floorC > priceCents
        ? t("lp.m.pUnder", { price: formatPrice(priceCents), floor: formatPrice(floorC) })
        : floorC == null || floorC < 100 || floorC > priceCents
        ? t("lp.m.pFloor")
        : null;
  // NIGHT-SELL-Sellinglist-6: a price typed under the lowest is said at once (not only on Save), with a one-tap fix,
  // so the seller isn't left to find the second box they never touched.
  const underFloor = priceCents != null && priceCents >= 100 && priceCents <= 100_000 && floorC != null && floorC >= 100 && floorC > priceCents;
  // FTU-0854: a price above the listed one is sent; the server takes it as the new listed price while no buyer has
  // acted on the listing (20261210230000), and refuses it with price_above_listed otherwise.
  const raising = priceCents != null && priceCents > item.price_cents && priceCents <= 100_000;
  const buyerSees = priceCents != null && priceCents >= 100 && priceCents <= 100_000 ? buyerPriceLabel(priceCents) : null;
  const save = useListingAction(
    async () => {
      await setListingPrice(item.id, priceCents!, floorC!);
      if (relist) await relistListing(item.id);
    },
    t(relist ? "lp.m.tBackAt" : "lp.m.tPriceSet", { price: priceCents ? formatPrice(priceCents) : "" }),
    onSaved,
  );
  const field = "flex h-[52px] items-center gap-1 rounded-[14px] border border-border bg-card px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring";
  const inputCls = "w-full bg-transparent text-ds-15 font-semibold text-[hsl(var(--burnt-sienna))] outline-none focus-visible:outline-none focus-visible:ring-0";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!problem) save.mutate(undefined);
      }}
    >
      <div className="space-y-2">
        <label htmlFor="manage-price" className="block text-ds-13 font-semibold">{t("lp.m.gPrice")}</label>
        <div className={field} data-field-edge="">
          <span className="text-ds-15 font-semibold text-[hsl(var(--burnt-sienna))]" aria-hidden>$</span>
          <input id="manage-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} aria-describedby={buyerSees ? "manage-price-buyers" : undefined} />
        </div>
        {/* DEC-365: buyers see one fee-included price (owner 11-27), so the box says what that is, live as it's typed. */}
        {buyerSees && <p id="manage-price-buyers" className="text-ds-13 text-muted-foreground" data-buyer-sees="">{t("lp.m.buyersPay", { price: buyerSees })}</p>}
      </div>
      <div className="space-y-2">
        <label htmlFor="manage-floor" className="block text-ds-13 font-semibold">{t("lp.m.lowestLabel")}</label>
        <div className={field} data-field-edge="">
          <span className="text-ds-15 font-semibold text-[hsl(var(--burnt-sienna))]" aria-hidden>$</span>
          <input id="manage-floor" inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} />
        </div>
        <p className="text-ds-13 text-muted-foreground">{t("lp.m.lowestBlank")} {t("lp.m.lowestNote")}</p>
      </div>
      <ShopSaleNote item={item} enabled={!relist} />
      {raising && !problem && (
        <p className="text-ds-13 text-muted-foreground" data-raise-note="">{t("lp.m.pRaise", { price: formatPrice(item.price_cents) })}</p>
      )}
      {(touched || underFloor) && problem && (
        <p role="alert" className="text-ds-13 text-[hsl(var(--alert,4_71%_41%))]">{problem}</p>
      )}
      {underFloor && (
        <InlineTextButton className="text-ds-14 font-semibold underline underline-offset-2" onClick={() => setFloor(price)}>
          {t("lp.m.alsoSet", { price: formatPrice(priceCents ?? 0) })}
        </InlineTextButton>
      )}
      <SheetFooter>
        <SheetSecondaryAction type="button" onClick={onBack} disabled={save.isPending}>
          {t("lp.m.back")}
        </SheetSecondaryAction>
        <SheetPrimaryAction type="submit" disabled={save.isPending}>
          {save.isPending ? t("lp.f.saving") : relist ? t("lp.m.relistAt") : t("lp.m.savePrice")}
        </SheetPrimaryAction>
      </SheetFooter>
    </form>
  );
}

/**
 * The seller's own card on the item page (board 158): live -> "Manage
 * listing"; paused -> Relist / Relist at a new price.
 */
export function SellerListingPanel({ item, coverUrl, onDeleted }: { item: DeclutterItem; coverUrl: string | null; onDeleted?: () => void }) {
  const [open, setOpen] = useState<null | "menu" | "price">(null);
  const relist = useListingAction(() => relistListing(item.id), t("lp.m.tBack"));
  const paused = item.status === "paused";
  // A free item (20261027170717) has no price and no drops (B106 found "Change the price, stop the drops" on one).
  const free = item.current_price_cents === 0;
  // DEC-073: price drops are opt-in; the line only says "stop the drops" when they are on.
  const drops = useQuery({ queryKey: ["declutter", "drop-state", item.id], queryFn: () => fetchItemDropState(item.id), enabled: !paused && !free });
  const dropsOn = drops.data ? dropPctOf(drops.data) > 0 && drops.data.drops_stopped !== true : null;
  return (
    <section className="space-y-2" aria-label={t("lp.m.yours")} data-seller-panel={item.status}>
      <div className="rounded-[20px] border border-border bg-card px-4 py-4 space-y-3">
        <div>
          <p className="text-ds-17 font-bold">{t(paused ? "lp.m.paused" : free ? "lp.m.freeUp" : "lp.m.forSale")}</p>
          <p className="text-ds-13 text-muted-foreground" data-seller-panel-line="">
            {paused
              ? free ? t("lp.m.hidFree") : t("lp.m.hidPaid")
              : free ? t("lp.m.lineFree") : dropsOn === null ? t("lp.m.linePlain") : dropsOn ? t("lp.m.linePaid") : t("lp.m.lineDropsOff")}
          </p>
        </div>
        {/* Owner 11-14 (Depop/Vinted audit item 9): the owner's own actions ride the item page's bottom bar on a phone
            (fixed, safe-area aware; the dock yields, as on a buyer's Make offer / Buy now), in the card wider. The one
            primary is on the right (owner 11-01 app-wide rule). */}
        <StickyActionBar label={t("lp.m.yours")} data-seller-bar="" spacer={false}>
          {paused ? (
            <>
              {!free && (
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setOpen("price")} disabled={relist.isPending}>
                {t("lp.m.relistNew")}
              </Button>
              )}
              <Button type="button" size="sm" className="rounded-full" onClick={() => relist.mutate(undefined)} disabled={relist.isPending}>
                {relist.isPending ? t("lp.m.relisting") : t("lp.m.relist")}
              </Button>
            </>
          ) : (
            // Area 06b L2: Manage listing is the seller's one action here, so it is the filled primary.
            <Button type="button" size="sm" className="rounded-full" data-manage-listing="" onClick={() => setOpen("menu")}>
              {t("lp.m.tMenu")}
            </Button>
          )}
        </StickyActionBar>
        {/* Q2426: share only a listing buyers can open now, never a paused one. */}
        {!paused && (
          // Audit 11-30 #42: the Facebook line rides inside the share card (one block, not two).
          <div className="border-t border-border pt-3">
            <ShareListingRow item={item} lead={<>{t("lp.m.fb")} {free ? t("lp.m.fbFree") : t("lp.m.fbPaid")}</>} />
          </div>
        )}
      </div>
      {paused && (
        <p className="px-1 text-ds-13 text-muted-foreground">{t(free ? "lp.m.relistNoteFree" : "lp.m.relistNote")}</p>
      )}
      {open && (
        <ManageListingSheet
          key={open}
          item={item}
          coverUrl={coverUrl}
          open
          startOn={open}
          // Audit 12-1 #38: the same Auto-offer row as from Selling's chevron (live priced listings, as DeclutterHomeView gates it).
          autoOffer={item.status === "live" && item.current_price_cents >= 200 ? <ItemPageAutoLikerOfferRow item={item} /> : undefined}
          onDeleted={onDeleted}
          onOpenChange={(o) => {
            if (!o) setOpen(null);
          }}
        />
      )}
    </section>
  );
}
