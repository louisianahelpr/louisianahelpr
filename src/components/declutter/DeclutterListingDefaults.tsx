/**
 * Declutter settings' "Listing defaults" (owner 2026-10-30): what a NEW listing starts with, on the account
 * (src/lib/declutter/sellerDefaults.ts, the same record the sell form reads and saves). A listing already up keeps
 * what it has. A failed read shows the retry, never the app's defaults, so a Save can never write defaults over
 * choices we simply failed to read.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { Switch } from "@/components/ui/switch";
import { useFeature } from "@/hooks/useFeature";
import { DROP_PCT_CHOICES, dropStepCents } from "@/lib/declutter/priceDrop";
import { formatPrice } from "@/lib/declutter/formatPrice";
import { SELLER_DEFAULTS, fetchSellerDefaults, saveSellerDefaults, type SellerDefaults } from "@/lib/declutter/sellerDefaults";
import { fetchDeliveryOnlyListings, stopMySellerDeliveryAs, type DeliverOffChoice } from "@/lib/declutter/stopSellerDelivery";
import type { MySellerDelivery } from "@/lib/declutter/sellerDelivery";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { AutoFreeChoice } from "./AutoFreeRow";
import { BundleDiscountCard, bundleRuleKey, useBundleRule } from "./BundleDiscountCard";
import { setBundleDiscount } from "@/lib/declutter/bundle";
import { bundleErrorMessage } from "@/lib/declutter/bundleErrors";
import { SellerDeliveryDetails, type DeliveryBinding } from "./SellerDeliverySettings";
import { ChipGroup } from "./DeclutterSellSteps";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { keepUpSettingLine } from "./KeepUpRow";
import { SELLER_WAYS, SellWayTiles, wayTitle } from "./SellHandoverChoices";
import { OffersForAllListings } from "./DeclutterOffersForAll";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";


/** The everyday choices; a saved share that is none of these (from a typed lowest price) is added so it stays selected. */
const FLOOR_CHOICES = [25, 40, 50, 60, 75];

/** V-248: the price the drop example uses. */
const EXAMPLE_CENTS = 2000;

function floorOptions(current: number) {
  return [...new Set([...FLOOR_CHOICES, current])].sort((a, b) => a - b).map((p) => ({ value: String(p), label: `${p}%` }));
}

const same = (a: SellerDefaults, b: SellerDefaults) =>
  a.keepUp === b.keepUp && a.acceptsOffers === b.acceptsOffers && (a.acceptsTrades === true) === (b.acceptsTrades === true) && a.drops === b.drops && a.dropPct === b.dropPct && a.floorPct === b.floorPct && a.freeAfterDays === b.freeAfterDays
  && a.handovers.length === b.handovers.length && a.handovers.every((w) => b.handovers.includes(w));

/** `tickMeetup` (FTUD-185): opened from "Choose a safe meeting spot", Safe meeting spot starts ticked (unsaved until Save). */
export function ListingDefaultsCard({ userId, onUnsaved, tickMeetup = false }: { userId: string; onUnsaved?: (unsaved: boolean) => void; tickMeetup?: boolean }) {
  const saved = useQuery({ queryKey: ["declutter", "seller-defaults", userId], queryFn: () => fetchSellerDefaults(userId) });
  if (saved.isLoading) return <p role="status" className="rounded-[20px] border border-border bg-card p-4 text-ds-13 text-muted-foreground">{t("lp.f.loading")}</p>;
  if (saved.isError) return <ErrorState variant="inline" title={t("lp.ld.loadFail")} body={declutterErrorMessage(saved.error)} onRetry={() => void saved.refetch()} />;
  return <ListingDefaultsForm userId={userId} current={saved.data ?? SELLER_DEFAULTS} onUnsaved={onUnsaved} tickMeetup={tickMeetup} />;
}

/**
 * Price drops, keep it up, offers, trades and make it free (Declutter settings; the one-time setup no longer asks them,
 * F124). F125 (UI audit 11-09): plain words: "Lowers 5% each evening", "Lowest price" as a share of the asking price.
 */
export function ListingChoiceFields({ draft, change, idPrefix = "defaults" }: { draft: SellerDefaults; change: (patch: Partial<SellerDefaults>) => void; idPrefix?: string }) {
  return (<>
      <div className="flex items-start gap-3">
        <label htmlFor={`${idPrefix}-drops`} className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold text-foreground">{t("lp.dropsSwitch")}</span>
          <span className="block text-ds-13 text-muted-foreground">
            {draft.drops ? t("lp.ld.dropsOn", { pct: draft.dropPct }) : t("lp.ld.dropsOff")}
          </span>
        </label>
        <Switch id={`${idPrefix}-drops`} checked={draft.drops} onCheckedChange={(v) => change({ drops: v === true })} />
      </div>
      {draft.drops && (<>
        <ChipGroup label={t("lp.ld.howMuch")} options={DROP_PCT_CHOICES.map((p) => ({ value: String(p), label: `${p}%` }))} value={String(draft.dropPct)} onChange={(v) => change({ dropPct: Number(v) })} compact />
        <div className="space-y-2">
          <ChipGroup label={t("lp.ld.lowest")} options={floorOptions(draft.floorPct)} value={String(draft.floorPct)} onChange={(v) => change({ floorPct: Number(v) })} compact />
          <p className="text-ds-13 text-muted-foreground" data-floor-words="">{t("lp.ld.floorWords", { pct: draft.floorPct })}</p>
          {/* V-248: the two choices in dollars, the sweep's own rounding (dropStepCents), so a seller can picture them. */}
          <p className="text-ds-13 text-muted-foreground" data-drop-example="">{t("lp.ld.dropExample", { price: formatPrice(EXAMPLE_CENTS), first: formatPrice(dropStepCents(EXAMPLE_CENTS, draft.dropPct)), lowest: formatPrice(Math.round((EXAMPLE_CENTS * draft.floorPct) / 100)) })}</p>
        </div>
      </>)}
      <div className="flex items-start gap-3">
        {/* Area 06b L7: the words are a label too, so the whole row toggles (the 31px switch alone was the only target). */}
        <label htmlFor={`${idPrefix}-keep-up-switch`} className="min-w-0 flex-1" data-keep-up-label="">
          <span id={`${idPrefix}-keep-up`} className="block text-ds-15 font-semibold text-foreground">{t("lp.keepUpTitle")}</span>
          <span className="block text-ds-13 text-muted-foreground">{keepUpSettingLine(draft.keepUp)}</span>
        </label>
        <Switch id={`${idPrefix}-keep-up-switch`} aria-labelledby={`${idPrefix}-keep-up`} checked={draft.keepUp} onCheckedChange={(v) => change({ keepUp: v === true })} />
      </div>
      <div className="flex items-start gap-3">
        <label htmlFor={`${idPrefix}-offers`} className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold text-foreground">{t("lp.ld.offersTitle")}</span>
          <span className="block text-ds-13 text-muted-foreground">{draft.acceptsOffers ? t("lp.ld.offersOn") : t("lp.ld.offersOff")}</span>
        </label>
        <Switch id={`${idPrefix}-offers`} checked={draft.acceptsOffers} onCheckedChange={(v) => change({ acceptsOffers: v === true })} />
      </div>
      {/* Declutter trades (owner 10-31): a new listing's "Open to trades", OFF unless the seller turns it on here. */}
      <div className="flex items-start gap-3" data-trades-default="">
        <label htmlFor={`${idPrefix}-trades`} className="min-w-0 flex-1">
          <span className="block text-ds-15 font-semibold text-foreground">{t("lp.ld.tradesTitle")}</span>
          <span className="block text-ds-13 text-muted-foreground">{draft.acceptsTrades === true ? t("lp.ld.tradesOn") : t("lp.ld.tradesOff")}</span>
        </label>
        <Switch id={`${idPrefix}-trades`} checked={draft.acceptsTrades === true} onCheckedChange={(v) => change({ acceptsTrades: v === true })} />
      </div>
      <AutoFreeChoice days={draft.freeAfterDays} onChange={(days) => change({ freeAfterDays: days })} />
  </>);
}

function ListingDefaultsForm({ userId, current, onUnsaved, tickMeetup = false }: { userId: string; current: SellerDefaults; onUnsaved?: (unsaved: boolean) => void; tickMeetup?: boolean }) {
  const qc = useQueryClient();
  const sellerDeliveryOpen = useFeature("declutter_seller_delivery");
  // Only what the seller changed is held here, so a refetch of the saved row never wipes an edit and an untouched
  // field always shows what is saved. Helpr delivery is not a seller's choice any more (SELLER_WAYS, DC-4).
  const base: SellerDefaults = { ...current, handovers: current.handovers.filter((w) => SELLER_WAYS.includes(w)) };
  const [edits, setEdits] = useState<Partial<SellerDefaults>>(() =>
    tickMeetup && !base.handovers.includes("meetup") ? { handovers: [...base.handovers, "meetup"] } : {});
  const draft: SellerDefaults = { ...base, ...edits };
  const change = (patch: Partial<SellerDefaults>) => setEdits((e) => ({ ...e, ...patch }));
  const shown = SELLER_WAYS.filter((w) => w !== "seller_delivery" || sellerDeliveryOpen);
  const noWay = !draft.handovers.some((w) => shown.includes(w));
  // A3-91: the bundle discount waits for this card's Save like every other field here (undefined = untouched).
  const [bundlePick, setBundlePick] = useState<number | null | undefined>(undefined);
  const bundleRule = useBundleRule();
  const bundleDirty = bundlePick !== undefined && bundlePick !== (bundleRule.data ?? null);
  // FTUD-27: while "I'll deliver" is ticked, its price and times (SellerDeliveryDetails below) save with this card's Save.
  const delivering = sellerDeliveryOpen && draft.handovers.includes("seller_delivery");
  const deliverySave = useRef<(() => Promise<MySellerDelivery>) | null>(null);
  const [delivery, setDelivery] = useState<DeliveryBinding | null>(null);
  const onDeliveryState = useCallback((d: DeliveryBinding) => setDelivery(d), []);
  const deliveryDirty = delivering && delivery !== null && delivery.dirty;
  const deliveryBlocked = delivering && delivery !== null && !delivery.ok;
  const unsaved = !same(draft, base) || bundleDirty || deliveryDirty;
  // LEAD-DELIVER-OFF-ALL (owner 2026-10-31): unticking "I'll deliver" here also stops delivery on the listings already
  // up (orders already placed keep theirs). Ticking it again changes only what new listings start with.
  const deliverOff = base.handovers.includes("seller_delivery") && !draft.handovers.includes("seller_delivery");
  // FTUD-28: the live listings whose only way is "I'll deliver", listed before Save; the seller picks what they become.
  const affected = useQuery({ queryKey: ["declutter", "delivery-only-listings", userId], queryFn: () => fetchDeliveryOnlyListings(userId), enabled: deliverOff });
  const [offChoice, setOffChoice] = useState<DeliverOffChoice | null>(null);
  const affectedList = deliverOff ? affected.data ?? [] : [];
  const offUnanswered = deliverOff && (affected.isPending || affected.isError || (affectedList.length > 0 && offChoice === null));
  const save = useMutation({
    mutationFn: async () => {
      // Lead review 2026-10-31: the stop runs FIRST and also takes I'll deliver off the saved default in the same
      // transaction (declutter_stop_my_seller_delivery, 20261031183416), so a failed save after it can never leave the default off
      // while live listings still offer delivery. If the stop fails, nothing is saved and the error is shown.
      // FTUD-28: with the seller's own choice for the delivery-only listings (porch when there are none).
      const stopped = deliverOff ? await stopMySellerDeliveryAs(offChoice ?? "porch", affectedList) : null;
      // FTUD-27: delivery's price and times first, so the tick is never saved while buyers can't see delivery.
      if (deliveryDirty && deliverySave.current) await deliverySave.current();
      const done = await saveSellerDefaults(userId, draft);
      if (done && bundleDirty) {
        try {
          await setBundleDiscount(bundlePick ?? null);
        } catch (e) {
          throw Object.assign(new Error("bundle_save_failed"), { bundleError: e });
        }
      }
      return { done, stopped };
    },
    onSuccess: ({ done, stopped }) => {
      if (stopped) void qc.invalidateQueries({ queryKey: ["declutter"] });
      if (!done) {
        toast.error(t("lp.ld.saveFail"));
        return;
      }
      // FTUD-28: with delivery-only listings, the toast says what the seller picked for them, not "now pickup".
      const chosen = stopped && affectedList.length > 0 && offChoice ? t(`lp.ld.savedOff.${offChoice}`) : null;
      toast(chosen ?? (stopped ? t(stopped === 1 ? "lp.ld.savedStop1" : "lp.ld.savedStopN", { n: stopped }) : t("lp.ld.saved")));
      // DEC-371: show the saved choices at once, then read the stored row back.
      qc.setQueryData<SellerDefaults>(["declutter", "seller-defaults", userId], draft);
      void qc.invalidateQueries({ queryKey: ["declutter", "seller-defaults", userId] });
      setEdits({});
      if (bundleDirty) {
        qc.setQueryData(bundleRuleKey(userId), bundlePick ?? null);
        void qc.invalidateQueries({ queryKey: ["declutter", "bundle-rule"] });
      }
      setBundlePick(undefined);
      setOffChoice(null);
    },
    onError: (err) => {
      // The stop may have gone through before a failed save: re-read the listings and the saved default.
      if (deliverOff) void qc.invalidateQueries({ queryKey: ["declutter"] });
      const bundleError = (err as { bundleError?: unknown }).bundleError;
      // The listing defaults saved; only the bundle discount did not: say that, and keep the pick to try again.
      if (bundleError !== undefined) {
        qc.setQueryData<SellerDefaults>(["declutter", "seller-defaults", userId], draft);
        setEdits({});
        toast.error(bundleErrorMessage(bundleError));
        return;
      }
      toast.error(declutterErrorMessage(err));
    },
  });
  useLeaveWarning(unsaved && !save.isPending);
  // Walk 3 DS3-16 (12-1): the page's Back asks before leaving while this card holds an unsaved change.
  useEffect(() => { onUnsaved?.(unsaved); return () => onUnsaved?.(false); }, [unsaved, onUnsaved]);
  return (<>
    <div className="space-y-5 rounded-[20px] border border-border bg-card p-4" data-listing-defaults="">
      <p className="text-ds-13 text-muted-foreground">
        {t("lp.ld.intro")}
      </p>
      {/* FTU-0868: how buyers can get it comes first; it decides whether meet spots and meetup times matter at all. */}
      <div className="space-y-2" role="group" aria-labelledby="defaults-ways" data-defaults-ways="">
        <p id="defaults-ways" className="text-ds-14 font-semibold text-foreground">{t("lp.ld.waysHead")}</p>
        <SellWayTiles shown={shown} ways={draft.handovers} setWays={(w) => change({ handovers: w })} onSettingsPage />
        {deliverOff && <p role="note" className="text-ds-13 text-foreground" data-deliver-off-all="">{t("lp.ld.deliverOff")}</p>}
        {deliverOff && affected.isError && (
          <ErrorState variant="inline" title={t("lp.ld.offLoadFail")} body={declutterErrorMessage(affected.error)} onRetry={() => void affected.refetch()} />
        )}
        {deliverOff && affectedList.length > 0 && (
          // FTUD-28: never quietly porch pickup at home: these listings are named and the seller picks.
          <div className="space-y-2 rounded-[16px] border border-border p-3" role="group" aria-labelledby="deliver-off-q" data-deliver-off-listings="">
            <p id="deliver-off-q" className="text-ds-14 font-semibold text-foreground">
              {affectedList.length === 1 ? t("lp.ld.offQ1") : t("lp.ld.offQN", { n: affectedList.length })}
            </p>
            <ul className="list-disc space-y-0.5 pl-5 text-ds-13 text-foreground">
              {affectedList.map((l) => <li key={l.id} className="[overflow-wrap:anywhere]" data-deliver-off-listing={l.id}>{l.title}</li>)}
            </ul>
            <div role="radiogroup" aria-labelledby="deliver-off-q" className="flex flex-wrap gap-2">
              <ChoicePill selected={offChoice === "porch"} onClick={() => setOffChoice("porch")}>{wayTitle("porch")}</ChoicePill>
              <ChoicePill selected={offChoice === "meetup"} onClick={() => setOffChoice("meetup")}>{wayTitle("meetup")}</ChoicePill>
              <ChoicePill selected={offChoice === "take_down"} onClick={() => setOffChoice("take_down")}>{t("lp.ld.offTakeDown")}</ChoicePill>
            </div>
          </div>
        )}
      </div>
      <ListingChoiceFields draft={draft} change={change} />
      {/* LEAD-BUNDLE-DROPDOWN: directly under the free-after row, in its own panel (it applies to all the seller's
          listings). A3-91: it saves with this card's Save, like every field here. */}
      {/* FTUD-189: the bundle discount changes listings already up, so it sits apart, under its own heading. */}
      <div className="space-y-2 border-t border-border pt-4" role="group" aria-labelledby="defaults-all-listings" data-defaults-all-listings="">
        <p id="defaults-all-listings" className="text-ds-14 font-semibold text-foreground">{t("lp.ld.allHead")}</p>
        <BundleDiscountCard pick={bundlePick} onPick={setBundlePick} disabled={save.isPending} />
      </div>
      {/* Area 06b M5 (design audit 11-18): Save sat about three screens below the first field. While there are unsaved
          changes the Save row sticks above the bottom bar, so it is in view wherever the edit was made. DSE-10: 8px from
          the scroller's own edge, which already clears the dock (bottom-safe-nav counted it twice). */}
      <div className={`flex flex-wrap items-center gap-3 ${unsaved ? "sticky bottom-2 z-10 -mx-4 rounded-2xl border border-border bg-card px-4 py-3 shadow-md" : ""}`}
        data-defaults-save-bar={unsaved ? "sticky" : ""}>
        {/* V-244 (audit 12-03): a tiny greyed Save at the end of a long page read as broken. It is full size, and at rest
            a line says nothing is waiting, so the grey reads as "saved", not "off". */}
        <Button type="button" disabled={save.isPending || noWay || !unsaved || offUnanswered || deliveryBlocked} onClick={() => save.mutate()}>
          {save.isPending ? t("lp.f.saving") : t("lp.ld.save")}
        </Button>
        {noWay && <p role="note" className="text-ds-13 font-semibold text-foreground" data-defaults-no-way="">{t("lp.ld.noWay")}</p>}
        {!noWay && deliverOff && affectedList.length > 0 && offChoice === null && <p role="note" className="text-ds-13 font-semibold text-foreground" data-defaults-off-pick="">{t("lp.ld.offPick")}</p>}
        {!noWay && deliveryBlocked && delivery?.missing && <p role="note" className="text-ds-13 font-semibold text-foreground" data-defaults-delivery-missing="">{delivery.missing}</p>}
        {unsaved && !noWay && !save.isPending && <p role="note" className="text-ds-13 font-semibold text-foreground" data-defaults-unsaved="">{t("lp.ld.unsaved")}</p>}
        {!unsaved && !noWay && !save.isPending && <p role="note" className="text-ds-13 text-muted-foreground" data-defaults-all-saved="">{t("lp.ld.allSaved")}</p>}
      </div>
    </div>
    {/* FTU-0869: what acts at once sits outside the Save card. LEAD-DELIVER-TWICE: the delivery price and times (their
        own Save) open under the card while "I'll deliver" is ticked; the offers switch for listings already up after. */}
    {delivering && <SellerDeliveryDetails bind={{ ref: deliverySave, onState: onDeliveryState }} />}
    <OffersForAllListings userId={userId} />
  </>);
}

/**
 * NIGHT-SET-Declutterse-8 (settings audit 10-30): edits used to vanish without a word on leaving. A closing tab gets
 * the browser's own "leave this page?"; leaving inside the app (this router cannot hold a navigation) says the
 * changes were not saved. Saved or untouched, nothing is said.
 */
function useLeaveWarning(unsaved: boolean) {
  const pending = useRef(unsaved);
  pending.current = unsaved;
  useEffect(() => {
    if (!unsaved) return;
    const warnNow = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warnNow);
    return () => window.removeEventListener("beforeunload", warnNow);
  }, [unsaved]);
  useEffect(() => () => {
    if (pending.current) toast(t("lp.ld.leftUnsaved"));
  }, []);
}
