/**
 * PaymentSuccess's mark above the heading (split out of PaymentSuccess.tsx, a god component, on 2026-12-03).
 * The badge is a claim too: it only draws its checkmark when the payment is confirmed held. Every other state gets
 * an honest mark (spinner while checking, alert once we know we don't know).
 */
import { AlertTriangle, Landmark, Loader2, Search } from "lucide-react";
import { InlineSuccessCheck } from "@/components/feedback/SuccessMoment";
import type { ConfirmState } from "./paymentReturnCopy";

export function PaymentStateMark({ isHeld, confirmState }: { isHeld: boolean; confirmState: ConfirmState }) {
  return (
    <div className="flex justify-center">
      {isHeld ? (
        <InlineSuccessCheck size={88} />
      ) : confirmState === "checking" ? (
        <Loader2
          className="w-11 h-11 animate-spin"
          style={{ color: "hsl(var(--olivewood) / 0.7)" }}
          aria-hidden="true"
        />
      ) : confirmState === "bank_pending" ? (
        // JOB-097: a bank payment on its way is not a problem, so no alert mark (the bank, as Posts shows it).
        <Landmark
          className="w-11 h-11"
          style={{ color: "hsl(var(--olivewood) / 0.7)" }}
          aria-hidden="true"
          data-testid="payment-bank-pending-mark"
        />
      ) : confirmState === "unknown" ? (
        // V-292 (fix queue 12-03 Q3-20): we only couldn't see the payment from here, so a calm magnifying glass, not a
        // warning triangle that reads as "your money is lost".
        <Search
          className="w-11 h-11"
          style={{ color: "hsl(var(--olivewood) / 0.7)" }}
          aria-hidden="true"
          data-testid="payment-unknown-mark"
        />
      ) : (
        // Olive, not rust (spec v2 §1.1: rust is money only). The words say
        // what went wrong; the mark only says "look here".
        <AlertTriangle
          className="w-11 h-11"
          style={{ color: "hsl(var(--bark))" }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
