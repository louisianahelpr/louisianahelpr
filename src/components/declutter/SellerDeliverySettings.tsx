/**
 * The seller's "I can deliver" settings (migration 20261027153244; switch
 * declutter_seller_delivery; docs/specs/declutter-seller-delivery.md), on the
 * Selling tab, and the per-item switch in Manage listing.
 *
 * The server keeps every rule (declutter_set_seller_delivery: free ($0) or a
 * whole-dollar rate inside the caps, with an optional "free on orders of $X or
 * more" (owner 2026-10-27), one of the distances; declutter_set_delivery_schedule:
 * windows at least one slot long, days off within a year). The caps and
 * choices shown come from the answer's `rules`, so the screen never says a
 * number the server does not use.
 */
import { wholeDollarsBox, wholeDollarsShown, wholeDollarsTyped } from "@/lib/moneyInput";
import { useEffect, useState, type MutableRefObject } from "react";
import { useReportUnsaved } from "./settingsUnsaved";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CardDisclosureHeader } from "@/components/ui/CardDisclosureHeader";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { Switch } from "@/components/ui/switch";
import { useFeature } from "@/hooks/useFeature";
import {
  SELLER_DELIVERY_RULES,
  deliveryTermsLabel,
  fetchMySellerDelivery,
  freeOverIsValid,
  rateIsValid,
  saveDeliverySchedule,
  saveSellerDelivery,
  setItemSellerDelivery,
  type DeliveryWindow,
  type MySellerDelivery,
} from "@/lib/declutter/sellerDelivery";
import { sellerDeliveryErrorMessage } from "@/lib/declutter/sellerDeliveryErrors";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { ErrorState } from "@/components/ui/ErrorState";
import { dayOffBounds, dayOffLabel, withDayOff } from "@/lib/declutter/daysOff";
import { PickupTimesEditor } from "./DeclutterPickupTimes";
import { Input } from "@/components/ui/input";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

/** The seller's delivery read's key (Declutter settings waits on it too, so the page paints once). */
export const MY_SELLER_DELIVERY_KEY = ["declutter", "my-seller-delivery"] as const;
const KEY = MY_SELLER_DELIVERY_KEY;
const FIRST_WINDOW: DeliveryWindow = { weekday: 6, starts: "09:00", ends: "12:00" };

/**
 * FTUD-27 (12-11): on Declutter settings, ticking "I'll deliver" and tapping the card's one Save only saved the tick;
 * delivery itself needed the form's own "Save delivery" below. Bound to that card, the form shows no Save of its own:
 * the card's Save runs `save` (the schedule, then delivery ON with the price), and its state says whether there is
 * anything to save (`dirty`), whether it can be (`ok`) and what is still missing (`missing`).
 */
export type DeliveryBinding = { dirty: boolean; ok: boolean; missing: string | null };
export type DeliveryBind = { ref: MutableRefObject<(() => Promise<MySellerDelivery>) | null>; onState: (s: DeliveryBinding) => void };

/** The seller's settings, read only while the switch is on for them. */
function useMySellerDelivery(on: boolean) {
  return useQuery({ queryKey: KEY, queryFn: fetchMySellerDelivery, enabled: on });
}

/**
 * One line for the closed card: "Off", or "On · $20 delivery · up to 10 miles",
 * "On · Free delivery · ...", "On · Free delivery on $50+, otherwise $10 · ..." (owner 2026-10-27).
 */
function sellerDeliverySummary(s: MySellerDelivery | undefined): string {
  if (!s?.enabled || s.rate_cents === null || s.rate_cents === undefined) return t("lp.sd.offSummary");
  return t("lp.sd.onSummary", { terms: deliveryTermsLabel(s.rate_cents, s.free_over_cents ?? null), miles: s.radius_miles });
}

/** Whole dollars typed into a box ("50"), as cents, or NaN. */
const dollarsToCents = (v: string, digits: number) => {
  const whole = wholeDollarsTyped(v);
  return whole !== "" && whole.length <= digits ? Number(whole) * 100 : NaN;
};

/** The card in Declutter settings (and the sell form's off notice). Renders nothing while the switch is off for this member. */
export function SellerDeliveryCard() {
  const on = useFeature("declutter_seller_delivery");
  const mine = useMySellerDelivery(on);
  const [open, setOpen] = useState(false);
  if (!on) return null;
  // NIGHT-SET-Declutterse-1: a failed read says so, with Try again.
  if (mine.isError) return <ErrorState variant="inline" title={t("lp.sd.loadFailed")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />;
  return (
    <section className="rounded-2xl border border-border bg-card" aria-label={t("lp.sd.yourDelivery")} data-seller-delivery-card="">
      <CardDisclosureHeader icon={Truck} title={t("lp.sd.title")} open={open} onToggle={() => setOpen((o) => !o)}
        summary={mine.isLoading ? t("lp.sd.loading") : sellerDeliverySummary(mine.data)} />
      {open && mine.data && <SellerDeliveryForm current={mine.data} onDone={() => setOpen(false)} />}
    </section>
  );
}

/**
 * LEAD-DELIVER-TWICE (owner 2026-10-31): on Declutter settings the one delivery control is the "I'll deliver" tick in
 * Listing defaults; while it is ticked, the price, distance, times and days off open right under it (this), with no
 * second "I can deliver" row or on/off switch of its own: saving it turns delivery on with those terms.
 * Guard: src/components/declutter/declutterSettings.test.tsx.
 */
export function SellerDeliveryDetails({ bind }: { bind?: DeliveryBind } = {}) {
  const on = useFeature("declutter_seller_delivery");
  const mine = useMySellerDelivery(on);
  if (!on) return null;
  // The card's own retry line (NIGHT-SET-Declutterse-1), for this read too.
  const readFailed = mine.isError;
  if (readFailed) return <ErrorState variant="inline" title={t("lp.sd.loadFailed")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />;
  if (!mine.data) return <p role="status" className="text-ds-13 text-muted-foreground">{t("lp.sd.loading")}</p>;
  return (
    <div role="group" aria-label={t("lp.sd.priceAndTimes")} data-seller-delivery-details=""
      className="rounded-[16px] border border-border bg-card">
      <SellerDeliveryForm current={mine.data} onDone={() => undefined} embedded bind={bind} />
    </div>
  );
}

function SellerDeliveryForm({ current, onDone, embedded = false, bind }: { current: MySellerDelivery; onDone: () => void; embedded?: boolean; bind?: DeliveryBind }) {
  const qc = useQueryClient();
  const rules = current.rules ?? SELLER_DELIVERY_RULES;
  // Embedded under the ticked "I'll deliver": delivery is what the tick means, so there is no switch to turn it on.
  const [enabled, setEnabled] = useState(embedded ? true : current.enabled);
  // Free delivery, or a set price (owner 2026-10-27). A set price may be free on bigger orders.
  const [priceMode, setPriceMode] = useState<"free" | "paid">(current.rate_cents === 0 ? "free" : "paid");
  const [rate, setRate] = useState(current.rate_cents ? String(current.rate_cents / 100) : "");
  const [freeOverOn, setFreeOverOn] = useState(current.free_over_cents != null);
  const [freeOver, setFreeOver] = useState(current.free_over_cents ? String(current.free_over_cents / 100) : "");
  const [radius, setRadius] = useState(current.radius_miles || rules.radius_default_miles);
  const [windows, setWindows] = useState<DeliveryWindow[]>(current.windows.length ? current.windows : [FIRST_WINDOW]);
  const [daysOff, setDaysOff] = useState<string[]>(current.days_off);
  const [newDay, setNewDay] = useState("");
  useEffect(() => { setDaysOff(current.days_off); }, [current.days_off]);
  // FTUD-187: changed delivery terms not yet saved hold Declutter settings' Back.
  const snapshot = JSON.stringify({ enabled, priceMode, rate, freeOverOn, freeOver, radius, windows, daysOff });
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  useReportUnsaved("seller-delivery", snapshot !== savedSnapshot);
  const rateCents = priceMode === "free" ? rules.free_rate_cents : dollarsToCents(rate, 3);
  const freeOverCents = priceMode === "paid" && freeOverOn ? dollarsToCents(freeOver, 5) : null;
  const rateOk = rateIsValid(rateCents, rules) && (priceMode === "free" || rateCents > 0);
  const freeOverOk = freeOverIsValid(freeOverCents, rateCents, rules);
  const formOk = rateOk && freeOverOk;
  const min = rules.rate_min_cents / 100;
  const max = rules.rate_max_cents / 100;
  // Audit #35 (2026-10-28): Save sat disabled with nothing saying why. With delivery on, the one thing
  // still missing is said beside the button; with it off there is nothing to fill in.
  const missing = !enabled || formOk
    ? null
    : !rateOk
      ? (rate.trim() ? t("lp.sd.rateBad", { min, max }) : t("lp.sd.rateMissing"))
      : freeOver.trim()
        ? t("lp.sd.freeOverBad", { min: rules.free_over_min_cents / 100 })
        : t("lp.sd.freeOverMissing");
  /**
   * Turning delivery OFF saves only that. The server still checks the price it is sent
   * (declutter_set_seller_delivery), so an off save keeps what you typed when it is valid,
   * else the price you had saved, else free; the schedule (hidden while off) is left as it was.
   */
  const offTerms = (): { rate: number; freeOver: number | null } => {
    if (formOk) return { rate: rateCents, freeOver: freeOverCents };
    const saved = current.rate_cents;
    if (saved != null && rateIsValid(saved, rules)) {
      const fo = current.free_over_cents ?? null;
      return { rate: saved, freeOver: freeOverIsValid(fo, saved, rules) ? fo : null };
    }
    return { rate: rules.free_rate_cents, freeOver: null };
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!enabled) {
        const terms = offTerms();
        return saveSellerDelivery(false, terms.rate, radius, terms.freeOver);
      }
      await saveDeliverySchedule(windows, daysOff);
      return saveSellerDelivery(enabled, rateCents, radius, freeOverCents);
    },
    onSuccess: (s) => {
      qc.setQueryData(KEY, s);
      setSavedSnapshot(snapshot);
      toast(s.enabled ? t("lp.sd.savedOn") : t("lp.sd.savedOff"));
      onDone();
    },
    onError: (err) => toast.error(sellerDeliveryErrorMessage(err)),
  });
  const canSave = !enabled || formOk;
  // FTUD-27: what the card's one Save needs to know. Delivery not yet on counts as something to save.
  const savedFreeOver = current.free_over_cents ?? null;
  const dirty = !current.enabled || current.rate_cents !== rateCents || savedFreeOver !== freeOverCents || current.radius_miles !== radius
    || JSON.stringify(current.windows) !== JSON.stringify(windows) || JSON.stringify(current.days_off) !== JSON.stringify(daysOff);
  if (bind) {
    bind.ref.current = async () => {
      await saveDeliverySchedule(windows, daysOff);
      const s = await saveSellerDelivery(true, rateCents, radius, freeOverCents);
      qc.setQueryData(KEY, s);
      return s;
    };
  }
  const onState = bind?.onState;
  useEffect(() => { onState?.({ dirty, ok: formOk, missing }); }, [onState, dirty, formOk, missing]);
  return (
    <form className={`space-y-5 px-4 py-4 ${embedded ? "" : "border-t border-border"}`} onSubmit={(e) => { e.preventDefault(); if (canSave) save.mutate(); }}>
      {!embedded && (
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="sd-enabled" className="text-ds-13 font-medium">{t("lp.sd.offer")}</label>
        <Switch id="sd-enabled" checked={enabled} onCheckedChange={setEnabled} />
      </div>
      )}
      {/* Audit #35: the price, distance and times appear once delivery is switched on. */}
      {enabled ? (
      <>
      <div className="space-y-2">
        <p className="text-ds-13 font-medium" id="sd-price-label">{t("lp.sd.priceLabel")}</p>
        <div role="radiogroup" aria-labelledby="sd-price-label" className="flex flex-wrap gap-2">
          <ChoicePill selected={priceMode === "free"} onClick={() => setPriceMode("free")}>{t("lp.sd.free")}</ChoicePill>
          <ChoicePill selected={priceMode === "paid"} onClick={() => setPriceMode("paid")}>{t("lp.sd.setPrice")}</ChoicePill>
        </div>
        {priceMode === "paid" && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-ds-13" aria-hidden>$</span>
              <Input id="sd-rate" inputMode="numeric" aria-label={t("lp.sd.rateAria")}
                className="w-28"
                value={rate} onChange={(e) => setRate(wholeDollarsBox(e.target.value, 3))} onBlur={() => setRate(wholeDollarsShown)} aria-describedby="sd-rate-help" />
            </div>
            <p id="sd-rate-help" className={`text-ds-11 ${rate && !rateOk ? "text-destructive-ink" : "text-muted-foreground"}`}>
              {t("lp.sd.rateHelp", { min, max })}
            </p>
            <div className="flex items-center justify-between gap-3 pt-1">
              <label htmlFor="sd-free-over-on" className="text-ds-13">{t("lp.sd.freeOverOn")}</label>
              <Switch id="sd-free-over-on" checked={freeOverOn} onCheckedChange={setFreeOverOn} />
            </div>
            {freeOverOn && (
              <div className="space-y-1.5">
                <label htmlFor="sd-free-over" className="flex flex-wrap items-center gap-2 text-ds-13">
                  <span>{t("lp.sd.freeOverPre")}</span>
                  <Input id="sd-free-over" inputMode="numeric" className="w-24"
                    value={freeOver} onChange={(e) => setFreeOver(wholeDollarsBox(e.target.value, 5))} onBlur={() => setFreeOver(wholeDollarsShown)}
                    aria-describedby="sd-free-over-help" />
                  <span>{t("lp.sd.freeOverPost")}</span>
                </label>
                <p id="sd-free-over-help" className={`text-ds-11 ${freeOver && !freeOverOk ? "text-destructive-ink" : "text-muted-foreground"}`}>
                  {t("lp.sd.freeOverHelp")}
                </p>
              </div>
            )}
          </>
        )}
        {formOk && (
          <p className="text-ds-11 font-medium" data-sd-terms="">{t("lp.sd.buyersSee", { terms: deliveryTermsLabel(rateCents, freeOverCents) })}</p>
        )}
      </div>
      <div className="space-y-1.5">
        <p className="text-ds-13 font-medium" id="sd-radius-label">{t("lp.sd.radiusLabel")}</p>
        <div role="radiogroup" aria-labelledby="sd-radius-label" className="flex flex-wrap gap-2">
          {rules.radius_choices_miles.map((m) => (
            <ChoicePill key={m} selected={radius === m} onClick={() => setRadius(m)}>{t("lp.sd.miles", { n: m })}</ChoicePill>
          ))}
        </div>
        <p className="text-ds-11 text-muted-foreground">{t("lp.sd.radiusHelp")}</p>
      </div>
      <div className="space-y-2">
        <p className="text-ds-13 font-medium">{t("lp.sd.whenLabel")}</p>
        <p className="text-ds-11 text-muted-foreground">
          {t(rules.slot_minutes === 60 ? "lp.sd.whenHelpHour" : "lp.sd.whenHelpMin", { min: rules.slot_minutes, lead: rules.lead_hours, days: rules.horizon_days })}
        </p>
        <PickupTimesEditor windows={windows} setWindows={setWindows} />
      </div>
      <div className="space-y-2">
        <label htmlFor="sd-day-off" className="block text-ds-13 font-medium">{t("lp.sd.daysOff")}</label>
        {daysOff.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {daysOff.map((d) => (
              <li key={d} className="flex items-center gap-1 rounded-full border border-border px-3 py-1 text-ds-11">
                {dayOffLabel(d)}
                <InlineTextButton className="px-1 underline" aria-label={t("lp.sd.removeDayAria", { day: d })} onClick={() => setDaysOff((xs) => xs.filter((x) => x !== d))}>
                  {t("lp.sd.remove")}
                </InlineTextButton>
              </li>
            ))}
          </ul>
        )}
        {/* FTUD-344: picking a date adds it (one step). A day the rule refuses stays in the box, so it can be changed. */}
        <Input id="sd-day-off" type="date" className="min-w-0 max-w-[14rem]" aria-describedby="sd-day-off-help"
          min={dayOffBounds().min} max={dayOffBounds().max} value={newDay}
          onChange={(e) => {
            const next = withDayOff(daysOff, e.target.value);
            if (next) { setDaysOff(next); setNewDay(""); } else setNewDay(e.target.value);
          }} />
        <p id="sd-day-off-help" className="text-ds-11 text-muted-foreground">{t("lp.sd.daysOffHelp")}</p>
      </div>
      {/* DEC-216 (audit 12-03): what a seller signs up for: no cancelling, one move each, the 24-hour not-delivered
          rule, and the real payout timing (sellerPayoutRule("seller_delivery"), word for word). */}
      {/* FTUD-344: the same rules as three short bullets, not one long paragraph. */}
      <ul className="list-disc space-y-1 pl-4 text-ds-11 text-muted-foreground" data-sd-signup-note="">
        <li>{t("lp.sd.note1")}</li>
        <li>{t("lp.sd.note2")}</li>
        <li>{t("lp.sd.note3")}</li>
      </ul>
      </>
      ) : (
        <p className="text-ds-11 text-muted-foreground" data-sd-off-hint="">
          {t("lp.sd.offHint")}
        </p>
      )}
      {missing && <p className="text-ds-11 text-destructive-ink" role="status" data-sd-missing="">{missing}</p>}
      {/* FTUD-27: bound to Declutter settings' card, its one Save saves this too; no second Save here. */}
      {!bind && <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!canSave || save.isPending}>{save.isPending ? t("lp.sd.saving") : t("lp.sd.save")}</Button>
        {!embedded && <Button type="button" variant="outline" onClick={onDone} disabled={save.isPending}>{t("lp.sd.cancel")}</Button>}
      </div>}
    </form>
  );
}

/**
 * Manage listing's "Deliver this item" row: on unless the seller switched it
 * off (too heavy, say). Shown only while the switch is on and the seller
 * offers delivery at all.
 */
export function ItemDeliveryRow({ itemId, rowClassName }: { itemId: string; rowClassName: string }) {
  const on = useFeature("declutter_seller_delivery");
  const mine = useMySellerDelivery(on);
  const qc = useQueryClient();
  const set = useMutation({
    mutationFn: (deliver: boolean) => setItemSellerDelivery(itemId, deliver),
    onSuccess: (deliver) => {
      toast(deliver ? t("lp.dl.on") : t("lp.dl.off"));
      void qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (err) => toast.error(sellerDeliveryErrorMessage(err)),
  });
  if (!on || !mine.data?.enabled) return null;
  const deliverable = !mine.data.items_off.includes(itemId);
  return (
    <li className={rowClassName}>
      <span className="min-w-0 flex-1" id={`sd-item-${itemId}`}>
        <span className="block text-ds-15 font-semibold">{t("lp.dl.title")}</span>
        <span className="block text-ds-13 text-muted-foreground">{deliverable ? t("lp.dl.onLine") : t("lp.dl.offLine")}</span>
      </span>
      <Switch aria-labelledby={`sd-item-${itemId}`} checked={deliverable} disabled={set.isPending} onCheckedChange={(v) => set.mutate(v)} />
    </li>
  );
}
