/**
 * Phase W (owner 2026-11-27: "checkout should never leave the app/site, like Vinted/Depop"), gift card #13, the
 * client half: with the `embedded_checkout` switch on (website), "Continue to checkout" asks create-gift-card-checkout
 * for an embedded page and opens Stripe's form inside our own sheet; switch off (or a hosted answer) it opens Stripe's
 * hosted page through openExternalUrl, exactly as before. The server half: src/test/edge/giftCardEmbeddedCheckout.test.ts.
 *
 * @mutate src/pages/profile/GiftCard.tsx |       {checkoutPage.sheet} |       {null}
 * @mutate src/pages/profile/GiftCard.tsx | ...(asksForEmbeddedCheckout(embeddedOn) ? { embedded: true } : {}), | ...({}),
 * @mutate src/pages/profile/GiftCard.tsx |       await checkoutPage.open(page); |       if (page.kind === "hosted") await checkoutPage.open(page);
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  embeddedOn: false,
  invoked: [] as Array<{ name: string; body: Record<string, unknown> }>,
  opened: [] as string[],
}));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => key === "embedded_checkout" && state.embeddedOn }));
vi.mock("@/components/payments/EmbeddedCheckoutSheet", () => ({
  default: ({ clientSecret }: { clientSecret: string }) => <div data-testid="embedded-sheet" data-secret={clientSecret} />,
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (url: string) => { state.opened.push(url); } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (name: string, { body }: { body: Record<string, unknown> }) => {
        state.invoked.push({ name, body });
        return body.embedded === true
          ? { data: { client_secret: "cs_test_gift_secret_1", publishable_key: "pk_test_1" }, error: null }
          : { data: { url: "https://checkout.stripe.test/gift" }, error: null };
      },
    },
  },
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
// The picker's own search is not under test: one button picks a recipient.
vi.mock("@/pages/profile/giftCards/RecipientPicker", () => ({
  RecipientPicker: ({ onSelect }: { onSelect: (m: { user_id: string; full_name: string }) => void }) => (
    <button type="button" onClick={() => onSelect({ user_id: "u-friend", full_name: "Fran Friend" })}>pick friend</button>
  ),
}));

import GiftCard from "@/pages/profile/GiftCard";

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=gift_card"]}><GiftCard /></MemoryRouter></QueryClientProvider>);
}

async function checkout() {
  fireEvent.click(screen.getByRole("button", { name: "pick friend" }));
  fireEvent.click(screen.getByRole("button", { name: "$25" }));
  const go = screen.getByRole("button", { name: "Continue to checkout" });
  await waitFor(() => expect(go).not.toBeDisabled());
  fireEvent.click(go);
}

beforeEach(() => {
  state.embeddedOn = false;
  state.invoked = [];
  state.opened = [];
});

describe("GiftCard checkout: phase W embedded page on the website", () => {
  it("switch on: asks for an embedded page and opens Stripe's form in our own sheet, never Stripe's site", async () => {
    state.embeddedOn = true;
    show();
    await checkout();
    expect((await screen.findByTestId("embedded-sheet")).getAttribute("data-secret")).toBe("cs_test_gift_secret_1");
    expect(state.invoked).toHaveLength(1);
    expect(state.invoked[0].name).toBe("create-gift-card-checkout");
    expect(state.invoked[0].body).toMatchObject({ amount: 25, recipient_id: "u-friend", embedded: true });
    expect(state.opened).toEqual([]);
  });

  it("switch off: exactly today's request (no embedded flag) and Stripe's hosted page", async () => {
    show();
    await checkout();
    await waitFor(() => expect(state.opened).toEqual(["https://checkout.stripe.test/gift"]));
    expect(state.invoked[0].body).not.toHaveProperty("embedded");
    expect(screen.queryByTestId("embedded-sheet")).toBeNull();
  });
});
