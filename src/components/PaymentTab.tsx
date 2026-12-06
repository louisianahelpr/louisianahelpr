import { useCallback, useEffect, useState } from "react";
import { PayoutSetupForm } from "@/components/PayoutSetupForm";
import { useCurrentUser } from "@/hooks/useCurrentUser";

interface PaymentTabProps {
  /** Fires once every query this block renders from has answered — the setup
   *  form — so its height is final. EarningsTab keeps the
   *  connect card's bones in its slot until then (that slot only; the page
   *  itself never waits for Stripe, owner 2026-10-04). */
  onSettled?: () => void;
}

/**
 * The PAYOUT ACCOUNT block of the Money tab: Stripe connect state
 * (PayoutSetupForm). The "Next expected" estimate (last payout + 7 days) was
 * removed (owner 2026-10-25): it showed a date already past.
 *
 * It renders at the top of the Money tab while payouts are not set up (the
 * "Connect to start earning" card), and at the bottom of the Earned half once
 * they are (the bank account). Two things left it with Q1177:
 *  - "Last payout · $X on date" — the payouts list states every payout with
 *    its amount and date, so this line was the same fact twice.
 *  - The Spent card, which is now the Spent half of the tab (SpentSection),
 *    with its range row, unchanged figures and the jobs it sums.
 */
export function PaymentTab({ onSettled }: PaymentTabProps) {
  const { user } = useCurrentUser();
  // The "back from Stripe" line moved to the top of the Money tab (ConnectReturnBanner, FTU-0670): here it sat at the
  // bottom of the Earned half once a bank was on file.
  const [formSettled, setFormSettled] = useState(false);
  const markFormSettled = useCallback(() => setFormSettled(true), []);
  const settled = !!user?.id && formSettled;
  useEffect(() => {
    if (settled) onSettled?.();
  }, [settled, onSettled]);

  return (
    <div className="space-y-section">
      {/* Hidden when the form renders nothing (setup switched off, no account). */}
      <section className="space-y-2 has-[>div:empty]:hidden">
        <div className="rounded-2xl liquid-glass p-card">
          <PayoutSetupForm onSettled={markFormSettled} />
        </div>
      </section>

    </div>
  );
}
