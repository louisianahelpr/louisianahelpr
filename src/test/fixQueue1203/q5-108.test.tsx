/**
 * Fix queue 1203 Q5-108: Admin > Shops orders (AdminShopsOrders), Shops deep audit 12-03 area 14.
 *
 *   SHO-462  queue RPC not deployed (PGRST202): only the notice and the Paperwork card, never the all-clear lines.
 *   SHO-463  the hold dialog says it holds every payout to the member; Release asks first and says "Hold released."
 *   SHO-465  the year's Louisiana sales line always shows, below the warning level too.
 *   SHO-468  each decision has its own button, restates the order and says what happened (a refund names the amount).
 *   SHO-471  "Shop removed" is not offered on one order, and "Nobody's fault" says who keeps what.
 *   SHO-464  strikes name the shop or member (never an 8-character id), reasons and statuses read as words, "(n tries)"
 *            only after a try, and a payout waiting on Stripe setup says why (shops_admin_queue, 20261205191413).
 *
 * @mutate src/components/admin/AdminShopsOrders.tsx | <span>{strikeWho(s)} · | <span>{s.user_id.slice(0, 8)} ·
 * @mutate src/components/admin/AdminShopsOrders.tsx | Held for review: {reviewWhy(p.review_reason)}. | Held for review: {p.review_reason}.
 * @mutate src/components/admin/AdminShopsOrders.tsx | {tries(p.attempts)}{payoutWait(p.wait_category, p.waiting_since)}{p.on_hold | {tries(p.attempts)}{p.on_hold
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const rpc = vi.hoisted(() => vi.fn());
const invoke = vi.hoisted(() => vi.fn(async () => ({ data: { refunded: true }, error: null })));
const from = vi.hoisted(() => vi.fn(() => ({ select: async () => ({ data: [], error: null }) })));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke }, from, storage: { from: vi.fn() } } }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "admin1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/components/admin/ShopsPaperworkCard", () => ({ default: () => <div data-testid="paperwork-card" /> }));
vi.mock("@/components/admin/settings/ShopItemsReviewCard", () => ({ ShopItemsReviewCard: () => null }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, description, primaryLabel, primaryDisabled, onPrimary, children }: {
    open: boolean; title: string; description: ReactNode; primaryLabel: string; primaryDisabled?: boolean;
    onPrimary: (e: { preventDefault: () => void }) => void; children?: ReactNode;
  }) => (open ? (
    <div role="dialog" aria-label={title}>
      <div data-testid="dialog-description">{description}</div>
      {children}
      <button type="button" disabled={primaryDisabled} onClick={() => onPrimary({ preventDefault: () => undefined })}>{`confirm ${primaryLabel}`}</button>
    </div>
  ) : null),
}));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";

const QUEUE = {
  problems: [{ order_id: "o1", seller_id: "s1", shop_name: "Bayou Bakes", ready_date: "2026-12-05", total_cents: 2370, card_fee_cents: 99,
    handover_mode: "in_person", problem_at: "2026-12-05T15:00:00Z", problem_note: "Nobody was there", ready_at: null, is_seed: false }],
  refunds: [{ refund_id: "r1", order_id: "o9", reason: "problem_no_fault", refund_cents: 2370, status: "pending", attempts: 0,
    last_error: null, created_at: "2026-12-01T15:00:00Z", is_seed: false }],
  payouts: [{ payout_id: "p2", order_id: "o3", seller_id: "s3", shop_name: "Held Shop", amount_cents: 1500, status: "failed", attempts: 4,
    last_error: null, on_hold: true, hold_reason: "Fraud check", is_seed: false },
  { payout_id: "p1", order_id: "o2", seller_id: "s2", shop_name: "Teche Crafts", amount_cents: 2000, status: "pending", attempts: 0,
    last_error: null, on_hold: false, hold_reason: null, is_seed: false }],
  strikes: [],
  facilitator: { year: 2026, ytd_cents: 8_150_000, warn_cents: 8_000_000, duty_cents: 10_000_000 },
};

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><AdminShopsOrders /></QueryClientProvider></MemoryRouter>);
}
const rpcCall = (name: string) => rpc.mock.calls.find((c) => c[0] === name);
let queue: unknown = QUEUE;

beforeEach(() => {
  vi.clearAllMocks();
  queue = QUEUE;
  rpc.mockImplementation(async (name: string, args?: { p_helper_id?: string }) => {
    if (name === "shops_admin_queue") return { data: queue, error: null };
    if (name === "admin_set_payout_hold") return { data: { helper_id: args?.p_helper_id }, error: null };
    if (name === "admin_release_payout_hold") return { data: null, error: null };
    return { data: { result: "ok" }, error: null };
  });
});

describe("fix queue Q5-108: Admin > Shops orders", () => {
  it("SHO-462 queue not deployed (PGRST202): the notice and the Paperwork card only, no empty-queue lines", async () => {
    rpc.mockImplementation(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.shops_admin_queue" } }));
    renderView();
    expect(await screen.findByTestId("admin-shops-not-deployed")).toBeTruthy();
    expect(screen.getByTestId("paperwork-card")).toBeTruthy();
    for (const allClear of ["No open problems.", "Every refund went through.", "Nothing needs you.", "No active strikes."]) {
      expect(screen.queryByText(allClear), allClear).toBeNull();
    }
  });

  it("SHO-463 the hold dialog says every payout to the member stops; Release asks first, then says Hold released.", async () => {
    renderView();
    fireEvent.click((await screen.findAllByRole("button", { name: "Hold payouts" }))[0]);
    const hold = screen.getByRole("dialog", { name: "Hold all payouts to this shop's owner?" });
    expect(within(hold).getByTestId("dialog-description").textContent).toMatch(/every payout to this member \(Shops, Declutter and Helpr jobs\)/);
    fireEvent.click(screen.getByRole("button", { name: "Release hold" }));
    expect(rpcCall("admin_release_payout_hold")).toBeUndefined();
    const confirm = screen.getByRole("dialog", { name: "Release the hold?" });
    fireEvent.click(within(confirm).getByRole("button", { name: "confirm Release the hold" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Hold released."));
    expect(rpcCall("admin_release_payout_hold")![1]).toEqual({ p_helper_id: "s3" });
  });

  it("SHO-465 the year's Louisiana sales line shows at the warning level and below it", async () => {
    const { unmount } = renderView();
    const line = await screen.findByTestId("admin-shops-facilitator");
    expect(line.textContent).toBe("Louisiana sales through Shops + Declutter this year: $81,500 of the $100,000 registration line (warning at $80,000).");
    unmount();
    queue = { ...QUEUE, facilitator: { ...QUEUE.facilitator, ytd_cents: 120_000 } };
    renderView();
    const low = await screen.findByTestId("admin-shops-facilitator");
    expect(low.textContent).toBe("Louisiana sales through Shops + Declutter this year: $1,200 of the $100,000 registration line (warning at $80,000).");
  });

  it("SHO-468 the refund toast names the amount the buyer got back", async () => {
    invoke.mockResolvedValueOnce({ data: { refunded: true, refund_cents: 2271 }, error: null } as never);
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Refund…" }));
    const dialog = screen.getByRole("dialog", { name: "Refund this order?" });
    fireEvent.click(within(dialog).getByLabelText(/Nobody's fault/));
    fireEvent.change(within(dialog).getByLabelText("Note (required)"), { target: { value: "Shop never showed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Refund the buyer" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Refunded $22.71 to the buyer. Both sides were told."));
  });

  it("SHO-468 each decision names its action, restates the order and says what happened", async () => {
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Pay the shop" }));
    const dialog = screen.getByRole("dialog", { name: "Pay the shop?" });
    expect(within(dialog).getByTestId("admin-shops-action-about").textContent).toBe("Bayou Bakes · $23.70 · ready Sat, Dec 5");
    expect(within(dialog).queryByRole("button", { name: "confirm Confirm" })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Note (required)"), { target: { value: "Photo shows pickup" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "confirm Pay the shop" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Paid. The shop and the buyer were told."));
    expect(toast.success).not.toHaveBeenCalledWith("Done.");
  });

  it("SHO-471 the refund dialog has no per-order Shop removed, and Nobody's fault says who keeps what", async () => {
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Refund…" }));
    const dialog = screen.getByRole("dialog", { name: "Refund this order?" });
    expect(within(dialog).queryByLabelText(/Shop removed/)).toBeNull();
    expect(within(dialog).getByLabelText(/Nobody's fault/).closest("label")!.textContent)
      .toBe("Nobody's fault. The buyer gets the price and its tax back. The card-processing cost isn't refunded. No strike.");
  });

  it("SHO-464 strike, refund and payout rows read as words, with names and the payout wait reason", async () => {
    queue = {
      ...QUEUE,
      payouts: [...QUEUE.payouts, { payout_id: "p3", order_id: "o4", seller_id: "s4", shop_name: "Cajun Sweets", amount_cents: 1200,
        status: "failed", attempts: 3, last_error: null, on_hold: false, hold_reason: null, is_seed: false,
        wait_category: "setup_unfinished", waiting_since: "2026-12-01T15:00:00Z" },
      { payout_id: "p5", order_id: "o5", seller_id: null, shop_name: "Review Shop", amount_cents: 900, status: "held_for_review", attempts: 0,
        last_error: null, review_reason: "refunded_by_hand: re_abc", on_hold: false, hold_reason: null, is_seed: false },
      { payout_id: "p6", order_id: "o6", seller_id: null, shop_name: "Odd Shop", amount_cents: 700, status: "held_for_review", attempts: 0,
        last_error: null, review_reason: "Checked by hand", on_hold: false, hold_reason: null, is_seed: false }],
      refunds: [{ ...QUEUE.refunds[0], order_id: "7e6d5c4b-0000-4000-8000-000000000003" }],
      strikes: [
        { strike_id: "k1", user_id: "3f2a9c1b-0000-4000-8000-000000000001", offender_side: "shop", reason: "problem_shop_fault",
          order_id: "o1", given_at: "2026-12-03T15:00:00Z", expires_at: "2027-12-03T15:00:00Z", active_count: 1, is_seed: false,
          member_name: "Ruth Broussard", shop_name: "Cajun Sweets" },
        { strike_id: "k2", user_id: "9a8b7c6d-0000-4000-8000-000000000002", offender_side: "buyer", reason: "buyer_no_show",
          order_id: "o1", given_at: "2026-12-03T15:00:00Z", expires_at: "2027-12-03T15:00:00Z", active_count: 2, is_seed: false,
          member_name: null, shop_name: null },
      ],
    };
    renderView();
    const strikes = await screen.findAllByTestId("admin-shops-strike");
    expect(strikes[0].textContent).toContain("Cajun Sweets (shop) · Refunded as the shop's fault · 1 of 3 · ends Dec 3, 2027");
    expect(strikes[1].textContent).toContain("A member with no name (buyer) · Didn't pick up · 2 of 3");
    for (const s of strikes) expect(s.textContent).not.toMatch(/3f2a9c1b|9a8b7c6d|_/);
    const refund = screen.getByTestId("admin-shops-refund");
    // SHO-447 (Q4-20): the state reads as what Stripe is doing and the next try.
    expect(refund.textContent).toContain("$23.70 · Nobody's fault");
    expect(refund.textContent).toContain("Stripe hasn't confirmed it; not tried yet.");
    expect(refund.textContent).not.toMatch(/problem_no_fault|tries|order|7e6d5c4b/);
    // A held payout's reason key reads as words; a reason with no known key shows as written.
    expect(screen.getByText(/Held for review: Refunded by hand in Stripe \(re_abc\)\./)).toBeTruthy();
    expect(screen.queryByText(/refunded_by_hand/)).toBeNull();
    expect(screen.getByText(/Held for review: Checked by hand\./)).toBeTruthy();
    const waiting = screen.getAllByTestId("admin-shops-payout").find((li) => li.textContent?.includes("Cajun Sweets"))!;
    expect(waiting.textContent).toContain("Cajun Sweets · $12.00 · Failed, trying again (3 tries) · Waiting: payout setup not finished (since Dec 1)");
    expect(screen.getByTestId("admin-shops-payout-on-way").textContent).toBe("Teche Crafts · $20.00Hold payouts");
  });
});
