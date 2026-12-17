/**
 * What an early "ready" tap does to the buyer's free cancel (owner 2026-10-19:
 * "LET THE SHOPS DECIDE THIS."; Q2155). Shown under the cancel rule while the
 * shop uses "Cancel for a refund until your order is ready", the one preset a ready
 * tap affects. Its own file and query so it loads on its own.
 *
 * SHO-086 (Shops deep audit 12-03): the shared inline "Saved" line (ShopSettingSaved), never a toast, and the
 * placeholder is the list itself under one bone (Q1816), so the section does not jump when it loads.
 */
import { useQuery } from "@tanstack/react-query";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { READY_TAP_CANCELS, READY_TAP_CANCEL_TEXT, fetchReadyTapCancel, setReadyTapCancel, type ReadyTapCancel } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { useLanguage } from "@/lib/i18n/language";
import { SettingBusy, SettingLoading, ShopSettingSaved, useShopSetting } from "./shopSettingsUi";
import "@/lib/i18n/enShopsBrowse";

export default function ReadyTapCancelPicker({ shopId }: { shopId: string }) {
  // SHO-511: the setting and its choices in the shop owner's language.
  const { t } = useLanguage();
  const key = ["shops", "ready-tap-cancel", shopId] as const;
  const choice = useQuery({ queryKey: key, queryFn: () => fetchReadyTapCancel(shopId) });
  const setting = useShopSetting<ReadyTapCancel>(key, choice.data, setReadyTapCancel);
  const options = READY_TAP_CANCELS.map((c) => ({ value: c, label: shopWords(READY_TAP_CANCEL_TEXT[c].label), sub: shopWords(READY_TAP_CANCEL_TEXT[c].hint) }));
  return (
    <section className="space-y-2" aria-labelledby="shop-ready-tap-cancel">
      <h3 id="shop-ready-tap-cancel" className="text-ds-13 font-semibold">{t("shb.set.tapTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.tapSub")}</p>
      {choice.isLoading ? (
        <SettingLoading testId="shop-ready-tap-loading">
          <RadioCardList label={t("shb.set.tapTitle")} options={options} value="" onChange={() => {}} />
        </SettingLoading>
      ) : choice.isError ? (
        <ErrorState variant="inline" title={t("shb.set.tapFailed")} body={shopsErrorMessage(choice.error)} onRetry={() => void choice.refetch()} />
      ) : (
        <SettingBusy busy={setting.busy}>
          <RadioCardList
            label={t("shb.set.tapTitle")}
            options={options}
            value={setting.value}
            onChange={(c) => setting.pick(c as ReadyTapCancel)}
          />
        </SettingBusy>
      )}
      <ShopSettingSaved show={setting.saved} />
    </section>
  );
}
