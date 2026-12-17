/**
 * What an early "ready" tap does to the buyer's free cancel (owner 2026-10-19:
 * "LET THE SHOPS DECIDE THIS."; Q2155). Shown under the cancel rule while the
 * shop uses "Cancel for a refund until your order is ready", the one preset a ready
 * tap affects. Its own file and query so it loads on its own.
 *
 * SHO-080: the app offers Mark ready only from the day before the ready date (ShopHandoverActions, S032), so
 * 'ends_at_tap' and 'from_day_before' end the refund at the same moment (shop_order_free_cancel_until). Two choices
 * that do the same thing are one choice: only from_day_before and never_shortens are offered, and a shop still on
 * ends_at_tap sees from_day_before picked (orders already placed keep their own rule). SHO-086/087/089: the shared
 * inline "Saved" line, the list-shaped placeholder, a <section>, and the tapped card shown at once.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { PICKABLE_READY_TAP_CANCELS, READY_TAP_CANCEL_TEXT, fetchReadyTapCancel, setReadyTapCancel, type ReadyTapCancel } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { SettingBusy, SettingListBone, ShopSettingSaved, useSettingPick } from "./shopSettingsUi";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ReadyTapCancelPicker({ shopId }: { shopId: string }) {
  const qc = useQueryClient();
  // SHO-511: the setting and its choices in the shop owner's language.
  const { t } = useLanguage();
  const choice = useQuery({ queryKey: ["shops", "ready-tap-cancel", shopId], queryFn: () => fetchReadyTapCancel(shopId) });
  const server: ReadyTapCancel | undefined = choice.data === "ends_at_tap" ? "from_day_before" : choice.data ?? undefined;
  const pick = useSettingPick<ReadyTapCancel>(server);
  const options = PICKABLE_READY_TAP_CANCELS.map((c) => ({ value: c, label: shopWords(READY_TAP_CANCEL_TEXT[c].label), sub: shopWords(READY_TAP_CANCEL_TEXT[c].hint) }));
  const save = useMutation({
    mutationFn: (c: ReadyTapCancel) => setReadyTapCancel(c),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["shops", "ready-tap-cancel", shopId] });
    },
    onError: (err) => { pick.reset(); toast.error(shopsErrorMessage(err)); },
  });
  return (
    <section className="space-y-2" aria-labelledby="shop-ready-tap-cancel">
      <h3 id="shop-ready-tap-cancel" className="text-ds-13 font-semibold">{t("shb.set.tapTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.tapSub")}</p>
      {choice.isLoading ? (
        <SettingListBone><RadioCardList label={t("shb.set.tapTitle")} options={options} value="" onChange={() => {}} /></SettingListBone>
      ) : choice.isError ? (
        <ErrorState variant="inline" title={t("shb.set.tapFailed")} body={shopsErrorMessage(choice.error)} onRetry={() => void choice.refetch()} />
      ) : (
        <SettingBusy busy={save.isPending}>
          <RadioCardList
            label={t("shb.set.tapTitle")}
            options={options}
            value={pick.shown}
            onChange={(c) => { if (c !== pick.shown && !save.isPending) { pick.pick(c as ReadyTapCancel); save.mutate(c as ReadyTapCancel); } }}
          />
        </SettingBusy>
      )}
      <ShopSettingSaved show={save.isSuccess && pick.landed} />
    </section>
  );
}
