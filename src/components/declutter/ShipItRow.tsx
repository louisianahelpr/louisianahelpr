/**
 * "Ship it" in Manage listing (docs/specs/shipping-draft.md sections 6 and 8; owner decisions 8 and 11; Q2259): the
 * seller of a small, priced listing picks the box it ships in (each size is quoted at its most weight, so a label is
 * never short). Turning it on needs the seller's tick that nothing in it is on the USPS restricted list; electronics
 * and appliances are pickup only. Hidden unless the declutter_shipping switch is on for this account (testers) and
 * until the migration is on prod; the server refuses without the switch or the tick whatever this shows
 * (declutter_set_ship_options, 20261103201144).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { Checkbox } from "@/components/ui/checkbox";
import { useFeature } from "@/hooks/useFeature";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchShipOptions, setShipOptions } from "@/lib/declutter/api";
import { SHIP_PICKUP_ONLY_CATEGORIES, SHIP_PRESETS, rememberShipGuess, shipGuessFor, type ShipPreset } from "@/lib/declutter/shipOptions";
import { ChipGroup } from "./DeclutterSellSteps";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

const OFF = "off";
const choices = () => [{ value: OFF, label: t("lp.sh.off") }, ...SHIP_PRESETS.map((p) => ({ value: p.key as string, label: t(`lp.sh.p.${p.key}` as MsgKey) }))];

export function ShipItRow({ itemId, small, category, rowClassName }: { itemId: string; small: boolean; category: string; rowClassName: string }) {
  const on = useFeature("declutter_shipping");
  const qc = useQueryClient();
  const [ticked, setTicked] = useState(false);
  // Polish audit 11-27 #120: the box tapped before the restricted-items tick; the tick then sends it (never before).
  // VD-4 (owner 12-11): the photo draft's box guess starts picked (nothing saves until the restricted-items tick).
  const [guess] = useState<ShipPreset | null>(() => shipGuessFor(itemId));
  const [pending, setPending] = useState<ShipPreset | null>(guess);
  const pickupOnly = SHIP_PICKUP_ONLY_CATEGORIES.has(category);
  const allowed = small && !pickupOnly;
  const key = ["declutter", "ship-options", itemId];
  const state = useQuery({ queryKey: key, queryFn: () => fetchShipOptions(itemId), enabled: on && allowed });
  const save = useMutation({
    mutationFn: (preset: ShipPreset | null) => setShipOptions(itemId, preset, preset !== null),
    onSuccess: (next) => {
      toast(next.preset === null ? t("lp.sh.offToast") : t("lp.sh.onToast"));
      rememberShipGuess(itemId, null);
      void qc.invalidateQueries({ queryKey: key });
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  // VD-5 (owner 12-11): a pickup-only category says why in one plain line instead of the row just disappearing.
  if (on && small && pickupOnly) {
    return <li className={rowClassName} data-ship-pickup-only=""><p className="text-ds-13 text-muted-foreground">{t("lp.sh.pickupOnly")}</p></li>;
  }
  if (!on || !allowed || state.data === "not_deployed") return null;
  if (state.isError) {
    return <li className={rowClassName}><ErrorState variant="inline" title={t("lp.sh.loadFail")} body={declutterErrorMessage(state.error)} onRetry={() => void state.refetch()} /></li>;
  }
  if (state.isLoading) return <li className={`${rowClassName} h-[60px] rounded bg-muted/60`} aria-hidden data-row-skeleton="" />;
  if (!state.data) return null;
  const cur = state.data;
  const confirmed = cur.preset !== null || ticked;
  const pick = (value: string) => {
    if (save.isPending) return;
    if (value === (cur.preset ?? OFF)) {
      setPending(null);
      return;
    }
    const preset = value === OFF ? null : (value as ShipPreset);
    if (preset !== null && !confirmed) {
      // Polish audit 11-27 #120: the tick shows only once a box is picked, under the chips; nothing is sent until it.
      setPending(preset);
      return;
    }
    setPending(null);
    save.mutate(preset);
  };
  const tick = (v: boolean) => {
    setTicked(v);
    if (v && pending && !save.isPending) {
      save.mutate(pending);
      setPending(null);
    }
  };
  return (
    <li className={`${rowClassName} flex-col items-stretch`} data-ship-it-row="">
      <div className="space-y-2">
        <ChipGroup label={t("lp.sh.label")} options={choices()} value={pending ?? cur.preset ?? OFF} onChange={pick} />
        {cur.preset === null && pending !== null && pending === guess && (
          <p className="text-ds-13 text-muted-foreground" data-ship-guess={guess}>{t("lp.sh.guess")}</p>
        )}
        {cur.preset === null && pending !== null && (
          <label className="flex min-h-11 items-start gap-3 text-ds-13" data-ship-restricted="">
            <Checkbox checked={ticked} onCheckedChange={(v) => tick(v === true)} aria-labelledby={`ship-restricted-${itemId}`} />
            <span id={`ship-restricted-${itemId}`}>
              {t("lp.sh.restricted")}
            </span>
          </label>
        )}
        <p className="text-ds-13 text-muted-foreground">{t("lp.sh.line")}</p>
        {/* VD-11 (owner 2026-12-11): who pays the label, as the code does it: the buyer's checkout adds the postage as its
            own Shipping line (declutter-checkout) and the label is bought at that rate; the seller's payout is items only. */}
        <p className="text-ds-13 text-muted-foreground" data-ship-who-pays="">{t("lp.sh.whoPays")}</p>
      </div>
    </li>
  );
}
