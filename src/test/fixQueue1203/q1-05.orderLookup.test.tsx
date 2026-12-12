/**
 * Fix queue 1203, packet Q1-05, DEC-570: no admin screen could look up a Declutter order, so "where's my refund?" or
 * "where's my payout?" had no answer, the Problems card's "Order 3f2a9c1d" led nowhere, and the shipping-claim forms
 * asked for a full order id that no screen showed. Admin > Declutter now has "Find an order" (DeclutterOrderLookupCard,
 * declutter_admin_orders): search by name, email, item or the start of the id; each order says what was paid,
 * refunded and paid out, any problem, links both people and copies the full id. The Problems card's order opens it.
 * The SQL runs verbatim in src/test/pglite/declutterAdminOrderLookup.pglite.mjs: 17 PASS on the new migration
 * (applied 3x), 14 FAIL with NEW_MIGRATION=skip.
 *
 * Red before (origin/train/ftux-1203 d5595ed6d5): the card, its lib and the function did not exist (this file failed
 * to import), and the Problems card's order was plain text.
 *
 * @mutate src/components/admin/AdminDeclutter.tsx |       <DeclutterOrderLookupCard includeTest={showTest} /> |       {null}
 * @mutate src/components/admin/settings/DeclutterOrderLookupCard.tsx |   const [query, setQuery] = useState(() => linkedFind().trim()); |   const [query, setQuery] = useState("");
 * @mutate src/components/admin/settings/DeclutterOrderLookupCard.tsx |     if (await copyToClipboard(o.order_id)) toast("Order id copied."); |     if (await copyToClipboard(o.order_id.slice(0, 8))) toast("Order id copied.");
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | <OrderFindLink orderId={row.order_id} /> | Order {row.order_id.slice(0, 8)}
 * FTUD-214 (12-11): an order link on the page fills Find an order in place, with no reload.
 * @mutate src/components/admin/settings/DeclutterOrderFindLink.tsx |     if (findOrderInPage(orderId)) e.preventDefault(); |     findOrderInPage(orderId);
 * @mutate src/components/admin/settings/DeclutterOrderLookupCard.tsx |     window.addEventListener(FIND_ORDER_EVENT, take); |
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { DeclutterOrderLookupCard } from "@/components/admin/settings/DeclutterOrderLookupCard";

const toastError = vi.fn();
const toastShow = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => toastShow(...a), { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) }) }));
const rpcMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...args: unknown[]) => rpcMock(...args) } }));
const copied: string[] = [];
vi.mock("@/lib/nativeShare", () => ({ copyToClipboard: async (t: string) => { copied.push(t); return true; } }));

const ORDER = "3f2a9c1d-0000-4000-8000-000000000001";
const BUYER = "11111111-0000-4000-8000-000000000001";
const SELLER = "22222222-0000-4000-8000-000000000002";
const order = (over: Record<string, unknown> = {}) => ({
  order_id: ORDER, created_at: "2026-12-01T15:00:00Z", paid_at: "2026-12-01T15:00:00Z", status: "handed_over", handover: "porch",
  items: '"Oak rocking chair"', buyer_id: BUYER, buyer_name: "Annie", seller_id: SELLER, seller_name: "Marie", total_cents: 2695,
  refunded_cents: 1000, refund_status: "succeeded", refunded_at: "2026-12-05T15:00:00Z",
  payout_status: "succeeded", payout_cents: 1595, payout_sent_at: "2026-12-06T15:00:00Z", payout_transfer_id: "tr_123",
  problem_status: "decided", problem_decision: "refund_part", ...over,
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterOrderLookupCard /></QueryClientProvider>);
}

beforeEach(() => {
  rpcMock.mockReset();
  toastError.mockReset();
  toastShow.mockReset();
  toastSuccess.mockReset();
  copied.length = 0;
  rpcMock.mockImplementation(async (fn: string) => (fn === "declutter_admin_orders" ? { data: [order()], error: null } : { data: null, error: null }));
});
afterEach(() => { window.history.replaceState(null, "", "/"); });

describe("DEC-570: an admin can look up a Declutter order", () => {
  it("DEC-570: a search lists the order with what was paid, refunded and paid out, the problem, both people and Copy order id", async () => {
    renderCard();
    // Nothing is read before the admin searches.
    expect(rpcMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter orders" }), { target: { value: "  annie " } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("declutter_admin_orders", { p_query: "annie", p_include_test: false }));
    const li = (await screen.findByText('"Oak rocking chair"')).closest("li") as HTMLElement;
    const text = li.textContent ?? "";
    expect(text).toContain("Handed over. Porch pickup. Paid $26.95");
    expect(text).toMatch(/Refunded \$10, sent /);
    // FTUD-298: the payout opens in Stripe by a link; no raw "tr_" id in the text.
    expect(text).toMatch(/Payout \$15\.95 sent .*\. Open the payout in Stripe/);
    expect(text).not.toContain("tr_123");
    expect(within(li).getByRole("link", { name: "Open the payout in Stripe" }).getAttribute("href")).toBe("https://dashboard.stripe.com/connect/transfers/tr_123");
    expect(text).toContain("A problem was decided: part refund.");
    expect(within(li).getByText(ORDER)).toBeTruthy();
    expect(within(li).getByRole("link", { name: "Annie" }).getAttribute("href")).toBe(`/admin?view=people&user=${BUYER}`);
    expect(within(li).getByRole("link", { name: "Marie" }).getAttribute("href")).toBe(`/admin?view=people&user=${SELLER}`);
    fireEvent.click(within(li).getByRole("button", { name: "Copy order id" }));
    await waitFor(() => expect(copied).toEqual([ORDER]));
    expect(toastShow).toHaveBeenCalledWith("Order id copied.");
  });

  it("DEC-570: an order with no refund or payout says so; a 1-character search reads nothing", async () => {
    rpcMock.mockImplementation(async () => ({ data: [order({ status: "paid", refunded_cents: null, refund_status: null, refunded_at: null, payout_status: null, payout_cents: null, payout_sent_at: null, payout_transfer_id: null, problem_status: null, problem_decision: null })], error: null }));
    renderCard();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter orders" }), { target: { value: "a" } });
    expect((screen.getByRole("button", { name: "Search" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter orders" }), { target: { value: "oak" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const li = (await screen.findByText('"Oak rocking chair"')).closest("li") as HTMLElement;
    expect(li.textContent).toContain("Paid, not handed over yet.");
    expect(li.textContent).toContain("No refund.");
    expect(li.textContent).toContain("No payout yet.");
    expect(li.textContent).not.toContain("A problem");
  });

  it("FTUD-298: a checkout the buyer never finished says so, not \"Closed\", with no refund or payout lines", async () => {
    rpcMock.mockImplementation(async () => ({ data: [order({ status: "expired", refunded_cents: null, refund_status: null, refunded_at: null, payout_status: null, payout_cents: null, payout_sent_at: null, payout_transfer_id: null, problem_status: null, problem_decision: null })], error: null }));
    renderCard();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter orders" }), { target: { value: "oak" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const li = (await screen.findByText('"Oak rocking chair"')).closest("li") as HTMLElement;
    expect(li.textContent).toContain("Checkout not finished.");
    expect(li.textContent).not.toContain("Closed");
    expect(li.textContent).toContain("The buyer didn't pay, so there's nothing to refund or pay out.");
    expect(li.textContent).not.toContain("No payout yet.");
  });

  it("FTUD-298: a payout held for review links to Payout batches", async () => {
    rpcMock.mockImplementation(async () => ({ data: [order({ payout_status: "held_for_review", payout_transfer_id: null })], error: null }));
    renderCard();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search Declutter orders" }), { target: { value: "oak" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const li = (await screen.findByText('"Oak rocking chair"')).closest("li") as HTMLElement;
    expect(within(li).getByRole("link", { name: "See it in Payout batches" }).getAttribute("href")).toBe("/admin?view=payouts");
  });

  it("DEC-570: the Problems card's order link opens the lookup filtered to that order", async () => {
    const problems = blankComments(readFileSync("src/components/admin/settings/DeclutterProblemsCard.tsx", "utf8"));
    expect(problems).toContain("<OrderFindLink orderId={row.order_id} />");
    window.history.replaceState(null, "", `/admin?view=declutter&find=${ORDER}`);
    renderCard();
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("declutter_admin_orders", { p_query: ORDER, p_include_test: false }));
    expect(await screen.findByText(ORDER)).toBeTruthy();
    const admin = blankComments(readFileSync("src/components/admin/AdminDeclutter.tsx", "utf8"));
    expect(admin).toMatch(/<DeclutterOrderLookupCard includeTest=\{showTest\} \/>/);
  });

  it("DEC-570: declutter_admin_orders is admin only, closed to anon, and searches name, email, item and id (newest definition)", () => {
    const def = blankSqlComments(effectiveDefs("supabase/migrations").get("declutter_admin_orders")?.stmt ?? "");
    expect(def).toMatch(/has_role\([\s\S]{0,40}'admin'::public\.app_role\)[\s\S]{0,20}RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501'/);
    expect(def).toMatch(/v_id_prefix AND o\.id::text LIKE v_q \|\| '%'/);
    expect(def).toMatch(/lower\(COALESCE\(u\.email, ''\)\) LIKE v_like/);
    expect(def).toMatch(/lower\(COALESCE\(i\.title, ''\)\) LIKE v_like/);
    expect(def).toMatch(/NOT public\.is_test_subject\(o\.buyer_id\) AND NOT public\.is_test_subject\(o\.seller_id\)/);
    const mig = blankSqlComments(readFileSync("supabase/migrations/20261207103238_declutter_admin_order_lookup.sql", "utf8"));
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.declutter_admin_orders(text, boolean) FROM PUBLIC, anon;");
  });

  it("FTUD-214: an order link on the page fills Find an order in place, with no reload", async () => {
    window.history.replaceState(null, "", "/admin?view=declutter");
    const { OrderFindLink } = await import("@/components/admin/settings/DeclutterOrderFindLink");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <OrderFindLink orderId={ORDER} />
        <div id="dcl-find"><DeclutterOrderLookupCard /></div>
      </QueryClientProvider>,
    );
    const link = screen.getByRole("link", { name: /^Order HLP-/ });
    expect(link.getAttribute("href")).toBe(`/admin?view=declutter&find=${ORDER}`);
    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(false);
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("declutter_admin_orders", { p_query: ORDER, p_include_test: false }));
    expect(window.location.search).toBe(`?view=declutter&find=${ORDER}`);
  });
});
