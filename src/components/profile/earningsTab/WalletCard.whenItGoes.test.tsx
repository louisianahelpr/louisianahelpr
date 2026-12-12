/**
 * A3-89 (lead 11-01): with instant payouts off the Wallet said "$40.00 ready to pay out" with no button and no date,
 * and a "LIVE" pill no member can read. Now the Available line says when the money reaches the bank: a payout Stripe
 * already has on its way gives its exact arrival day; otherwise the daily schedule (stripe-connect) sends it on its
 * own, usually within two business days. FTU-1376: the instant Cash out tile is gone (memberships retired), so
 * "ready to pay out" never shows.
 *
 * @mutate src/components/profile/earningsTab/WalletCard.tsx | export function availableLine(stripeData: StripePayoutData, now: Date = new Date(), openFailure = false, bankTransfers = false): string { | export function availableLine(stripeData: StripePayoutData, now: Date = new Date(), openFailure = false, bankTransfers = false): string { return tr("mny.w.ready");
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |   if (onWay) return | if (false) return
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |     if (d.getDay() !== 0 && d.getDay() !== 6) left--; |     left--;
 * @mutate src/components/profile/earningsTab/WalletCard.tsx |   if (!stripeData.payouts_enabled) return tr("mny.w.afterSetup"); |
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { WalletCard, availableLine, twoBusinessDaysFrom } from "./WalletCard";
import type { StripePayoutData } from "./types";

const base: StripePayoutData = {
  connected: true, payouts_enabled: true, available: [{ amount: 4_000, currency: "usd" }], pending: [], instant_available: [], payouts: [],
};
const card = (data: StripePayoutData) => render(
  <WalletCard stripeData={data} refreshing={false} availableTotal={4_000} pendingTotal={11_300} onRefresh={() => {}} />,
);

describe("WalletCard says when the money reaches the bank (A3-89)", () => {
  it("instant off, nothing on its way: 'goes to your bank on its own · usually by <2 business days>', no 'ready to pay out', no LIVE", () => {
    card(base);
    const line = screen.getByTestId("wallet-available-line").textContent!;
    expect(line).toMatch(/^goes to your bank on its own · usually by [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/);
    expect(document.body.textContent).not.toMatch(/ready to pay out/);
    expect(document.body.textContent).not.toMatch(/LIVE/);
  });

  it("a payout Stripe has on its way: its exact arrival day", () => {
    const arrival = Date.UTC(2026, 10, 3, 18) / 1000; // Tue Nov 3 2026
    const line = availableLine({ ...base, payouts: [{ id: "po_1", amount: 4000, currency: "usd", status: "in_transit", arrival_date: arrival, method: "standard", created: arrival - 86400, description: null }] });
    expect(line).toBe("sent to your bank · arrives Tue, Nov 3"); // FTU-1359: never "on its way" (the tile's words)
  });

  it("two business days skips the weekend: Friday -> Tuesday, Monday -> Wednesday", () => {
    expect(twoBusinessDaysFrom(new Date(2026, 10, 6)).getDate()).toBe(10); // Fri Nov 6 -> Tue Nov 10
    expect(twoBusinessDaysFrom(new Date(2026, 10, 9)).getDate()).toBe(11); // Mon Nov 9 -> Wed Nov 11
  });

  it("payouts not enabled: says setup comes first, never 'on its own'", () => {
    expect(availableLine({ ...base, payouts_enabled: false })).toBe("goes to your bank once payout setup is done");
  });

  // Audit 11-30 #93: a $0 balance promises no payout day, and the pending figure wears a clock, not a spinner.
  // @mutate src/components/profile/earningsTab/WalletCard.tsx |           ) : availableTotal === 0 ? ( |           ) : false ? (
  it("at $0 the Available line promises no day, and Pending has no spinner", () => {
    const { container } = render(
      <WalletCard stripeData={base} refreshing={false} availableTotal={0} pendingTotal={0} onRefresh={() => {}} />,
    );
    expect(screen.queryByTestId("wallet-available-line")).toBeNull();
    expect(container.querySelector(".lucide-loader-circle, .lucide-loader2, .lucide-loader")).toBeNull();
  });

  it("FTU-1376: an instant balance draws no Cash out tile and the line still says when it reaches the bank", () => {
    card({ ...base, instant_available: [{ amount: 4_000, currency: "usd" }] });
    expect(screen.getByTestId("wallet-available-line").textContent).toMatch(/^goes to your bank on its own/);
    expect(screen.queryByRole("button", { name: /cash out/i })).toBeNull();
  });
});
