/**
 * FTUD-3 (12-11): "Ship it" sat only in Manage listing > Selling extras (closed by default), so a seller never found it
 * and far-away buyers left. While listing a NEW small, priced item that can ship (not electronics or appliances), the
 * sell form asks once: "Can you mail it? Pick the box it fits in." Hidden unless declutter_shipping is on for this
 * account. The box and the USPS restricted-items tick go on the draft at Post (useSellFlowState: declutter_set_ship_options),
 * never before; "No, pickup only" sends nothing.
 */
import { Checkbox } from "@/components/ui/checkbox";
import { useFeature } from "@/hooks/useFeature";
import { SHIP_PICKUP_ONLY_CATEGORIES, SHIP_PRESETS, type ShipPreset } from "@/lib/declutter/shipOptions";
import type { MsgKey } from "@/lib/i18n/en";
import { ChipGroup } from "./DeclutterSellSteps";
import type { SellFlow } from "./useSellFlowState";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

const NO = "no";

export function SellShipAsk({ s }: { s: Pick<SellFlow, "form" | "isGuest" | "newListing" | "shipBox" | "setShipBox" | "shipTicked" | "setShipTicked"> }) {
  const on = useFeature("declutter_shipping");
  const { form } = s;
  if (!on || s.isGuest || !s.newListing || form.free || form.deliverySize !== "small" || SHIP_PICKUP_ONLY_CATEGORIES.has(form.category)) return null;
  const options = [{ value: NO, label: t("sf.ship.no") }, ...SHIP_PRESETS.map((p) => ({ value: p.key as string, label: t(`lp.sh.p.${p.key}` as MsgKey) }))];
  return (
    <section className="space-y-2 rounded-[20px] border border-border bg-card p-4" data-sell-row="ship" data-sell-ship-ask="">
      <h3 className="text-ds-15 font-semibold text-foreground">{t("sf.ship.q")}</h3>
      <p className="text-ds-13 text-muted-foreground">{t("sf.ship.sub")}</p>
      <ChipGroup label={t("lp.sh.label")} options={options} value={s.shipBox ?? NO}
        onChange={(v) => s.setShipBox(v === NO ? null : (v as ShipPreset))} compact />
      {s.shipBox !== null && (
        <label className="flex min-h-11 items-start gap-3 text-ds-13" data-sell-ship-restricted="">
          <Checkbox checked={s.shipTicked} onCheckedChange={(v) => s.setShipTicked(v === true)} aria-labelledby="sell-ship-restricted" />
          <span id="sell-ship-restricted">{t("lp.sh.restricted")}</span>
        </label>
      )}
    </section>
  );
}
