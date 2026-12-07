// Roadmap F4a (owner 2026-10-15) and FTU-1376: memberships are retired (owner
// 2026-11-04), so instant cash-out is gone for EVERYONE and nothing offers an
// upgrade. The wallet has no instant tile, no plan chip, no upgrade tap, even
// with an instant balance on the Stripe account. The instant-payout edge
// function refuses on the memberships switch
// (src/test/edge/instant-payout-fee-alerts.test.ts, F4a describe).
//
// @mutate src/components/profile/earningsTab/WalletCard.tsx |       {/* FTU-0672: the payout card's words | <button type="button">Instant cash out</button>{/* FTU-0672: the payout card's words
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { WalletCard } from "./WalletCard";
import type { StripePayoutData } from "./types";

const stripeData: StripePayoutData = {
  connected: true,
  payouts_enabled: true,
  available: [{ amount: 12_000, currency: "usd" }],
  pending: [],
  instant_available: [{ amount: 12_000, currency: "usd" }],
  payouts: [],
};

describe("WalletCard: no instant cash-out and no upgrade (F4a, memberships retired)", () => {
  it("an instant balance draws no instant tile, no Cash out button, no subscribe copy, no plan chip", () => {
    render(<WalletCard stripeData={stripeData} refreshing={false} availableTotal={12_000} pendingTotal={0} onRefresh={() => {}} />);
    expect(screen.queryByText(/instant cash out/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /cash out/i })).toBeNull();
    expect(screen.queryByText(/subscribe/i)).toBeNull();
    expect(screen.queryByText(/^basic$/i)).toBeNull();
  });

  it("control: the card still draws the balance it was given", () => {
    render(<WalletCard stripeData={stripeData} refreshing={false} availableTotal={12_000} pendingTotal={0} onRefresh={() => {}} />);
    expect(screen.getByText("$120.00")).toBeTruthy();
  });
});
