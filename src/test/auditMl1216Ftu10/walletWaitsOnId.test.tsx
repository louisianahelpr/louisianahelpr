/**
 * FTU-1464 (first-time user audit 12-3): the server holds a payout until the one-time ID check
 * (payout_waits_on_identity), and only a notification said so. The Money wallet now says why, in words only (no
 * verify button on Money without the owner's OK); EarningsTab reads the server's answer through useTipWaitsOnId.
 * @mutate src/components/profile/earningsTab/WalletCard.tsx | {waitsOnId && ( | {!waitsOnId && (
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { WalletCard } from "@/components/profile/earningsTab/WalletCard";
import type { StripePayoutData } from "@/components/profile/earningsTab/types";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const stripeData: StripePayoutData = { connected: true, payouts_enabled: true, available: [], pending: [{ amount: 5_000, currency: "usd" }], instant_available: [], payouts: [] };

describe("FTU-1464: Money says when pay waits on the ID check", () => {
  it("draws the line, with no button, when the server holds payouts for the ID check", () => {
    const { container } = render(<WalletCard stripeData={stripeData} refreshing={false} availableTotal={0} pendingTotal={5_000} onRefresh={() => {}} waitsOnId />);
    const line = container.querySelector("[data-wallet-waits-on-id]");
    expect(line?.textContent).toBe(enMoneyPages["mny.w.waitsOnId"]);
    expect(line?.querySelector("a, button")).toBeNull();
  });

  it("draws nothing otherwise", () => {
    const { container } = render(<WalletCard stripeData={stripeData} refreshing={false} availableTotal={0} pendingTotal={5_000} onRefresh={() => {}} />);
    expect(container.querySelector("[data-wallet-waits-on-id]")).toBeNull();
  });

  it("has a Spanish twin and EarningsTab passes the server's answer", () => {
    expect((esMoneyPages as Record<string, string>)["mny.w.waitsOnId"]).toMatch(/verificación de identidad/);
    const tab = readFileSync("src/components/profile/EarningsTab.tsx", "utf8");
    expect(tab).toContain("const waitsOnId = useTipWaitsOnId(user?.id, !!stripeData?.connected);");
    expect(tab).toContain("waitsOnId={waitsOnId}");
    expect(enMoneyPages["mny.w.waitsOnId"]).not.toMatch(/[—–]/);
  });
});
