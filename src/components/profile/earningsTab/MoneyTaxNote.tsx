import { Info } from "lucide-react";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enMoneyPages";

/**
 * The tax note that closes the Earned half. Fix queue 12-03 Q3-24 (V-311): two short lines at body size, capped at a
 * readable width (max-w-prose, a text measure: a Profile tab sets no page measure of its own, onePageColumn), Stripe introduced, no trailing "(IRS)", and the link reads as a link ("Learn more on IRS.gov",
 * underlined). Still no typed threshold (2026-09-06: the federal 1099-K line has moved repeatedly, so a typed number
 * goes stale); the IRS page has the current one. The threshold constants stay in moneyLimits.ts for ThresholdBanner.
 */
export function MoneyTaxNote() {
  const { t } = useLanguage();
  return (
    <div className="text-ds-14 text-muted-foreground leading-relaxed pt-2 flex gap-2 max-w-prose" data-money-tax-note="">
      <Info className="w-4 h-4 mt-1 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        <p>
          <strong className="text-muted-foreground">{t("mny.taxLead2")}</strong> {t("mny.taxBody2")}
        </p>
        <p>
          {t("mny.taxBody3")}{" "}
          <a
            href="https://www.irs.gov/businesses/understanding-your-form-1099-k"
            target="_blank"
            rel="noopener noreferrer"
            className="link-standard underline underline-offset-2 tap-44 font-semibold"
          >
            {t("mny.learnMoreIrs")}
          </a>
        </p>
      </div>
    </div>
  );
}
