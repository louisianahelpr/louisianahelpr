// FTU-1716: Settings lists the member's saved cards and removes one, without a message to Help.
// @mutate src/components/profile/PaymentMethodsRow.tsx |       {open && <SavedCards />} |       {<SavedCards />}
// @mutate src/lib/savedCards.ts |   return { removed: false, problem: USES.includes(use) ? (use as RemoveCardProblem) : "other" }; |   return { removed: false, problem: "other" };
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));

import { PaymentMethodsRow } from "./PaymentMethodsRow";

const CARD = { id: "pm_1", brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 };
let removeAnswer: { data: unknown; error: unknown };
let listAnswer: { data: unknown; error: unknown };

const show = () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } })}>
      <MemoryRouter><PaymentMethodsRow /></MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "See or remove your cards" }));
};
const removeIt = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Remove Visa ···· 4242" }));
  const dialog = await screen.findByRole("alertdialog").catch(() => screen.getByRole("dialog"));
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove card" }));
};

beforeEach(() => {
  listAnswer = { data: { cards: [CARD] }, error: null };
  removeAnswer = { data: { removed: true }, error: null };
  invoke.mockReset();
  invoke.mockImplementation(async (_n: string, o: { body: { action: string } }) => (o.body.action === "list" ? listAnswer : removeAnswer));
});

describe("Settings > Payment methods", () => {
  it("asks Stripe for nothing until the member opens the list", () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><PaymentMethodsRow /></MemoryRouter></QueryClientProvider>);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("shows the card, asks first, then removes it", async () => {
    show();
    expect(await screen.findByText("Expires 04/30")).toBeTruthy();
    await removeIt();
    await waitFor(() => expect(screen.getByText("No saved cards.")).toBeTruthy());
    expect(invoke).toHaveBeenCalledWith("saved-cards", { body: { action: "remove", payment_method_id: "pm_1" } });
  });

  it("a card holding a job's pay stays and says why", async () => {
    removeAnswer = { data: null, error: { context: new Response(JSON.stringify({ error: "card_in_use", use: "job" }), { status: 409 }) } };
    show();
    await removeIt();
    expect((await screen.findByRole("alert")).textContent).toMatch(/holding the pay for a job you posted/);
    expect(screen.getByText("Visa ···· 4242")).toBeTruthy();
  });

  it("a failed load says so and offers another try, never 'No saved cards'", async () => {
    listAnswer = { data: null, error: new Error("down") };
    show();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
    expect(screen.queryByText("No saved cards.")).toBeNull();
  });
});
