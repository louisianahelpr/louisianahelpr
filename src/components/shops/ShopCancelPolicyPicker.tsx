/**
 * The shop's cancel rule (Shops M1, O2: three presets the maker picks; buyers
 * read it before they pay). Its own file so the dashboard screen keeps one
 * loading gate (oneLoadingGatePerScreen): this section loads on its own.
 */
import { useQuery } from "@tanstack/react-query";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { CANCEL_POLICIES, CANCEL_POLICY_TEXT, fetchCancelPolicy, setCancelPolicy, type CancelPolicy } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import ReadyTapCancelPicker from "./ShopReadyTapCancelPicker";
import { SettingBusy, SettingLoading, ShopSettingSaved, useShopSetting } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

const policyOptions = () => CANCEL_POLICIES.map((p) => ({ value: p, label: shopWords(CANCEL_POLICY_TEXT[p].shop.label), sub: shopWords(CANCEL_POLICY_TEXT[p].shop.hint) }));

export default function CancelPolicyPicker({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const key = ["shops", "cancel-policy", shopId] as const;
  const policy = useQuery({ queryKey: key, queryFn: () => fetchCancelPolicy(shopId) });
  // Area 07 M5: the shared inline "Saved" line (ShopSettingSaved), as every shop setting shows; no toast.
  // SHO-089: the tapped card is picked at once; "Saved" waits for the refetched rule to match it.
  const setting = useShopSetting<CancelPolicy>(key, policy.data, setCancelPolicy);
  return (
    <section className="space-y-2" aria-labelledby="shop-cancel-rule">
      <h3 id="shop-cancel-rule" className="text-ds-13 font-semibold">{t("shb.set.cancelTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.cancelSub")}</p>
      {policy.isLoading ? (
        // Q1816 (prod-audit run 43691657529, /shops/dashboard at 375, page-settle 0.051): a 96px bone stood in for the
        // ~290px list, so the section under it moved down 195px when the rule arrived. The placeholder IS the list,
        // invisible under one bone (the dashboard's own pattern, Q2558), so it is the list's height at every width.
        <div data-cancel-rule-loading="">
          <SettingLoading>
            <RadioCardList label={t("shb.set.cancelLabel")} options={policyOptions()} value="" onChange={() => {}} />
          </SettingLoading>
        </div>
      ) : policy.isError ? (
        <ErrorState variant="inline" title={t("shb.set.cancelLoadFailed")} body={shopsErrorMessage(policy.error)} onRetry={() => void policy.refetch()} />
      ) : (
        <SettingBusy busy={setting.busy}>
          <RadioCardList
            label={t("shb.set.cancelLabel")}
            options={policyOptions()}
            value={setting.value}
            onChange={(p) => setting.pick(p as CancelPolicy)}
          />
        </SettingBusy>
      )}
      <ShopSettingSaved show={setting.saved} />
      {policy.data === "until_handover" && <ReadyTapCancelPicker shopId={shopId} />}
    </section>
  );
}
