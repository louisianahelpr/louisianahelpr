/**
 * V-322: Settings > Payment methods shows the member's saved cards and removes one.
 *
 * @mutate src/components/profile/PaymentMethodsRow.tsx | {open && <SavedCardsList />} | {<SavedCardsList />}
 * @mutate src/components/profile/PaymentMethodsRow.tsx |   card_in_use: "acct.savedCardsInUse", |
 * @mutate src/components/profile/PaymentMethodsRow.tsx | onClick={() => setAsking(c)} | onClick={() => void remove(c)}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ invoke: vi.fn(), ok: vi.fn(), err: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: h.invoke } } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: { success: h.ok, error: h.err } }));

import { PaymentMethodsRow } from "@/components/profile/PaymentMethodsRow";

const CARD = { id: "pm_1", brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 };
const show = () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><PaymentMethodsRow /></MemoryRouter>
    </QueryClientProvider>,
  );
};
const openList = () => fireEvent.click(screen.getByRole("button", { name: "See or remove saved cards" }));

describe("Settings > Payment methods (V-322)", () => {
  beforeEach(() => { h.invoke.mockReset(); h.ok.mockReset(); h.err.mockReset(); });

  it("asks for the cards only when the member opens the list", async () => {
    h.invoke.mockResolvedValue({ data: { cards: [CARD] }, error: null });
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(h.invoke).not.toHaveBeenCalled();
    openList();
    expect(await screen.findByText("Visa ending in 4242")).toBeInTheDocument();
    expect(screen.getByText("Expires 04/30")).toBeInTheDocument();
  });

  it("removes only after the member confirms", async () => {
    h.invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      ({ data: body.action === "remove" ? { removed: true } : { cards: [CARD] }, error: null }));
    show(); openList();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Visa ending in 4242" }));
    const removes = () => h.invoke.mock.calls.filter((c) => c[1].body.action === "remove");
    expect(removes()).toHaveLength(0);
    fireEvent.click(await screen.findByRole("button", { name: "Remove card" }));
    await waitFor(() => expect(h.ok).toHaveBeenCalledWith("Card removed"));
    expect(removes()[0][1].body).toEqual({ action: "remove", card_id: "pm_1" });
  });

  it("says why a card that is still paying for something stays", async () => {
    h.invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      body.action === "remove"
        ? { data: null, error: { context: new Response(JSON.stringify({ error: "card_in_use" }), { status: 409 }) } }
        : { data: { cards: [CARD] }, error: null });
    show(); openList();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Visa ending in 4242" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove card" }));
    await waitFor(() => expect(h.err).toHaveBeenCalledWith(expect.stringMatching(/isn't finished yet/)));
  });

  it("a failed load offers a retry and is never shown as 'no cards'", async () => {
    h.invoke.mockResolvedValue({ data: null, error: { context: new Response("x", { status: 500 }) } });
    show(); openList();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("No saved cards.")).toBeNull();
  });

  it("an empty wallet says so", async () => {
    h.invoke.mockResolvedValue({ data: { cards: [] }, error: null });
    show(); openList();
    expect(await screen.findByText("No saved cards.")).toBeInTheDocument();
  });
});
