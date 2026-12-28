/**
 * How the shop's orders are handed over (Shops M2, owner pop-up 2026-10-18:
 * the shop's choice, in person by default, NO codes). Its own file so the
 * dashboard keeps one loading gate (oneLoadingGatePerScreen): this section
 * loads on its own, as the cancel rule does.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchHandoverMode, HANDOVER_MODES, HANDOVER_MODE_TEXT, setHandoverMode, type HandoverMode } from "@/lib/shops/handover";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { SettingBusy, SettingListBone, ShopSettingSaved, useSettingPick } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

/** The shop's handover mode: one read (and key) for the picker and the order note. */
function useHandoverMode(shopId: string) {
  return useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId) });
}

export default function HandoverModePicker({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const mode = useHandoverMode(shopId);
  const pick = useSettingPick(mode.data);
  const options = HANDOVER_MODES.map((m) => ({ value: m, label: shopWords(HANDOVER_MODE_TEXT[m].shop.label), sub: shopWords(HANDOVER_MODE_TEXT[m].shop.detail) }));
  const save = useMutation({
    mutationFn: (m: HandoverMode) => setHandoverMode(m),
    // Area 07 M5: the shared inline "Saved" line (ShopSettingSaved), as every shop setting shows; no toast.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "handover-mode", shopId] });
    },
    onError: (err) => { pick.reset(); toast.error(shopsErrorMessage(err)); },
  });
  return (
    <section className="space-y-2" aria-labelledby="shop-handover-mode">
      <h3 id="shop-handover-mode" className="text-ds-13 font-semibold">{t("shb.set.howTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.howSub")}</p>
      {mode.isLoading ? (
        <SettingListBone><RadioCardList label={t("shb.set.howTitle")} options={options} value="" onChange={() => {}} /></SettingListBone>
      ) : mode.isError ? (
        <ErrorState variant="inline" title={t("shb.set.loadFailed")} body={shopsErrorMessage(mode.error)} onRetry={() => void mode.refetch()} />
      ) : (
        <SettingBusy busy={save.isPending}>
          <RadioCardList
            label={t("shb.set.howTitle")}
            options={options}
            value={pick.shown}
            onChange={(m) => { if (m !== pick.shown && !save.isPending) { pick.pick(m as HandoverMode); save.mutate(m as HandoverMode); } }}
          />
        </SettingBusy>
      )}
      <ShopSettingSaved show={save.isSuccess && pick.landed} />
    </section>
  );
}

/**
 * What a buyer reads before paying: how this shop hands orders over. Nothing until it has loaded.
 * Q3-47 (V-450): the words say the buyer is protected ("the shop isn't paid while we sort it out"), not "after that the
 * shop is paid"; in person, the heading is "Pickup and buyer protection". V-449: where the pickup is (the shop's area)
 * and when the exact address shows (on the order once the shop accepts: shops_order_pickup_address, ShopOrderCard).
 */
export function HandoverModeNote({ shopId, areaLabel, inPerson = false, preorderBy = null }: {
  shopId: string; areaLabel?: string | null;
  /** SSH-26: a preorder has no day to choose and no answer to wait for; the ready-by day, in words. */
  preorderBy?: string | null;
  /** SHO-072: a rental line makes the order in person on the server (20261108200421), whatever the shop picked. */
  inPerson?: boolean;
}) {
  const { t } = useLanguage();
  const read = useHandoverMode(shopId);
  if (!read.data) return null;
  const mode = { data: inPerson ? ("in_person" as const) : read.data };
  const area = areaLabel?.trim();
  return (
    <div className="space-y-1 rounded-xl bg-muted/60 p-3" data-testid="shop-order-handover-mode">
      <p className="text-ds-13 font-semibold">{mode.data === "in_person" ? t("shb.hand.head") : shopWords(HANDOVER_MODE_TEXT[mode.data].label)}</p>
      <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-pickup-spot">
        {preorderBy ? (area ? t("shb.hand.preSpot", { area }) : t("shb.hand.preSpotNoArea"))
          : area ? t("shb.hand.spot", { area }) : t("shb.hand.spotNoArea")}
      </p>
      <p className="text-ds-11 text-muted-foreground">
        {preorderBy ? t(mode.data === "porch" ? "shb.hand.prePorch" : "shb.hand.preInPerson", { date: preorderBy })
          : t(mode.data === "porch" ? "shb.hand.porch" : "shb.hand.in_person")}
      </p>
    </div>
  );
}
