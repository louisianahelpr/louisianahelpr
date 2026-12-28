/**
 * "Add a tip" on the buyer's delivery once it is done (Q2453; migration 20261028014848). The same
 * picker and the same "You pay" total as a job tip (TipPicker, TipCostBreakdown: board 180), from
 * the same function the server charges with (tipChargeBreakdown, _shared/tipFees.ts), so the
 * number shown is the number charged. The Helpr receives the whole tip; no fee line is shown
 * (owner 2026-10-25). Every rule (who, when, how much) is enforced in SQL and declutter-checkout.
 */
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { TipCostBreakdown, TipPicker, centsLabel, tipPayLabel } from "@/components/TipCostBreakdown";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { fetchMyPaidDeliveryTips, startDeliveryTip } from "@/lib/declutter/deliveryTip";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { useFeature } from "@/hooks/useFeature";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { tipsNotReadyLine } from "@/hooks/useHelprTakesTips";
import { TIP_MAX_CENTS, TIP_MIN_CENTS } from "../../../supabase/functions/_shared/tipFees";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";

/** declutter-checkout's tip_waits_on_identity, in the words errors.ts gives it. */
// FTU-0990: compared in the member's language (a Spanish member's message is Spanish), so by its code's words.
const waitsOnIdWords = () => declutterErrorMessage({ message: "tip_waits_on_identity" });

/** `bare` (FTUD-347): drawn inside the one after-delivery card (HelprThanksCard), which owns the top rule. */
export function DeliveryTipPanel({ taskId, helprFirstName, bare = false }: { taskId: string; helprFirstName: string | null; bare?: boolean }) {
  const edge = bare ? "" : "border-t border-border pt-3";
  const qc = useQueryClient();
  useLanguage();
  const { user } = useCurrentUser();
  const userId = user?.id ?? "";
  const tips = useQuery({ queryKey: ["declutter", "delivery-tips", taskId, userId], queryFn: () => fetchMyPaidDeliveryTips(taskId, userId), enabled: !!userId });
  const [dollars, setDollars] = useState<number | undefined>(undefined);
  const [opening, setOpening] = useState(false);
  // Owner 2026-10-30: the server says this Helpr has not verified their ID; the picker gives way to the reason, no money taken.
  const [waitsOnId, setWaitsOnId] = useState(false);
  // One id per opening of the prompt (the job tip's rule, ME-007): a retry is one page, a new tip a new one.
  const attempt = useRef<string>(crypto.randomUUID());
  const who = helprFirstName ?? tr("ddw.tip.yourHelprLow");
  // Phase W (owner 11-27): on the website, Stripe's form opens inside our own sheet (embedded_checkout switch).
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const send = useMutation({
    mutationFn: (cents: number) => startDeliveryTip(taskId, cents, attempt.current, asksForEmbeddedCheckout(embeddedOn)),
    onSuccess: async (page) => {
      setOpening(true);
      try {
        await checkoutPage.open(page, () => {
          // The same attempt stays: this runs whether they paid or not, and a new one here was a second $5 page before
          // the first was recorded. The server then says "already went through", or the page closed (onError below).
          setOpening(false);
          void qc.invalidateQueries({ queryKey: ["declutter", "delivery-tips", taskId] });
        });
      } catch (err) {
        // The payment sheet could not load: the tip is pressable again; onError shows why.
        setOpening(false);
        throw err;
      }
    },
    onError: (err) => {
      // That attempt's page closed (expired, or closed as the other kind of page): the next Tip is a new attempt.
      if ((err as { message?: unknown } | null)?.message === "tip_page_closed") attempt.current = crypto.randomUUID();
      // Paid already, and not recorded yet: good news, not an error, and their tip is read again.
      if ((err as { message?: unknown } | null)?.message === "tip_already_paid") {
        toast(declutterErrorMessage(err));
        void qc.invalidateQueries({ queryKey: ["declutter", "delivery-tips", taskId] });
      } else if (declutterErrorMessage(err) === waitsOnIdWords()) setWaitsOnId(true);
      else toast.error(declutterErrorMessage(err));
    },
  });
  if (tips.isError) {
    return <ErrorState variant="inline" title={tr("ddw.tip.loadErr")} body={declutterErrorMessage(tips.error)} onRetry={() => void tips.refetch()} />;
  }
  if (!userId || tips.isLoading) return null;
  const paid = tips.data ?? [];
  if (paid.length > 0) {
    return (
      <section className={`space-y-1 ${edge}`} aria-label={tr("ddw.tip.yours")}>
        {paid.map((t) => <p key={t.id} className="text-ds-13">{tr("ddw.tip.thanks", { who, amount: centsLabel(t.tip_cents) })}</p>)}
      </section>
    );
  }
  if (waitsOnId) {
    return (
      <section className={edge} aria-label={tr("ddw.tip.add")}>
        <p className="text-ds-13 text-muted-foreground" data-testid="tips-not-ready">{tipsNotReadyLine(helprFirstName, true)}</p>
      </section>
    );
  }
  const cents = dollars === undefined ? 0 : Math.round(dollars * 100);
  const valid = cents >= TIP_MIN_CENTS && cents <= TIP_MAX_CENTS;
  const busy = send.isPending || opening;
  return (
    <section className={`space-y-3 ${edge}`} aria-label={tr("ddw.tip.add")}>
      <div className="space-y-1">
        <h3 className="text-ds-15 font-semibold">{tr("ddw.tip.q", { who })}</h3>
        <p className="text-ds-13 text-muted-foreground">{tr("ddw.tip.optional", { who: helprFirstName ?? tr("ddw.yourHelpr") })}</p>
      </div>
      <TipPicker jobPriceDollars={null} valueDollars={dollars} onChange={setDollars} />
      {valid && <TipCostBreakdown tipDollars={dollars!} receiverName={helprFirstName ?? undefined} />}
      <Button type="button" size="sm" className="w-full"
        disabled={!valid || busy} onClick={() => send.mutate(cents)}>
        {busy ? tr("ddw.tip.opening") : valid ? tipPayLabel(dollars) : tr("ddw.tip.tip")}
      </Button>
      {checkoutPage.sheet}
    </section>
  );
}
