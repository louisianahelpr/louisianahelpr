/**
 * Fix queue 1203, packet Q4-10, FTU-1777 second half. The first half (newest first inside each Buying group) is in
 * q4-10.test.tsx. LIVE (B, 375): after Confirm on a free claim the order that needs the next step sat about 4,000 px
 * down the Buying list and the toast ("It's set. Next: choose your pickup time.") had no way to it. Confirm now puts
 * the new order in the link (?tab=buying&order=<id>), so the card opens and scrolls into view the same way a notice's
 * order link does (useScrollToLinkedOrder). The link is set after the cart is read again, so the order is on the list
 * and "We couldn't find that order" never shows.
 *
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |       showNewOrder(orderId); |       void orderId;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

const ORDER = "11111111-2222-4333-8444-555555555555";
const h = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (name: string) => {
      h.calls.push(name);
      const data = name === "declutter_checkout_free" ? "11111111-2222-4333-8444-555555555555" : [];
      const answer = Promise.resolve({ data, error: null });
      return Object.assign(answer, { abortSignal: () => answer });
    },
  },
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { onboarding_fee_paid: true } }) }));
vi.mock("@/lib/identityCheckSwitch", () => ({ useIdentityCheckOnStore: () => true }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { FreeCheckoutForSeller } from "@/components/declutter/DeclutterFreeClaim";

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.search}</output>;
}

function show(start: string, onDone: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[start]}>
        <FreeCheckoutForSeller sellerId="s1" porchOk={false} ways={["pickup_home"]} onDone={onDone} />
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("FTU-1777: after Confirm the new order opens in Buying instead of sitting under older ones", () => {
  afterEach(() => { cleanup(); h.calls = []; });

  it("FTU-1777: Confirm links the new order (?tab=buying&order=<id>) so its card opens and scrolls into view", async () => {
    const onDone = vi.fn();
    show("/declutter?tab=buying", onDone);
    const confirm = await screen.findByRole("button", { name: /confirm/i });
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(h.calls).toContain("declutter_checkout_free");
    const search = new URLSearchParams(screen.getByTestId("where").textContent ?? "");
    expect(search.get("order")).toBe(ORDER);
    expect(search.get("tab")).toBe("buying");
  });

  it("FTU-1777: from another tab the link moves to Buying and drops a stale paid return", async () => {
    const onDone = vi.fn();
    show("/declutter?tab=selling&paid=1", onDone);
    const confirm = await screen.findByRole("button", { name: /confirm/i });
    await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const search = new URLSearchParams(screen.getByTestId("where").textContent ?? "");
    expect(search.get("tab")).toBe("buying");
    expect(search.get("order")).toBe(ORDER);
    expect(search.get("paid")).toBeNull();
  });
});
