/**
 * What an early "ready" tap does to the buyer's free cancel (owner 2026-10-19:
 * "LET THE SHOPS DECIDE THIS."; Q2155). Shown under the cancel rule while the
 * shop uses "Cancel for a refund until your order is ready", the one preset a ready
 * tap affects. Its own file and query so it loads on its own.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { READY_TAP_CANCELS, READY_TAP_CANCEL_TEXT, fetchReadyTapCancel, setReadyTapCancel, type ReadyTapCancel } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { shopWords } from "@/lib/shops/shopWords";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";

export default function ReadyTapCancelPicker({ shopId }: { shopId: string }) {
  const qc = useQueryClient();
  // SHO-511: the setting and its choices in the shop owner's language.
  const { t } = useLanguage();
  const choice = useQuery({ queryKey: ["shops", "ready-tap-cancel", shopId], queryFn: () => fetchReadyTapCancel(shopId) });
  const save = useMutation({
    mutationFn: (c: ReadyTapCancel) => setReadyTapCancel(c),
    onSuccess: () => {
      toast.success(t("shb.set.tapSaved"));
      void qc.invalidateQueries({ queryKey: ["shops", "ready-tap-cancel", shopId] });
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  return (
    <div className="space-y-2" aria-labelledby="shop-ready-tap-cancel">
      <h3 id="shop-ready-tap-cancel" className="text-ds-13 font-semibold">{t("shb.set.tapTitle")}</h3>
      <p className="text-ds-11 text-muted-foreground">{t("shb.set.tapSub")}</p>
      {choice.isLoading ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : choice.isError ? (
        <ErrorState variant="inline" title={t("shb.set.tapFailed")} body={shopsErrorMessage(choice.error)} onRetry={() => void choice.refetch()} />
      ) : (
        <RadioCardList
          label={t("shb.set.tapTitle")}
          options={READY_TAP_CANCELS.map((c) => ({ value: c, label: shopWords(READY_TAP_CANCEL_TEXT[c].label), sub: shopWords(READY_TAP_CANCEL_TEXT[c].hint) }))}
          value={choice.data ?? ""}
          onChange={(c) => { if (c !== choice.data && !save.isPending) save.mutate(c as ReadyTapCancel); }}
        />
      )}
    </div>
  );
}
