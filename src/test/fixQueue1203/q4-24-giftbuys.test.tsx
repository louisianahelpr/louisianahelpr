/**
 * Fix queue 1203, packet Q4-24 (You, profiles, settings: Receipts), gift cards bought. The packet's other findings are
 * in q4-24.test.tsx (its mocks stub Supabase out entirely; these renders need a Supabase double).
 *
 * FTU-0676 (+ its repeat FTU-1354): a gift card the member bought charged their card, but Receipts and Spent read
 * gift_cards only as the recipient, so a buyer whose only purchase was a gift card read "No receipts yet" and
 * "$0.00" spent. Both now read the sender's own list (get_my_sent_gift_cards) and show each paid purchase at its card
 * charge (face value plus the handling fee, no fee line).
 *
 * @mutate src/pages/profile/Receipts.tsx |   receipts.push(...giftPurchaseReceipts(giftPurchases(sentGifts.data ?? []))); |
 * @mutate src/lib/giftPurchases.ts | .filter((r) => !!r.stripe_session_id && PURCHASE_STATUSES.includes(r.payment_status ?? "")) | .filter(() => true)
 * @mutate src/lib/giftPurchases.ts |         chargedCents: faceCents + giftCardHandlingFeeCents(faceCents), |         chargedCents: faceCents,
 * @mutate src/components/profile/earningsTab/SpentSection.tsx |  + gifts.reduce((s, g) => s + g.chargedCents, 0)) / 100; | ) / 100;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "user-1" }, profile: null, loading: false }),
}));

vi.mock("@/components/AnimatedCounter", () => ({
  AnimatedCounter: ({ value, prefix = "" }: { value: number; prefix?: string }) => <span data-testid="spent-total">{`${prefix}${value.toFixed(2)}`}</span>,
}));

let sent: unknown[] = [];
function builder() {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gt", "gte", "in", "not", "neq", "order", "limit", "is"]) b[op] = () => b;
  b.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => builder(),
    rpc: (fn: string) => Promise.resolve({ data: fn === "get_my_sent_gift_cards" ? sent : [], error: null }),
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
  },
}));

import Receipts from "@/pages/profile/Receipts";
import { SpentSection } from "@/components/profile/earningsTab/SpentSection";
import { giftPurchases } from "@/lib/giftPurchases";
import { giftCardHandlingFeeCents } from "@/lib/posterFees";
import { enMoneyPages } from "@/lib/i18n/enMoneyPages";
import { esMoneyPages } from "@/lib/i18n/esMoneyPages";

const gift = (over: Record<string, unknown> = {}) => ({
  id: "g1", donor_id: "user-1", recipient_id: null, recipient_email: null, recipient_label: "Jane D.", amount: 25,
  status: "sent", payment_status: "paid", created_at: "2026-12-01T15:00:00Z", stripe_session_id: "cs_live_1", ...over,
});

function renderUi(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/profile?tab=receipts"]}>{ui}</MemoryRouter></QueryClientProvider>);
}
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

beforeEach(() => { sent = []; });

describe("Q4-24", () => {
  it("FTU-0676 FTU-1354: a bought gift card is a purchase at its card charge; unpaid, split and restored rows are not", () => {
    // $25 face: the handling fee is the card cost capped at $1, so the card was charged $26.00.
    expect(giftCardHandlingFeeCents(2500)).toBe(100);
    const rows = giftPurchases([
      gift(),
      gift({ id: "g2", payment_status: "abandoned", stripe_session_id: "cs_live_2" }),
      gift({ id: "g3", payment_status: "pending", stripe_session_id: "cs_live_3" }),
      gift({ id: "g4", stripe_session_id: null, amount: 10 }), // a split leftover or a restored card: no checkout of its own
      gift({ id: "g5", payment_status: "refunded", stripe_session_id: "cs_live_5", amount: 10, recipient_label: null, recipient_email: "sam@example.com" }),
    ]);
    expect(rows.map((r) => [r.id, r.title, r.chargedCents, r.refunded])).toEqual([
      ["g1", "$25.00 gift card for Jane D.", 2600, false],
      ["g5", "$10.00 gift card for sam@example.com", 1000 + giftCardHandlingFeeCents(1000), true],
    ]);
  });

  it("FTU-0676 FTU-1354: Receipts lists the gift card with Total paid and no fee line", async () => {
    sent = [gift()];
    renderUi(<Receipts />);
    const title = await screen.findByText("$25.00 gift card for Jane D.");
    expect(text()).not.toContain("No receipts yet");
    expect(document.querySelector('[data-receipt-kind="gift"]')?.textContent).toBe("Gift card");
    fireEvent.click(title.closest("[data-receipt-toggle]") as HTMLElement);
    const detail = document.querySelector("[data-receipt-detail]") as HTMLElement;
    expect(detail.querySelector("[data-receipt-total-paid]")?.textContent).toContain("$26.00");
    expect(detail.textContent).not.toMatch(/fee/i);
    expect(screen.getByRole("link", { name: "See your gift cards" }).getAttribute("href")).toBe("/profile?tab=gift_card");
  });

  it("FTU-0676 FTU-1354: Spent counts the gift card in the total and lists it under Gift cards you bought", async () => {
    sent = [gift(), gift({ id: "g9", payment_status: "refunded", stripe_session_id: "cs_live_9" })];
    renderUi(<SpentSection />);
    await screen.findByText("Gift cards you bought");
    expect(document.querySelectorAll("[data-spent-gift]").length).toBe(1);
    await waitFor(() => expect(text()).toContain("1 gift card"));
    await waitFor(() => expect(screen.getByTestId("spent-total").textContent).toBe("$26.00"));
  });

  it("FTU-0676: the empty receipts line names gift cards, in English and Spanish", () => {
    expect(enMoneyPages["mny.rc.emptyBody"]).toContain("gift card");
    expect(enMoneyPages["mny.rc.empty"]).toBe("Nothing paid by card yet. Jobs, Declutter buys and gift cards you pay for show here.");
    expect((esMoneyPages as Record<string, string>)["mny.rc.emptyBody"]).toContain("tarjeta de regalo");
    for (const k of ["mny.gift.title", "mny.rc.kindGift", "mny.rc.seeGiftCards", "mny.s.giftsBought", "mny.s.giftsOne", "mny.s.giftsN"]) {
      expect((esMoneyPages as Record<string, string>)[k], k).toBeTruthy();
    }
  });
});
