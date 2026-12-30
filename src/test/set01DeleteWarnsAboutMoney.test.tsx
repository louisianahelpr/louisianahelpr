/**
 * SET-01 (settings audit 12-27): the delete dialog said "Nothing is open, so you can delete now" to someone holding
 * $1,656.08 of gift cards. Red before (origin/main 06372e872f): no amount, no box, Continue open at once.
 *
 * Owner 2026-12-30 (question 1): gift card money goes back to whoever bought the card, so the screen says that and asks
 * for no agreement. The box and the amount to agree to are the referral bonus's, which really is lost.
 *
 * @mutate src/lib/deleteHoldings.ts | => h.referralCents; | => h.giftCents + h.referralCents;
 * @mutate src/components/profile/DeleteAccountDialog.tsx |         {gifts && <DeleteGiftMoneyNote holdings={gifts} onLeave={() => handleOpenChange(false)} />}\n |
 * @mutate src/components/profile/DeleteAccountDialog.tsx | primaryDisabled={money !== null && !lossAccepted} | primaryDisabled={false}
 * @mutate src/hooks/useDeleteAccount.ts | const found = body?.code === "money_lost" ? readHoldings(body) : null; | const found = null;
 * @mutate src/hooks/useDeleteAccount.ts | ...(lossAccepted && holdings ? { accepted_loss_cents: moneyLostCents(holdings) } : {}), | ...{},
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

const { useDeleteAccount } = await import("@/hooks/useDeleteAccount");
const { DeleteAccountDialog } = await import("@/components/profile/DeleteAccountDialog");

let flow: ReturnType<typeof useDeleteAccount>;
function Harness() {
  flow = useDeleteAccount();
  return <DeleteAccountDialog {...flow.dialogProps} />;
}
const open = async (answer: unknown) => {
  invoke.mockResolvedValueOnce(answer);
  render(
    <MemoryRouter initialEntries={["/profile?tab=settings"]}>
      <QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>
    </MemoryRouter>,
  );
  act(() => flow.requestDelete());
  await waitFor(() => expect(invoke).toHaveBeenCalled());
};
const holdings = (over: Record<string, number> = {}) => ({ gift_cents: 0, referral_cents: 0, open_posts: 0, live_listings: 0, boosts: 0, ...over });
const refusal = (over: Record<string, number>) => ({
  data: null,
  error: Object.assign(new Error("non-2xx"), { context: new Response(JSON.stringify({ error: "x", code: "money_lost", holdings: holdings(over) }), { status: 409 }) }),
});

beforeEach(() => invoke.mockReset());

describe("SET-01: the delete screen says the exact money first", () => {
  it("gift card money: the exact amount goes back to its buyer, with a way to use it first and nothing to agree to", async () => {
    await open({ data: { ok: true, holdings: holdings({ gift_cents: 165608 }) }, error: null });
    await screen.findByText("You have $1,656.08 in gift cards you haven't used.");
    screen.getByText("When you delete your account, that money goes back to whoever bought them. You can use it first, then delete.");
    expect(screen.queryByText(/You'd lose/)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText("Nothing is open, so you can delete now.")).toBeNull();
    expect(screen.getByRole("link", { name: "Use my gift cards" }).getAttribute("href")).toBe("/profile?tab=gift_card&show=received");
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a referral bonus is lost: the amount and a way to cash it out, and Continue closed until the box is ticked", async () => {
    await open({ data: { ok: true, holdings: holdings({ gift_cents: 4000, referral_cents: 500 }) }, error: null });
    await screen.findByText("You'd lose $5");
    screen.getByText("You have $40 in gift cards you haven't used.");
    expect(screen.getByRole("link", { name: "Open my referral bonus" }).getAttribute("href")).toBe("/profile?tab=referral");
    const go = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Delete anyway. I understand I lose $5." }));
    expect(go.disabled).toBe(false);
    invoke.mockResolvedValueOnce({ data: { success: true }, error: null });
    act(() => { flow.dialogProps.setDeleteConfirmText("DELETE"); });
    act(() => { flow.dialogProps.onDelete(async () => true); });
    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith("delete-own-account", { body: { confirmation: "DELETE MY ACCOUNT", accepted_loss_cents: 500 } }));
  });

  it("says which posts and listings come down, with no money question", async () => {
    await open({ data: { ok: true, holdings: holdings({ open_posts: 1, live_listings: 3, boosts: 1 }) }, error: null });
    await screen.findByText("Your open job post comes down.");
    screen.getByText("Your 3 Declutter listings come down.");
    screen.getByText("Any boost time left ends too, and it isn't refunded.");
    screen.getByText("No job, sale or payment is in progress, so you can delete now.");
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("a bonus that arrived after the check brings the person back to step 1 with the new amount, unticked", async () => {
    await open({ data: { ok: true, holdings: holdings() }, error: null });
    await screen.findByText("Nothing is open, so you can delete now.");
    act(() => { flow.dialogProps.setDeleteStep(2); flow.dialogProps.setDeleteConfirmText("DELETE"); });
    invoke.mockResolvedValueOnce(refusal({ referral_cents: 2500 }));
    act(() => { flow.dialogProps.onDelete(async () => true); });
    await screen.findByText("You'd lose $25");
    expect(flow.dialogProps.deletingAccount).toBe(false);
    expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("everyone reads where gift card money goes, in both languages", () => {
    const k = "deleteAccount.erasedGiftCards" as const;
    expect(enScreens[k]).toBe("Your gift cards. Money left on them goes back to whoever bought them");
    expect((es as Record<string, string>)[k]).toBe("Sus tarjetas de regalo. El dinero que les quede vuelve a quien las compró");
    expect((es as Record<string, string>)["deleteAccount.giftGoesBack"]).toMatch(/vuelve a quien las compró/);
  });
});
