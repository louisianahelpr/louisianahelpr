/**
 * FTUD-364 (Declutter first-time-user audit 2026-12-11): the buyer's What next sheet says this purchase counts toward
 * the $5 referral bonus, only for a buyer who joined with a friend's code and has not had their $5 yet, and never on
 * a free order (free items don't count). Red before (origin/train/ftux-1203 32b6d52073): the line never showed.
 *
 * @mutate src/components/declutter/BoughtWhatNext.tsx |       {total && referral.data === true ? ( |       {false ? (
 * @mutate src/lib/declutter/referralBonusPending.ts |   return (referred.data?.length ?? 0) > 0 && (paid.data?.length ?? 0) === 0; |   return (referred.data?.length ?? 0) > 0;
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CartLine } from "@/lib/declutter/api";

vi.mock("@/lib/declutter/funnel", () => ({ trackFunnel: () => {} }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
let cart: Partial<CartLine>[] = [];
vi.mock("@/lib/declutter/api", () => ({ fetchMyCart: async () => cart }));
vi.mock("@/lib/declutter/handover", () => ({ fetchMyBookings: async () => [] }));
vi.mock("@/lib/declutter/sellerDelivery", () => ({ fetchSellerDeliveryBooking: async () => null }));
let paid: Record<string, number> = {};
vi.mock("@/lib/declutter/paidCents", () => ({
  fetchMyPaidCents: async (ids: string[]) => new Map(ids.filter((id) => id in paid).map((id) => [id, paid[id]])),
}));

// The two own-row reads (referrals as referred_id, referral_credits 'first_job_bonus'), answered per test.
let referredRows: unknown[] = [];
let bonusRows: unknown[] = [];
const reads: string[] = [];
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string) => {
    const filters: string[] = [];
    const q = {
      select: () => q,
      eq: (col: string, val: string) => { filters.push(`${col}=${val}`); return q; },
      limit: async () => {
        reads.push(`${table}?${filters.join("&")}`);
        return { data: table === "referrals" ? referredRows : bonusRows, error: null };
      },
    };
    return q;
  };
  return { supabase: { from: (t: string) => chain(t), auth: { getSession: async () => ({ data: { session: { user: { id: "buyer-1" } } } }) } } };
});

import { BoughtWhatNext } from "@/components/declutter/BoughtWhatNext";
import { fetchReferralBonusPending } from "@/lib/declutter/referralBonusPending";

const line = (o: Partial<CartLine>): Partial<CartLine> => ({ my_side: "buyer", status: "paid", order_status: "paid", order_id: "o1", item_title: "Box fan", total_cents: 2527, handover: "porch", ...o });
function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/declutter?paid=1&tab=buying"]}><BoughtWhatNext /></MemoryRouter></QueryClientProvider>);
}
const LINE = "This purchase counts toward your $5 referral bonus once it's picked up or delivered.";

beforeEach(() => { referredRows = []; bonusRows = []; reads.length = 0; cart = [line({})]; paid = { o1: 2527 }; });

describe("FTUD-364: the referral line on the buyer's What next", () => {
  it("a buyer who joined with a code and has no bonus yet reads the line", async () => {
    referredRows = [{ id: "r1" }];
    show();
    expect(await screen.findByText(LINE)).toBeTruthy();
    expect(reads).toEqual(expect.arrayContaining(["referrals?referred_id=buyer-1", "referral_credits?user_id=buyer-1&reason=first_job_bonus"]));
  });

  it("no line without a code, once the bonus is paid, or on a free order", async () => {
    show();
    await screen.findByTestId("what-next-sheet");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(LINE)).toBeNull();

    referredRows = [{ id: "r1" }];
    bonusRows = [{ id: "c1" }];
    expect(await fetchReferralBonusPending()).toBe(false);

    bonusRows = [];
    paid = {}; // a $0 order: no charge, "Your order is in Buying."
    cart = [line({ total_cents: 0 })];
    const { unmount } = show();
    await screen.findByText("Your order is in Buying.");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(LINE)).toBeNull();
    unmount();
  });

  it("the line is in Spanish too", async () => {
    const { esDeclPanels } = await import("@/lib/i18n/esDeclPanels");
    expect((esDeclPanels as Record<string, string>)["dbuy.wn.referral"]).toBe("Esta compra cuenta para su bono de referido de $5 cuando se recoja o se entregue.");
  });
});
