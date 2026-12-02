/**
 * Polish 12-02 #194: on Send a gift card, an amount over the limit showed two contradicting lines together: "You'll
 * be charged $5,001.xx in total" beside "The largest single gift card is $500." Over the limit the charge sentence is
 * not drawn, so only the limit error shows; back under the limit, the charge sentence returns.
 *
 * @mutate src/pages/profile/GiftCard.tsx |                   {!amountTooLarge && <>{" "}{giftChargeSentence(giftTotalCents)}</>} |                   {" "}{giftChargeSentence(giftTotalCents)}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({ default: () => null }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async () => {} }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: async () => ({ data: null, error: new Error("not under test") }) } },
}));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-donor", email: "donor@example.com" }, profile: { full_name: "Dana Donor" }, isLoading: false }),
}));
vi.mock("@/pages/profile/giftCards/useGiftClaimAndReturn", () => ({ useGiftClaimAndReturn: () => ({ claiming: false, claimGift: () => {} }) }));
vi.mock("@/pages/profile/giftCards/useGiftCardLists", () => ({
  useGiftCardLists: () => ({
    myDonated: [], loadingDonated: false, donatedFailed: false, donatedFetching: false, refetchDonated: () => {}, donatedStatus: "success", donatedFetchStatus: "idle",
    myReceived: [], loadingReceived: false, receivedFailed: false, receivedFetching: false, refetchReceived: () => {}, receivedStatus: "success", receivedFetchStatus: "idle",
  }),
}));
vi.mock("@/pages/profile/giftCards/RecipientPicker", () => ({ RecipientPicker: () => null }));

import GiftCard from "@/pages/profile/GiftCard";

afterEach(cleanup);

const CHARGED = /charged \$[\d,.]+ in total/;

describe("#194 an over-limit gift amount shows only the limit error", () => {
  it("5001: the limit error and no charge sentence; 50: the charge sentence is back", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=gift_card"]}><GiftCard /></MemoryRouter></QueryClientProvider>);
    const input = document.getElementById("gift-custom-amount") as HTMLInputElement;
    expect(input).not.toBeNull();
    const help = () => document.getElementById("gift-amount-help")?.textContent ?? "";

    fireEvent.change(input, { target: { value: "5001" } });
    expect(screen.getByText("The largest single gift card is $500.")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(help()).toContain("per gift card");
    expect(help()).not.toMatch(/charged/);
    expect(document.body.textContent ?? "").not.toMatch(CHARGED);

    fireEvent.change(input, { target: { value: "50" } });
    expect(screen.queryByText("The largest single gift card is $500.")).toBeNull();
    expect(help()).toMatch(CHARGED);
    expect(help()).toMatch(/charged \$5\d(\.\d\d)? in total/);
  });
});
