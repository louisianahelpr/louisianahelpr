import { CheckCircle } from "lucide-react";
import { useFirstPayoutFeeCents } from "@/hooks/useFirstPayoutFee";
import { formatCents } from "@/lib/shops/formatCents";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-342: the one-time payout setup fee (owner 11-20: taken from the first payout, kept), said on the setup card
 * BEFORE the tap, not only on Money after the fact. Hidden once paid, and while the amount is not known (0).
 */
export function SetupFeeStartLine() {
  const cents = useFirstPayoutFeeCents();
  if (cents <= 0) return null;
  return (
    <li data-payout-setup-fee className="flex items-start gap-1.5 font-sans text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
      <CheckCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "hsl(var(--accent-ink))" }} aria-hidden />
      {wordInLang("mny.ps.setupFee", `A one-time ${formatCents(cents)} account setup fee comes out of your first payout.`, { amount: formatCents(cents) })}
    </li>
  );
}
