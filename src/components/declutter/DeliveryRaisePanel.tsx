/**
 * "Raise the pay" on the buyer's delivery (spec row 40, Q1929; migration
 * 20261021185418). Shown under the delivery while no Helpr has taken it: the
 * buyer offers more, sees exactly what the second card payment costs (one
 * "You pay now" total, never a fee line: owner 2026-10-25, issue #3672), and pays it on a Stripe page. Nothing changes until
 * that payment goes through; a raise the delivery never uses comes back in
 * full. Every rule (who, when, how much) is enforced in SQL; this only explains it.
 */
import { wholeDollarsBox, wholeDollarsShown, wholeDollarsTyped } from "@/lib/moneyInput";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ErrorState } from "@/components/ui/ErrorState";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice } from "@/lib/declutter/distance";
import { startDeliveryRaise, type DeliveryRaise } from "@/lib/declutter/deliveryRaise";
import { deliveryRaiseQuery } from "@/lib/declutter/deliveryRaiseQuery";
import { raiseCardFeeCents, RAISE_MIN_CENTS } from "@/lib/declutter/raiseFee";
import { useCheckoutPage } from "@/components/payments/useCheckoutPage";
import { asksForEmbeddedCheckout } from "@/lib/payments/checkoutPage";
import { useFeature } from "@/hooks/useFeature";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { t as tr, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclDeliver";

const money = "font-semibold tabular-nums text-[hsl(var(--accent-ink))]";
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function raiseLine(r: DeliveryRaise): string {
  if (r.status === "applied") return tr("ddw.raise.applied", { price: formatPrice(r.raise_cents) });
  // What actually goes back: the server's refund_cents (a buyer-side cancel keeps part of it). The line says the
  // amount coming back and nothing about why the rest is kept (owner 2026-10-25: no fee names, issue #3672).
  const back = typeof r.refund_cents === "number" ? r.refund_cents : r.total_cents;
  if (r.status === "refunded") return tr("ddw.raise.refunded", { price: formatPrice(back) });
  return tr("ddw.raise.coming", { price: formatPrice(back) });
}

export function DeliveryRaisePanel({ orderId }: { orderId: string }) {
  const qc = useQueryClient();
  useLanguage();
  const status = useQuery(deliveryRaiseQuery(orderId));
  // FTU-0984: the field starts empty and the form stays folded behind "No Helpr yet? Offer more pay", so a buyer who
  // just paid is not met with a filled-in second payment.
  const [dollars, setDollars] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  // Phase W (owner 11-27): on the website, Stripe's form opens inside our own sheet (embedded_checkout switch).
  const embeddedOn = useFeature("embedded_checkout");
  const checkoutPage = useCheckoutPage();
  const raise = useMutation({
    mutationFn: (cents: number) => startDeliveryRaise(orderId, cents, asksForEmbeddedCheckout(embeddedOn)),
    onSuccess: async (res) => {
      if (res.paid || !res.page) {
        toast(tr("ddw.raise.through"));
        void qc.invalidateQueries({ queryKey: ["declutter", "delivery-raise", orderId] });
        return;
      }
      setOpening(true);
      try {
        await checkoutPage.open(res.page, () => {
          setOpening(false);
          void qc.invalidateQueries({ queryKey: ["declutter", "delivery-raise", orderId] });
          void qc.invalidateQueries({ queryKey: ["helpr-tasks"] });
        });
      } catch (err) {
        // The payment sheet could not load (offline, a replaced chunk): Raise is pressable again; onError shows why.
        setOpening(false);
        throw err;
      }
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  if (status.isError) {
    // The switch turned off mid-sale: there is nothing to raise, so nothing to show.
    if (/feature_disabled/.test(String((status.error as { message?: unknown })?.message ?? ""))) return null;
    return <ErrorState variant="inline" title={tr("ddw.raise.loadErr")} body={declutterErrorMessage(status.error)} onRetry={() => void status.refetch()} />;
  }
  const s = status.data;
  if (!s || (!s.can_raise && s.raises.length === 0)) return null;
  const whole = wholeDollarsTyped(dollars);
  const cents = Number(whole) * 100;
  const valid = whole !== "" && cents >= RAISE_MIN_CENTS && cents <= s.room_cents;
  const fee = valid ? raiseCardFeeCents(cents) : 0;
  const busy = raise.isPending || opening;
  return (
    <section className="space-y-3 border-t border-border pt-3" aria-label={tr("ddw.raise.title")}>
      <div className="space-y-1">
        <h3 className="text-ds-15 font-semibold">{s.can_raise ? tr("ddw.raise.title") : tr("ddw.raise.pay")}</h3>
        {s.can_raise && (
          <p className="text-ds-13 text-muted-foreground">
            {tr("ddv.raise.line")}
          </p>
        )}
      </div>
      {s.raises.length > 0 && (
        <ul className="space-y-1 text-ds-13">
          {s.raises.map((r, i) => <li key={`${r.paid_at ?? ""}-${i}`}>{raiseLine(r)}</li>)}
        </ul>
      )}
      {s.can_raise && !formOpen && (
        <Button type="button" variant="outline" size="sm" onClick={() => setFormOpen(true)}>
          {tr("ddv.raise.open")}
        </Button>
      )}
      {s.can_raise && formOpen && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !busy) raise.mutate(cents);
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={`raise-${orderId}`} className="block text-ds-13 font-semibold">{tr("ddw.raise.add")}</label>
            <div className="flex h-[52px] items-center gap-1 rounded-[14px] border border-border bg-background px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring">
              <span className={money} aria-hidden>$</span>
              <Input
                look="bare"
                id={`raise-${orderId}`}
                inputMode="numeric"
                value={dollars}
                onChange={(e) => setDollars(wholeDollarsBox(e.target.value, 3))}
                onBlur={() => setDollars(wholeDollarsShown)}
                className="text-ds-15 font-semibold tabular-nums text-[hsl(var(--accent-ink))] focus-visible:ring-0"
              />
            </div>
            <p className="text-ds-12 text-muted-foreground">
              {tr("ddw.raise.range", { min: formatPrice(RAISE_MIN_CENTS), max: formatPrice(s.room_cents) })}
            </p>
          </div>
          <dl className="space-y-1 text-ds-13">
            <div className="flex items-center justify-between gap-3">
              <dt>{tr("ddw.raise.added")}</dt>
              <dd className={money}>{valid ? formatPrice(cents) : "-"}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-1 font-semibold">
              <dt>{tr("ddw.raise.now")}</dt>
              <dd className={money}>{valid ? formatPrice(cents + fee) : "-"}</dd>
            </div>
          </dl>
          <p className="text-ds-12 text-muted-foreground">
            {tr("ddw.raise.second")}
            {s.open_until ? ` ${tr("ddw.raise.back", { when: when(s.open_until) })}` : ""}
          </p>
          <Button type="submit" size="sm" className="w-full" disabled={!valid || busy}>
            {busy ? tr("ddw.raise.opening") : tr("ddw.raise.title")}
          </Button>
        </form>
      )}
      {checkoutPage.sheet}
    </section>
  );
}
