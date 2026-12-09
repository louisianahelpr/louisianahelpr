/**
 * "On your way" (owner request 2026-10-27, multi-stop Declutter delivery part 3): up to 3 open
 * deliveries that add little to the Helpr's route, as "+$X pay, about N extra minutes", each taken
 * with one tap through the existing accept path (helpr_task_accept) at the pickup time
 * helpr_route_suggestions found inside the seller's pickup times. Shown under My route (after
 * taking a delivery) and on an open delivery the Helpr is looking at. Area words and rough miles
 * only: no address before the delivery is theirs. The pay is the take-home figure Deliver for pay
 * already shows; never a fee. DEC-200 (Q1-18): like the open delivery card, a first delivery shows the pay less the
 * one-time setup fee, and no figure until that fee is known.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { offerPushAfterAction } from "@/hooks/useNotificationPermissionPrompt";
import { useHiredPayoutPrompt } from "@/components/payouts/useHiredPayoutPrompt";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { acceptTask, fetchRouteSuggestions, idSheetOpened, type RouteSuggestion } from "@/lib/helprTasks/api";
import { ErrorState } from "@/components/ui/ErrorState";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeliverFee"; // the delivery Helpr setup-fee words (ddv.q118.fee*)
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclDeliver";
import { invalidateTasks } from "./useTaskSteps";
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";

const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function SuggestionRow({ s, onTaken }: { s: RouteSuggestion; onTaken: () => void }) {
  const qc = useQueryClient();
  const { user } = useCurrentUser();
  const hiredPayout = useHiredPayoutPrompt();
  const { feeCents, feeKnown } = useDeliverFirstPayFee();
  const pay = firstDeliveryPay(s.take_home_cents, feeCents);
  useLanguage();
  const take = useMutation({
    mutationFn: () => acceptTask(s.task_id, s.pickup_slot_start),
    onSuccess: () => {
      toast(t("ddw.sug.added", { when: when(s.pickup_slot_start) }));
      invalidateTasks(qc);
      onTaken();
      if (user?.id) void hiredPayout.offer(user.id);
      // FTU-1270: a web Helpr hears about pickup-time changes, chat and a "didn't come" report.
      offerPushAfterAction("delivery");
    },
    // FTU-0975: the ID sheet is open and explains it; no red toast on top of it.
    onError: (err) => { if (!idSheetOpened(err)) toast.error(declutterErrorMessage(err)); },
  });
  return (
    <li className="rounded-2xl border border-border bg-card p-4 space-y-2">
      <p className="text-ds-15 font-semibold leading-snug line-clamp-2" title={s.title}>{s.title}</p>
      <p className="text-ds-13 text-muted-foreground">{t("ddw.sug.areas", { from: s.pickup_area, to: s.dropoff_area })}</p>
      <p className="text-ds-15 font-semibold">
        {feeKnown && <span className="tabular-nums text-[hsl(var(--burnt-sienna))]" data-suggestion-pay="">{t("ddw.sug.pay", { price: formatPrice(pay.cents) })}</span>}
        <span className="font-normal">{s.extra_minutes === 1 ? t(feeKnown ? "ddw.sug.extra1" : "ddw.sug.extra1Alone") : t(feeKnown ? "ddw.sug.extraN" : "ddw.sug.extraNAlone", { n: s.extra_minutes })}</span>
      </p>
      {feeKnown && pay.feeTaken && (
        <p className="text-ds-12 text-muted-foreground" data-suggestion-setup-fee="">{t("ddv.q118.feeOpen", { fee: formatPrice(feeCents) })}</p>
      )}
      <p className="text-ds-13">{t("ddw.sug.pickup", { when: when(s.pickup_slot_start) })}</p>
      <Button type="button" size="sm" className="py-2 text-sm font-semibold tracking-normal shadow-none"
        disabled={take.isPending} onClick={() => take.mutate()}>
        {take.isPending ? t("ddw.sug.adding") : t("ddw.sug.add")}
      </Button>
      {hiredPayout.open && <HiredPayoutSetupDialog open kind="delivery" onOpenChange={(o) => { if (!o) hiredPayout.close(); }} />}
    </li>
  );
}

/**
 * The suggestions for the Helpr's route, or for the route with `withTaskId` (an open delivery they
 * are looking at) added. Renders nothing while loading, on no suggestion, or on an error (it is an
 * extra; the delivery list and the route still work), except the one answer a Helpr acts on: two
 * deliveries not yet picked up.
 */
export function RouteSuggestions({ withTaskId }: { withTaskId?: string }) {
  const qc = useQueryClient();
  useLanguage();
  const q = useQuery({
    queryKey: ["helpr-tasks", "suggest", withTaskId ?? null],
    queryFn: () => fetchRouteSuggestions(withTaskId ?? null),
    meta: { persist: false },
  });
  if (q.isError) {
    console.warn("[route suggestions]", q.error);
    // DEC-205: opened from an open delivery's "Deliveries on the way", a failed read says so, with Retry.
    return withTaskId
      ? <ErrorState variant="inline" title={t("ddv.q4.waysErr")} body={declutterErrorMessage(q.error)} onRetry={() => void q.refetch()} />
      : null;
  }
  const data = q.data;
  if (!data) return withTaskId ? <p className="text-ds-13 text-muted-foreground" role="status">{t("ddv.q4.waysChecking")}</p> : null;
  if (data.reason === "too_many_taken" && !withTaskId) {
    return <p className="text-ds-13 text-muted-foreground">{t("ddw.sug.tooMany")}</p>;
  }
  if (data.reason === "too_many_releases") {
    return <p className="text-ds-13 text-muted-foreground">{t("ddw.sug.tooManyReleases")}</p>;
  }
  // DEC-205: the toggle the Helpr pressed always answers, even when nothing is on the way.
  if (data.suggestions.length === 0) {
    return withTaskId ? <p className="text-ds-13 text-muted-foreground" role="status" data-route-suggestions-none="">{t("ddv.q4.waysNone")}</p> : null;
  }
  return (
    <section className="space-y-2" aria-label={t("ddw.sug.title")}>
      <h3 className="text-ds-15 font-semibold">{t("ddw.sug.title")}</h3>
      <ul className="space-y-2">
        {data.suggestions.map((s) => (
          <SuggestionRow key={s.task_id} s={s} onTaken={() => void qc.invalidateQueries({ queryKey: ["helpr-tasks", "suggest"] })} />
        ))}
      </ul>
      <p className="text-ds-12 text-muted-foreground">{t("ddw.addresses")}</p>
    </section>
  );
}
