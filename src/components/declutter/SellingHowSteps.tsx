/**
 * FTU-1184 (fix queue 12-03): a first-time seller's Selling tab said nothing about the basic deal: how a sale is paid,
 * who pays the fee, how the item gets to the buyer, and when the money comes. Three short steps, shown on Selling
 * until the seller's first sale. The money words follow the real rules: the seller keeps the whole price and the
 * buyer pays the fee (money.ts, dof.keepA), the payout goes 24 hours after the handover (dpo.after24), and payouts
 * are set up at the first sale.
 *
 * D-004 (design audit 12-21): `folded` is one quiet "How selling works" line that opens on tap, for a seller whose
 * listing is already on the page. A seller with nothing listed still reads the steps open.
 */
import { ChevronDown } from "lucide-react";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclutter";

const STEPS = ["decl.sl.how1", "decl.sl.how2", "decl.sl.how3"] as const;

export function SellingHowSteps({ folded = false }: { folded?: boolean }) {
  const { t } = useLanguage();
  const steps = (
    <ol className="mt-2 space-y-2">
      {STEPS.map((k, i) => (
        <li key={k} className="flex gap-3 text-ds-14 text-foreground">
          <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-ds-13 font-semibold tabular-nums">{i + 1}</span>
          <span className="min-w-0">{t(k)}</span>
        </li>
      ))}
    </ol>
  );
  if (folded) {
    return (
      <details className="group" data-selling-how="folded">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-ds-14 font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
          {t("decl.sl.howTitle")}
          <ChevronDown aria-hidden className="h-4 w-4 transition-transform group-open:rotate-180" />
        </summary>
        {steps}
      </details>
    );
  }
  return (
    <section aria-labelledby="selling-how-title" className="rounded-[20px] border border-border bg-card p-4" data-selling-how="">
      <h3 id="selling-how-title" className="text-ds-15 font-semibold text-foreground">{t("decl.sl.howTitle")}</h3>
      {steps}
    </section>
  );
}
