import { FileCheck2, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FORM_1099K_TRANSACTION_THRESHOLD, form1099kGrossLabel } from "@/lib/moneyLimits";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

interface ThresholdBannerProps {
  ytdYear: number;
  onOpenExport: () => void;
  onDismiss: () => void;
}

// 1099-K banner — appears once YTD payouts cross the federal gross
// threshold. Quiet, dismissible per-user-per-year so it doesn't nag
// after the helper has seen it. Tapping the CTA opens the existing PDF
// tax-export dialog (no new flow).
//
// The figure is imported, never typed: this headline said "$600" while the
// tax note at the bottom of the same tab said $20,000 / 200 transactions.
// One screen, two answers about the same tax form.
export function ThresholdBanner({ ytdYear, onOpenExport, onDismiss }: ThresholdBannerProps) {
  const { t } = useLanguage(); // FTU-1369: in the member's language.
  return (
    <div
      className="rounded-2xl p-4 flex items-start gap-3"
      style={{
        background:
          "radial-gradient(70% 90% at 0% 0%, hsl(var(--amber-tint) / 0.16) 0%, transparent 60%), " +
          "hsla(0, 0%, 100%, 0.6)",
        border: "0.5px solid hsl(var(--amber-tint) / 0.34)",
        boxShadow:
          "inset 0 1px 1px 0 rgba(255, 255, 255, 0.55), " +
          "0 1px 2px hsl(var(--olivewood) / 0.05), " +
          "0 8px 18px -6px hsl(var(--olivewood) / 0.10)",
      }}
    >
      <span
        className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
        style={{
          background: "hsl(var(--amber-tint) / 0.18)",
          color: "hsl(var(--amber-tint))",
        }}
      >
        <FileCheck2 className="w-4 h-4" />
      </span>
      <div className="flex-1 min-w-0">
        <h3
          className="font-display font-bold leading-tight text-ds-16"
          style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
        >
          {t("mny.x.thTitle", { amount: form1099kGrossLabel(), year: ytdYear })}
        </h3>
        <p
          className="font-sans mt-1 leading-snug text-ds-12"
          style={{ color: "hsl(var(--olivewood) / 0.8)" }}
        >
          {t("mny.x.thBody", { n: FORM_1099K_TRANSACTION_THRESHOLD })}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <Button type="button" variant="primary" size="sm" onClick={onOpenExport} className="text-ds-13">
            <FileText className="w-3.5 h-3.5" />
            {t("mny.x.thCta")}
          </Button>
        </div>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="iconCompact"
        onClick={onDismiss}
        aria-label={t("mny.x.thDismiss")}
        className="shrink-0 -mr-1 -mt-1 ctl-exit text-muted-foreground hover:text-foreground"
      >
        <X className="w-4 h-4" />
      </Button>
    </div>
  );
}
