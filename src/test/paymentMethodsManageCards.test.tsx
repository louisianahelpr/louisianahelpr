/**
 * JOB-108: Settings > Payment methods shows the saved cards and lets the member pick or remove one.
 *
 * @mutate src/components/profile/PaymentMethods.tsx |     if (c.is_default && (cards?.length ?? 0) > 1) toast.error(t("acct.cards.why.default")); |     if (false) toast.error("");
 * @mutate src/components/profile/PaymentMethods.tsx |     toast.error(reason ? t(reason as MsgKey) : why); |     toast.error(why);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invoke = vi.hoisted(() => vi.fn());
// toast.success renders nothing in the app (src/lib/toastPolicy.ts), so the confirmations must be the bare toast().
const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast }));

import { PaymentMethodsRow } from "@/components/profile/PaymentMethods";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const card = (id: string, last4: string, is_default = false) =>
  ({ id, brand: "visa", last4, exp_month: 4, exp_year: 2030, is_default, in_use: false });
const bodies = () => invoke.mock.calls.map((c) => c[1].body);

function mount() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/profile?tab=settings&cards=1"]}><PaymentMethodsRow /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const row = async (id: string) => waitFor(() => {
  const el = document.querySelector(`[data-wallet-card="${id}"]`);
  if (!el) throw new Error(`no ${id}`);
  return within(el as HTMLElement);
});

beforeEach(() => {
  invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
    ({ data: body.action === "list" ? { cards: [card("pm_a", "1111", true), card("pm_b", "2222")] } : { ok: true }, error: null }));
});
afterEach(() => { cleanup(); __resetLangForTests(); vi.clearAllMocks(); });

describe("JOB-108: the member manages their own cards", () => {
  it("lists each card and picks another for automatic payments", async () => {
    mount();
    expect((await row("pm_a")).getByText("Visa ending in 1111")).toBeTruthy();
    expect((await row("pm_a")).getByText("Used for automatic payments")).toBeTruthy();
    fireEvent.click((await row("pm_b")).getByRole("button", { name: "Use Visa ending in 2222 for automatic payments" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Visa ending in 2222 is now used for automatic payments."));
    expect(bodies()).toContainEqual({ action: "default", payment_method: "pm_b" });
  });

  it("asks first, then removes", async () => {
    mount();
    fireEvent.click((await row("pm_b")).getByRole("button", { name: "Remove Visa ending in 2222" }));
    await screen.findByText("Remove this card?");
    expect(bodies().some((b) => b.action === "remove")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(bodies()).toContainEqual({ action: "remove", payment_method: "pm_b" }));
  });

  it("the automatic card can't go while there is another: it says which to pick first", async () => {
    mount();
    fireEvent.click((await row("pm_a")).getByRole("button", { name: "Remove Visa ending in 1111" }));
    expect(toast.error).toHaveBeenCalledWith(enAccount["acct.cards.why.default"]);
    expect(screen.queryByText("Remove this card?")).toBeNull();
  });

  it("a refusal from the server reads in Spanish for a Spanish reader", async () => {
    setLang("es");
    await ensureLangLoaded();
    const error = Object.assign(new Error("Edge Function returned a non-2xx status code"), {
      context: new Response(JSON.stringify({ error: enAccount["acct.cards.why.job"] }), { status: 409 }),
    });
    invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
      body.action === "list" ? { data: { cards: [card("pm_a", "1111", true), card("pm_b", "2222")] }, error: null } : { data: null, error });
    mount();
    fireEvent.click((await row("pm_b")).getAllByRole("button")[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(esAccount["acct.cards.why.job"]));
  });
});
