/**
 * The Deliver tab's opening card (owner 2026-10-28: "it's still under declutter, not separate, just explain it
 * better"). What it is, what you need, and what a driver earns, in the driver's own pay: the example figures are
 * computed from the real rule (deliveryPriceCents, then helprTakeHomeCents: the delivery price, less the flat job fee,
 * rounded down to the dollar), never typed in, and no platform fee number is shown (members see no fee numbers).
 * Tips: the Helpr receives the whole tip (deliveryTip.ts, Q2453).
 */
import { useState } from "react";
import { ChevronDown, Truck } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { deliveryPriceCents, helprTakeHomeCents } from "@/lib/declutter/delivery";
import { formatPrice } from "@/lib/declutter/distance";
import { useLanguage } from "@/lib/i18n/language";
import { useDeliverHowBodyKey } from "@/lib/helprTasks/deliverIdStep";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeliverFee"; // the delivery Helpr setup-fee words (ddv.q118.fee*)
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import { firstDeliveryPay } from "@/lib/declutter/firstDeliveryPay";

/**
 * `collapsed` (audit DD D1): once the Helpr has a car saved, the card folds to its title, a button that opens it again.
 */
export function DeliverExplainer({ collapsed = false }: { collapsed?: boolean }) {
  // Audit 11-30 #41: in the member's language (enDeclSell ddv.*).
  const { t } = useLanguage();
  const howBodyKey = useDeliverHowBodyKey();
  const [opened, setOpened] = useState<boolean | null>(null);
  const open = opened ?? !collapsed;
  const title = t("ddv.title");
  const small = helprTakeHomeCents(deliveryPriceCents(["small"]));
  const large = helprTakeHomeCents(deliveryPriceCents(["large"]));
  // DEC-200: a Helpr whose first payout still owes the one-time setup fee is told the first one pays that much less.
  const { feeCents, feeKnown } = useDeliverFirstPayFee();
  const feeLine = feeKnown && firstDeliveryPay(small, feeCents).feeTaken;
  return (
    <Collapsible open={open} onOpenChange={setOpened} asChild>
    <section className="space-y-2 rounded-2xl border border-border/60 bg-card p-4" aria-labelledby="deliver-explainer-title" data-deliver-explainer="">
      {/* Folded, the title is a 44px button: centre the icon on it (B75 1440 shot: it sat above the title line). */}
      <div className={`flex gap-2 ${collapsed ? "items-center" : "items-start"}`}>
        <Truck className={`h-4 w-4 shrink-0 text-[hsl(var(--bark))] ${collapsed ? "" : "mt-1"}`} aria-hidden />
        <h2 id="deliver-explainer-title" className="text-base font-semibold min-w-0 flex-1">
          {collapsed ? (
            <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-2 text-left" data-deliver-explainer-toggle="">
              {title}
              <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
            </CollapsibleTrigger>
          ) : title}
        </h2>
      </div>
      <CollapsibleContent className="space-y-2">
      {/* Design audit 11-17 #18: three dense paragraphs (~110 words) opened the tab. Two short lines now; the steps and
          the rules sit behind "How deliveries work". */}
      <p className="text-ds-13 text-muted-foreground" data-deliver-what="">{t("ddv.what")}</p>
      <p className="text-ds-13 text-foreground" data-deliver-pay="">
        {t("ddv.payA")} <span className="font-semibold tabular-nums">{formatPrice(small)}</span>, {t("ddv.payOr")}{" "}
        <span className="font-semibold tabular-nums">{formatPrice(large)}</span> {t("ddv.payLarge")}
        {feeLine && <> <span data-deliver-pay-fee="">{t("ddv.q118.feeExample", { fee: formatPrice(feeCents) })}</span></>}
      </p>
      {/* FTUD-115: the pay is flat (OWN-5), so a short trip pays best; the unpaid drive to the pickup is said up front. */}
      <p className="text-ds-13 text-muted-foreground" data-deliver-pay-flat="">{t("ddv.payFlat")}</p>
      <details className="group" data-deliver-how="">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-ds-13 font-semibold text-[hsl(var(--olivewood))] [&::-webkit-details-marker]:hidden">
          {t("ddv.how")}
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="space-y-2 pb-1">
          {/* FTU-0754: while the ID check is on, the steps also say a delivery Helpr shows a photo ID once (Stripe). */}
          <p className="text-ds-13 text-muted-foreground" data-deliver-how-body="">{t(howBodyKey)}</p>
          {/* BUY-45: the rules helpr_task_accept and helpr_task_sweep apply (20261031102758, 20261031014011). */}
          {/* FTUD-116: short bullets that lead with "the first one is just a warning", not one long penalty paragraph. */}
          <ul className="list-disc space-y-1 pl-5 text-ds-13 text-muted-foreground" data-deliver-rules="">
            {(["ddv.rule.warn", "ddv.rule.when", "ddv.rule.limits"] as const).map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
        </div>
      </details>
      </CollapsibleContent>
    </section>
    </Collapsible>
  );
}
