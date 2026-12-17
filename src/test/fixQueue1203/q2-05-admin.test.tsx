/**
 * Fix queue 1203, packet Q2-05: Admin > Shops orders (SHO-298, and SHO-445's card context).
 *
 * shops_admin_refund_preview's behaviour (admin only, the three reasons' refund_cents, order_not_found) and
 * shops_admin_queue's new problem columns (buyer_name, lines, is_digital) run verbatim in
 * src/test/pglite/fixQueueQ205.pglite.mjs (ALL PASS; 20 FAILED with NEW_MIGRATION=skip).
 *
 * @mutate src/components/admin/AdminShopsOrders.tsx |                 <OrderIdTools orderId={r.order_id} onRecord={recordFor} /> |
 * @mutate src/components/admin/AdminShopsRefundTools.tsx |   const [orderId, setOrderId] = useState(initialOrderId); |   const [orderId, setOrderId] = useState("");
 * @mutate src/components/admin/AdminShopsOrders.tsx | data-testid="admin-shops-refund-amount">{refundBackWords(preview.data?.[r.value])}</span> | data-testid="admin-shops-refund-amount"></span>
 * @mutate src/components/admin/adminShopsOrdersWords.ts |   buyer_cancelled: "Buyer cancelled in time", |
 * @mutate src/components/admin/adminShopsOrdersWords.ts |   if (p.fulfillment === "shop_delivers") return "Shop delivered it"; |
 * @mutate src/components/admin/AdminShopsOrders.tsx | · ready ${readyDay(p.ready_date)}`; | · ready ${p.ready_date}`;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { resolve } from "node:path";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
const copy = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke: vi.fn() }, from: vi.fn(), storage: { from: vi.fn() } } }));
vi.mock("@/lib/nativeShare", () => ({ copyToClipboard: copy }));
vi.mock("@/lib/nativeInit", () => ({ isNativePlatform: false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "admin1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/admin/ShopsPaperworkCard", () => ({ default: () => null }));
vi.mock("@/components/admin/settings/ShopItemsReviewCard", () => ({ ShopItemsReviewCard: () => null }));
vi.mock("@/components/ui/BrandConfirmDialog", () => ({
  BrandConfirmDialog: ({ open, title, children }: { open: boolean; title: string; children?: ReactNode }) => (open ? <div role="dialog" aria-label={title}>{children}</div> : null),
}));

import AdminShopsOrders from "@/components/admin/AdminShopsOrders";

const PROBLEM_ID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const REFUND_ORDER = "0a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d";
const QUEUE = {
  problems: [{ order_id: PROBLEM_ID, seller_id: "s1", shop_name: "Bayou Bakes", ready_date: "2026-12-09", total_cents: 2139, card_fee_cents: 92,
    handover_mode: "in_person", problem_at: "2026-12-09T15:00:00Z", problem_note: "Nobody was there", ready_at: null, is_seed: false,
    shop_id: "shop-1", buyer_name: "Tom Hebert", is_digital: false, fulfillment: "shop_delivers",
    lines: [{ title: "Pralines", quantity: 2, kind: "made", at_buyer: false }, { title: "King cake", quantity: 1, kind: "made", at_buyer: false }] }],
  refunds: [{ refund_id: "r1", order_id: REFUND_ORDER, reason: "buyer_cancelled", refund_cents: 2012, status: "held_for_review", attempts: 0,
    last_error: null, created_at: "2026-12-01T15:00:00Z", is_seed: false }],
  payouts: [],
  strikes: [],
};

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}><AdminShopsOrders /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockImplementation(async (name: string) => {
    if (name === "shops_admin_queue") return { data: QUEUE, error: null };
    if (name === "shops_admin_refund_preview") return { data: { problem_shop_fault: 2139, problem_no_fault: 2012, problem_our_mistake: 2139 }, error: null };
    return { data: null, error: null };
  });
});

describe("Q2-05 SHO-298: the Shops queue can be acted on from the screen", () => {
  it("SHO-298: refund rows read in words and every row shows the FULL order id with Copy", async () => {
    renderView();
    const refund = await screen.findByTestId("admin-shops-refund");
    // SHO-447 (Q4-20): the state reads as the next step, with the shop and buyer named first.
    expect(refund.textContent).toMatch(/\$20\.12 · Buyer cancelled in timeHeld: decide it in Payout batches > Held for review\./);
    expect(refund.textContent).not.toMatch(/buyer_cancelled|buyer cancelled ·/);
    const ids = screen.getAllByTestId("admin-shops-order-id").map((n) => n.textContent ?? "");
    expect(ids.some((t) => t.includes(`Order ${REFUND_ORDER}`))).toBe(true);
    expect(ids.some((t) => t.includes(`Order ${PROBLEM_ID}`))).toBe(true);
    expect(ids.length).toBeGreaterThan(1);
    // The id tools sit beside the row's words (the words line itself never shows an id, SHO-464).
    expect(refund.textContent).not.toMatch(new RegExp(REFUND_ORDER));
    fireEvent.click(within(refund.closest("li")!).getByRole("button", { name: "Copy id" }));
    await waitFor(() => expect(copy).toHaveBeenCalledWith(REFUND_ORDER));
    expect(toast.success).toHaveBeenCalledWith("Order id copied.");
  });

  it("SHO-298: 'Record a Stripe refund for this order' fills the hand-refund form's order id", async () => {
    renderView();
    const refund = await screen.findByTestId("admin-shops-refund");
    const form = screen.getByTestId("admin-shops-hand-refund");
    expect((within(form).getByLabelText("Order id") as HTMLInputElement).value).toBe("");
    fireEvent.click(within(refund.closest("li")!).getByRole("button", { name: "Record a Stripe refund for this order" }));
    await waitFor(() => expect((within(screen.getByTestId("admin-shops-hand-refund")).getByLabelText("Order id") as HTMLInputElement).value).toBe(REFUND_ORDER));
    // A problem row does the same for its own order.
    fireEvent.click(within(screen.getByTestId("admin-shops-problem")).getByRole("button", { name: "Record a Stripe refund for this order" }));
    await waitFor(() => expect((within(screen.getByTestId("admin-shops-hand-refund")).getByLabelText("Order id") as HTMLInputElement).value).toBe(PROBLEM_ID));
  });

  it("SHO-298: the Refund dialog shows what each fault choice sends back to the buyer", async () => {
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Refund…" }));
    const dialog = screen.getByRole("dialog", { name: "Refund this order?" });
    await waitFor(() => expect(within(dialog).getAllByTestId("admin-shops-refund-amount").map((n) => n.textContent))
      .toEqual(["Buyer gets $21.39 back.", "Buyer gets $20.12 back.", "Buyer gets $21.39 back."]));
    expect(rpc).toHaveBeenCalledWith("shops_admin_refund_preview", { p_order_id: PROBLEM_ID });
  });

  it("SHO-298: shops_admin_refund_preview is an admin-only read over shop_refund_amounts, granted to no anon", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    const def = blankSqlComments(defs.get("shops_admin_refund_preview")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def).toMatch(/IF v_uid IS NULL OR NOT public\.has_role\(v_uid, 'admin'\) THEN RAISE EXCEPTION 'admin_only'/);
    expect(def).toMatch(/public\.shop_refund_amounts\(p_order_id, r\.reason\)/);
    expect(def).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
  });
});

describe("Q2-05 SHO-445: the problem card has what an admin needs to decide it", () => {
  it("SHO-445: the card names the buyer and the items, says the handover in words, the date as a day, and links the shop", async () => {
    renderView();
    const card = await screen.findByTestId("admin-shops-problem");
    expect(within(card).getByTestId("admin-shops-problem-what").textContent).toBe("Bought by Tom Hebert: 2 × Pralines, King cake");
    expect(card.textContent).toMatch(/Bayou Bakes · \$21\.39 · ready Wed, Dec 9/);
    expect(card.textContent).not.toMatch(/2026-12-09/);
    expect(card.textContent).toMatch(/Shop delivered it; never marked ready\./);
    expect(card.textContent).not.toMatch(/In person;/);
    expect(within(card).getByRole("link", { name: "View shop" }).getAttribute("href")).toBe("/shops/shop-1");
  });

  it("SHO-445: shops_admin_queue's problems return the buyer's name, the lines and is_digital, still admin only", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    expect(defs.get("shops_admin_queue")?.file).toMatch(/_shops_admin_queue_test_subjects\.sql$/);  // restated by Q4-20 (SHO-447/453/372), then Q1-25 (SHO-255), then SHO-461
    const def = blankSqlComments(defs.get("shops_admin_queue")?.stmt ?? "").replace(/\s+/g, " ");
    expect(def).toMatch(/IF v_uid IS NULL OR NOT public\.has_role\(v_uid, 'admin'\) THEN RAISE EXCEPTION 'admin_only'/);
    expect(def).toContain("(SELECT pr.full_name FROM public.profiles pr WHERE pr.user_id = o.buyer_id) AS buyer_name");
    expect(def).toContain("o.is_digital");
    expect(def).toMatch(/FROM public\.shop_order_lines l WHERE l\.order_id = o\.id\), '\[\]'::jsonb\) AS lines/);
  });
});
