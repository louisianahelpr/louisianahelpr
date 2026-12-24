/**
 * JOB-342: the payout setup card says, before the tap, that Stripe may ask for a photo of the ID, and that the
 * one-time setup fee (owner 11-20) comes out of the first payout. Hidden once the fee is paid.
 *
 * @mutate src/components/payouts/payoutSourcesLine.ts | , and sometimes a photo of your ID. | .
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ cents: 200 }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => h.cents }));

import { SetupFeeStartLine } from "@/components/payouts/SetupFeeStartLine";
import { PAYOUT_START_POINTS } from "@/components/payouts/payoutSourcesLine";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

describe("JOB-342: the setup card says what Stripe asks and the one-time fee", () => {
  it("names the fee when one is due", () => {
    h.cents = 200;
    render(<ul><SetupFeeStartLine /></ul>);
    expect(screen.getByText("A one-time $2.00 account setup fee comes out of your first payout.")).toBeTruthy();
  });

  it("says nothing once it is paid (or unknown)", () => {
    h.cents = 0;
    const { container } = render(<ul><SetupFeeStartLine /></ul>);
    expect(container.textContent).toBe("");
  });

  it("the first point names the ID photo, in English and Spanish", () => {
    expect(PAYOUT_START_POINTS[0][1]).toMatch(/sometimes a photo of your ID/);
    expect(enMoneyPages["mny.ps.pt1"]).toBe(PAYOUT_START_POINTS[0][1]);
    expect(esMoneyPages["mny.ps.pt1"]).toMatch(/foto de su identificación/);
    expect(esMoneyPages["mny.ps.setupFee"]).toMatch(/\{amount\}/);
  });
});
