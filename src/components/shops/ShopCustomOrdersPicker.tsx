/**
 * Custom orders (20261106202917; owner 11-06: the SHOP OWNER chooses, per shop, between the full payment held at
 * accept and a 50% deposit). Off by default. A buyer's ask freezes the choice when it is sent, so a later change
 * never changes what a buyer was offered. Its own file and query so it loads on its own.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { PICKABLE_CUSTOM_ORDER_MODES, CUSTOM_ORDER_TEXT, fetchCustomOrders, setCustomOrders, type CustomOrderMode } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { fetchShop } from "@/lib/shops/api";
import { SettingBusy, SettingListBone, ShopSettingSaved, useSettingPick } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { shopWords } from "@/lib/shops/shopWords";

/** The shop page read (the key Edit my shop and the setup card share), only once `on` (custom orders are on). */
function useShopPageWhen(shopId: string, on: boolean) {
  return useQuery({ queryKey: ["shops", "page", shopId], queryFn: () => fetchShop(shopId), enabled: on });
}

export default function CustomOrdersPicker({ shopId }: { shopId: string }) {
  const { t } = useLanguage();
  const qc = useQueryClient();
  const choice = useQuery({ queryKey: ["shops", "custom-orders", shopId], queryFn: () => fetchCustomOrders(shopId) });
  const save = useMutation({
    mutationFn: (m: CustomOrderMode) => setCustomOrders(m),
    // No success toast (the app-wide toast policy); the shared inline "Saved" line says it (Area 07 M5).
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "custom-orders", shopId] });
    },
    onError: (err) => { pick.reset(); toast.error(shopsErrorMessage(err)); },
  });
  // A shop still on the hidden half-up-front choice is paid in full (the server moved it).
  const server = choice.data === "deposit_50" ? "full_hold" : choice.data;
  const pick = useSettingPick<CustomOrderMode>(server);
  const current = pick.shown;
  const options = PICKABLE_CUSTOM_ORDER_MODES.map((m) => ({ value: m, label: shopWords(CUSTOM_ORDER_TEXT[m].label), sub: shopWords(CUSTOM_ORDER_TEXT[m].hint) }));
  // SHO-322 (12-03): custom orders are on, but buyers can't ask until the shop has a pickup address and an open day.
  const page = useShopPageWhen(shopId, current === "full_hold");
  const needsSetup = current === "full_hold" && page.data?.takes_custom === false;
  // One gate for both reads, so the choice and its "needs setup" line arrive in one paint (oneLoadingGatePerScreen).
  // `page` is off until the choice says full_hold, and an off query is never loading. After the owner saves a choice
  // the list stays up while the page read lands, so the radio they just tapped never turns back into a skeleton.
  const loading = choice.isLoading || (save.isIdle && page.isLoading);
  return (
    <section className="space-y-2" aria-labelledby="shop-custom-orders">
      <h3 id="shop-custom-orders" className="text-ds-13 font-semibold">{t("shb.set.customTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.customSub")}</p>
      {loading ? (
        <SettingListBone><RadioCardList label={t("shb.set.customTitle")} options={options} value="" onChange={() => {}} /></SettingListBone>
      ) : choice.isError ? (
        <ErrorState variant="inline" title={t("shb.set.loadFailed")} body={shopsErrorMessage(choice.error)} onRetry={() => void choice.refetch()} />
      ) : (
        <div className="space-y-2">
          {needsSetup && (
            <p className="text-ds-13 text-destructive-ink" role="note" data-testid="custom-orders-need-setup">
              {t("shb.set.customNeedsSetup")}{" "}
              <Link to="/shops/mine" className="link-standard font-semibold underline underline-offset-2">{t("shb.set.customNeedsSetupLink")}</Link>
            </p>
          )}
          {choice.data === "deposit_50" ? (
            <p className="text-ds-11 text-muted-foreground" role="note">
              {t("shb.set.customHalfClosed")}
            </p>
          ) : null}
          <SettingBusy busy={save.isPending}>
            <RadioCardList
              label={t("shb.set.customTitle")}
              options={options}
              value={current}
              onChange={(m) => { if (m !== current && !save.isPending) { pick.pick(m as CustomOrderMode); save.mutate(m as CustomOrderMode); } }}
            />
          </SettingBusy>
        </div>
      )}
      <ShopSettingSaved show={save.isSuccess && pick.landed} text={t("shb.set.savedRequests")} />
    </section>
  );
}
