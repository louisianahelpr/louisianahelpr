/**
 * Audit ml-1216 lane ftu-05, FTU-0551: the Working card's figure already has the one-time setup fee taken off, but only
 * /jobs/:id said why. The expanded card's money band now says so while the fee is owed and the pay is held.
 *
 * @mutate src/pages/jobs/appliedJobCard/HelperMoneyNotices.tsx |   if (!problem && !setupOwed && !feeNote) return null; |   if (!problem && !setupOwed) return null;
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/payoutAfterHireSwitch", () => ({ usePayoutAfterHireOn: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: { stripe_account_id: "acct", stripe_payouts_enabled: true, payouts_enabled: true } }) }));
vi.mock("@/lib/payoutAfterHire", () => ({ payoutAccountReady: () => true }));

import { HelperMoneyNotices } from "@/pages/jobs/appliedJobCard/HelperMoneyNotices";

describe("FTU-0551 the setup fee is explained on the Jobs card", () => {
  it("held pay, fee owed: says the fee comes from the first payout", () => {
    render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "accepted" }} hired amountLabel="$48" only="setup" firstPayoutFee={2} />);
    expect(screen.getByTestId("helpr-setup-fee-note").textContent).toBe("Includes the one-time $2 account setup fee, taken from your first payout.");
  });
  it("no fee owed, or the money already moved: nothing", () => {
    const a = render(<HelperMoneyNotices job={{ payment_status: "escrow", status: "accepted" }} hired amountLabel="$48" only="setup" firstPayoutFee={0} />);
    expect(a.container.textContent).toBe("");
    a.unmount();
    const b = render(<HelperMoneyNotices job={{ payment_status: "released", status: "completed" }} hired amountLabel="$48" only="setup" firstPayoutFee={2} />);
    expect(b.container.textContent).toBe("");
  });
});
