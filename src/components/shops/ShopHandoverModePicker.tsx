/**
 * How the shop's orders are handed over (Shops M2, owner pop-up 2026-10-18:
 * the shop's choice, in person by default, NO codes). Its own file so the
 * dashboard keeps one loading gate (oneLoadingGatePerScreen): this section
 * loads on its own, as the cancel rule does.
 */
import { useQuery } from "@tanstack/react-query";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { fetchHandoverMode, HANDOVER_MODES, HANDOVER_MODE_TEXT, setHandoverMode, type HandoverMode } from "@/lib/shops/handover";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { SettingBusy, SettingLoading, ShopSettingSaved, useShopSetting } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function HandoverModePicker({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const key = ["shops", "handover-mode", shopId] as const;
  const mode = useQuery({ queryKey: key, queryFn: () => fetchHandoverMode(shopId) });
  // Area 07 M5: the shared inline "Saved" line (ShopSettingSaved), as every shop setting shows; no toast. SHO-089.
  const setting = useShopSetting<HandoverMode>(key, mode.data, setHandoverMode);
  const options = HANDOVER_MODES.map((m) => ({ value: m, label: shopWords(HANDOVER_MODE_TEXT[m].shop.label), sub: shopWords(HANDOVER_MODE_TEXT[m].shop.detail) }));
  return (
    <section className="space-y-2" aria-labelledby="shop-handover-mode">
      <h3 id="shop-handover-mode" className="text-ds-13 font-semibold">{t("shb.set.howTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.howSub")}</p>
      {mode.isLoading ? (
        // SHO-087: the placeholder is the two cards, invisible under one bone (not a 96px bar for a ~150px list).
        <SettingLoading testId="shop-handover-mode-loading">
          <RadioCardList label={t("shb.set.howTitle")} options={options} value="" onChange={() => {}} />
        </SettingLoading>
      ) : mode.isError ? (
        <ErrorState variant="inline" title={t("shb.set.loadFailed")} body={shopsErrorMessage(mode.error)} onRetry={() => void mode.refetch()} />
      ) : (
        <SettingBusy busy={setting.busy}>
          <RadioCardList
            label={t("shb.set.howTitle")}
            options={options}
            value={setting.value}
            onChange={(m) => setting.pick(m as HandoverMode)}
          />
        </SettingBusy>
      )}
      <ShopSettingSaved show={setting.saved} />
    </section>
  );
}

/**
 * What a buyer reads before paying: how this shop hands orders over. Nothing until it has loaded.
 * Q3-47 (V-450): the words say the buyer is protected ("the shop isn't paid while we sort it out"), not "after that the
 * shop is paid"; in person, the heading is "Pickup and buyer protection". V-449: where the pickup is (the shop's area)
 * and when the exact address shows (on the order once the shop accepts: shops_order_pickup_address, ShopOrderCard).
 */
export function HandoverModeNote({ shopId, areaLabel }: { shopId: string; areaLabel?: string | null }) {
  const { t } = useLanguage();
  const mode = useQuery({ queryKey: ["shops", "handover-mode", shopId], queryFn: () => fetchHandoverMode(shopId) });
  if (!mode.data) return null;
  const area = areaLabel?.trim();
  return (
    <div className="space-y-1 rounded-xl bg-muted/60 p-3" data-testid="shop-order-handover-mode">
      <p className="text-ds-13 font-semibold">{mode.data === "in_person" ? t("shb.hand.head") : shopWords(HANDOVER_MODE_TEXT[mode.data].label)}</p>
      <p className="text-ds-11 text-muted-foreground" data-testid="shop-order-pickup-spot">
        {area ? t("shb.hand.spot", { area }) : t("shb.hand.spotNoArea")}
      </p>
      <p className="text-ds-11 text-muted-foreground">{t(mode.data === "porch" ? "shb.hand.porch" : "shb.hand.in_person")}</p>
    </div>
  );
}
