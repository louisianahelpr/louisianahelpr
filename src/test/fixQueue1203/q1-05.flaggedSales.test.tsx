/**
 * Fix queue 1203, packet Q1-05, DEC-569 (the rest of it): a sold Declutter listing that failed its check holds the
 * seller's payouts, and the admin alert says "lift the hold to pay them, or refund the buyer". The hold could be lifted
 * on Payouts (q1-05.payoutHolds.test.tsx), but no admin screen could refund the buyer, and the sale itself was listed
 * nowhere. Admin > Declutter now has "Sales waiting on a check" (DeclutterFlaggedSalesCard): Looks fine approves the
 * listing and lifts the check's hold (then tells Stripe); Refund the buyer opens a problem the Problems card decides.
 * The SQL runs verbatim in src/test/pglite/declutterAdminSalesWaitingOnACheck.pglite.mjs: 27 PASS on the new
 * migration (applied 3x), 23 FAIL with NEW_MIGRATION=skip.
 *
 * Red before (origin/train/ftux-1203 d5595ed6d5): the card, its lib and its three functions did not exist (this file
 * failed to import), AdminDeclutter had no such card, and a system problem always read "Held 60 days".
 *
 * @mutate src/components/admin/AdminDeclutter.tsx |       <DeclutterFlaggedSalesCard includeTest={showTest} /> |       {null}
 * @mutate src/components/admin/settings/DeclutterFlaggedSalesCard.tsx |       if (r.released && !(await syncStripeAfterRelease(r.seller_id))) { |       if (false) {
 * @mutate src/components/admin/settings/DeclutterFlaggedSalesCard.tsx |       {s.problem_open ? ( |       {false ? (
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | {row.reporter_side === "system" ? systemHeading(row.note) : | {row.reporter_side === "system" ? "Held 60 days · nobody has said anything" :
 * @mutate supabase/migrations/20261207102543_declutter_admin_sales_waiting_on_a_check.sql |   IF v_others = 0 AND v_hold LIKE 'Declutter: the automatic check%' THEN |   IF v_others = 0 THEN
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { DeclutterFlaggedSalesCard } from "@/components/admin/settings/DeclutterFlaggedSalesCard";

const toastError = vi.fn();
const toastShow = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => toastShow(...a), { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) }) }));
const rpcMock = vi.fn();
const invokeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x/${p}` } }) }) },
  },
}));

const ITEM = "11111111-0000-4000-8000-000000000001";
const ORDER = "3f2a9c1d-0000-4000-8000-000000000001";
const SELLER = "22222222-0000-4000-8000-000000000002";
const sale = (over: Record<string, unknown> = {}) => ({
  item_id: ITEM, order_id: ORDER, title: "Oak rocking chair", photo_path: null, flag: "photo shows a weapon",
  flagged_at: "2026-12-04T15:00:00Z", order_status: "paid", total_cents: 2695, paid_at: "2026-12-04T14:00:00Z",
  buyer_name: "Annie", seller_id: SELLER, seller_name: "Marie", seller_on_hold: true, problem_open: false, ...over,
});
let rows: unknown[] = [];
let looksFine: unknown = { result: "cleared", released: true, seller_id: SELLER, still_on_hold: false };

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><DeclutterFlaggedSalesCard /></QueryClientProvider>);
}

beforeEach(() => {
  rpcMock.mockReset();
  invokeMock.mockReset();
  toastError.mockReset();
  toastShow.mockReset();
  toastSuccess.mockReset();
  rows = [sale()];
  looksFine = { result: "cleared", released: true, seller_id: SELLER, still_on_hold: false };
  rpcMock.mockImplementation(async (fn: string) => {
    if (fn === "declutter_admin_flagged_sales") return { data: rows, error: null };
    if (fn === "declutter_admin_flagged_sale_looks_fine") return { data: looksFine, error: null };
    if (fn === "declutter_admin_flagged_sale_to_problem") return { data: "problem-1", error: null };
    return { data: null, error: null };
  });
  invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
});

describe("DEC-569: a sold listing that failed its check can be paid or refunded from Admin > Declutter", () => {
  it("DEC-569: the sale is listed with its flag, order, people and hold; Looks fine approves it, lifts the hold and tells Stripe", async () => {
    renderCard();
    const row = await screen.findByText("Oak rocking chair");
    const li = row.closest("li") as HTMLElement;
    expect(within(li).getByText("Flagged: photo shows a weapon")).toBeTruthy();
    expect(li.textContent).toContain("Order HLP-3F2A9C1D.");
    expect(li.textContent).toContain("Paid $26.95.");
    expect(li.textContent).toContain("Buyer: Annie. Seller: Marie.");
    expect(li.textContent).toContain("The seller's payouts are on hold.");
    expect(rpcMock).toHaveBeenCalledWith("declutter_admin_flagged_sales", { p_include_test: false });

    fireEvent.click(within(li).getByRole("button", { name: "Looks fine: let the sale go on" }));
    // Nothing moves before the admin confirms.
    expect(rpcMock).not.toHaveBeenCalledWith("declutter_admin_flagged_sale_looks_fine", expect.anything());
    fireEvent.click(await screen.findByRole("button", { name: "Let the sale go on" }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("declutter_admin_flagged_sale_looks_fine", { p_item_id: ITEM }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("payout-hold-stripe-sync", { body: { helper_id: SELLER } }));
    await waitFor(() => expect(toastShow).toHaveBeenCalledWith("Approved. The seller's hold is lifted."));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("DEC-569: Looks fine that leaves another hold on never calls Stripe, and says the hold is still there", async () => {
    looksFine = { result: "cleared", released: false, seller_id: SELLER, still_on_hold: true };
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Looks fine: let the sale go on" }));
    fireEvent.click(await screen.findByRole("button", { name: "Let the sale go on" }));
    await waitFor(() => expect(toastShow).toHaveBeenCalledWith("Approved. The seller still has a payout hold: see Payout batches."));
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("DEC-569: Refund the buyer (after a confirm) sends the sale to Problems; a sale already there offers no buttons", async () => {
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Send to Problems to refund" }));
    expect(rpcMock).not.toHaveBeenCalledWith("declutter_admin_flagged_sale_to_problem", expect.anything());
    fireEvent.click(await screen.findByRole("button", { name: "Send to Problems" }));
    await waitFor(() => expect(rpcMock).toHaveBeenCalledWith("declutter_admin_flagged_sale_to_problem", { p_item_id: ITEM }));
    await waitFor(() => expect(toastShow).toHaveBeenCalledWith("Sent to Problems. Pick whose fault it was and refund the buyer there."));

    rows = [sale({ problem_open: true })];
    const view = renderCard();
    await waitFor(() => expect(view.container.textContent).toContain("Sent to Problems. Decide it there."));
    expect(within(view.container).queryByRole("button", { name: "Send to Problems to refund" })).toBeNull();
    expect(within(view.container).queryByRole("button", { name: "Looks fine: let the sale go on" })).toBeNull();
  });

  it("DEC-569: the card sits on Admin > Declutter, the Problems card names a check problem, and Payouts points to it", () => {
    const admin = blankComments(readFileSync("src/components/admin/AdminDeclutter.tsx", "utf8"));
    expect(admin).toMatch(/<DeclutterFlaggedSalesCard includeTest=\{showTest\} \/>/);
    const problems = blankComments(readFileSync("src/components/admin/settings/DeclutterProblemsCard.tsx", "utf8"));
    expect(problems).toContain('{row.reporter_side === "system" ? systemHeading(row.note) :');
    expect(problems).toContain('isCheckProblem({ reporter_side: "system", note }) ? "Failed its check after it sold · sent by an admin"');
    const holds = readFileSync("src/components/admin/adminPayoutBatches/HoldsWithNoJobPay.tsx", "utf8");
    expect(holds).toContain("To refund the buyer instead, use Sales waiting on a check in Admin, Declutter.");
  });

  it("DEC-569: the three functions are admin only, closed to anon, and the refund goes through a system problem (newest definitions)", () => {
    const defs = effectiveDefs("supabase/migrations");
    const def = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");
    for (const fn of ["declutter_admin_flagged_sales", "declutter_admin_flagged_sale_looks_fine", "declutter_admin_flagged_sale_to_problem"]) {
      expect(def(fn), fn).toMatch(/has_role\([\s\S]{0,40}'admin'::public\.app_role\)/);
      expect(def(fn), fn).toMatch(/RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501'/);
      // The file that defines it now closes it to anon too (DBU-15 restated the third one).
      const mig = blankSqlComments(readFileSync(`supabase/migrations/${defs.get(fn)?.file}`, "utf8"));
      expect(mig).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([a-z]+\\) FROM PUBLIC, anon;`));
    }
    const toProblem = def("declutter_admin_flagged_sale_to_problem");
    expect(toProblem).toMatch(/INSERT INTO public\.declutter_problems[\s\S]*VALUES \(o\.id, NULL, 'system', 'other',/);
    expect(toProblem).toMatch(/ON CONFLICT \(order_id\) WHERE status = 'open' DO NOTHING/);
    // The same note the Problems card heading reads (CHECK_PROBLEM_NOTE_START), with no flag in it (DEC-569 review).
    expect(toProblem).toContain("'Louisiana Helpr is taking a second look at this item before the sale goes ahead.");
    expect(toProblem).not.toMatch(/INSERT INTO public\.declutter_problems[\s\S]{0,400}ai_flag_reason[\s\S]{0,200}RETURNING id INTO v_problem/);
    const fine = def("declutter_admin_flagged_sale_looks_fine");
    expect(fine).toMatch(/IF v_others = 0 AND v_hold LIKE 'Declutter: the automatic check%' THEN\s+v_released := COALESCE\(public\.admin_release_payout_hold\(v_item\.seller_id\), false\);/);
    expect(fine).toMatch(/v_uid IN \(v_item\.seller_id, v_order\.buyer_id\)/);
    expect(toProblem).toMatch(/v_uid IN \(o\.buyer_id, o\.seller_id, v_item\.seller_id\)/);
  });
});
