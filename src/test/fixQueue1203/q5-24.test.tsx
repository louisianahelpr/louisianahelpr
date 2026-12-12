/**
 * Fix queue 1203, packet Q5-24 (Declutter admin and moderation): DEC-301 (held payout names the sale; SQL proof is
 * src/test/pglite/q524HeldPayoutNamesSale.pglite.mjs, red with NEW_MIGRATION=skip), DEC-601 (Held for review header,
 * rows, payee link and id copy), DEC-592 (Amounts owed reason words and heading), DEC-602 (preview notes in plain
 * words), DEC-603 (shipping-claim forms take the 8-character order reference).
 *
 * @mutate src/components/admin/adminPayoutBatches/HeldForReview.tsx | if (!row.order_id) return null; | return null;
 * @mutate src/components/admin/adminPayoutBatches/HeldForReview.tsx | title="Held for review" | title=""
 * @mutate src/components/admin/userDetail/DeclutterAmountsOwed.tsx |   ship_lost: "Parcel lost in the mail", |
 * @mutate src/pages/admin/preview/declutterPreviewReads.ts | : "Preview: nothing was saved."; | : `Preview: this would ${what}.`;
 * @mutate src/components/admin/settings/DeclutterShippingClaimsCard.tsx | return hits.length === 1 ? hits[0].order_id : null; | return null;
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";

const ORDER = "1a2b3c4d-0000-4000-8000-000000000001";
const PAYEE = "ffffffff-0000-4000-8000-0000000000aa";
const searchMock = vi.fn();

vi.mock("@/lib/declutter/adminOrders", () => ({ searchDeclutterOrders: (...a: unknown[]) => searchMock(...a) }));
vi.mock("@/components/admin/seedRows", () => ({ withoutTestPeople: async <T,>(rows: T[]) => rows }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (fn: string) => fn === "admin_payouts_held_for_review"
      ? { data: [
        { kind: "declutter", id: "p1", payee_id: PAYEE, payee_account: "acct_1", amount_cents: 4000, reason: null, held_at: null,
          stripe_group: `declutter_order_${ORDER}`, order_id: ORDER, items: '"Oak chair"' },
        { kind: "declutter_refund", id: "r1", payee_id: null, amount_cents: 900, reason: null, held_at: null, stripe_group: "pi_1" },
      ], error: null }
      : { data: [], error: null },
    from: () => ({ select: () => ({ in: () => new Promise(() => {}) }) }),
  },
}));

const read = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");

describe("Q5-24", () => {
  it("DEC-301: the migration adds order_id and items for the two Declutter payout kinds only, and the row names the sale", async () => {
    const dir = resolve(__dirname, "../../../supabase/migrations");
    const f = readdirSync(dir).filter((n) => n.includes("held_payouts_name_the_sale"));
    expect(f.length).toBe(1);
    const sql = read(`supabase/migrations/${f[0]}`);
    expect(sql).toMatch(/'order_id', CASE WHEN held\.h ->> 'kind' IN \('declutter', 'declutter_manager'\)/);
    expect(sql).toMatch(/declutter_order_items_named\(/);
    const { HeldForReview } = await import("@/components/admin/adminPayoutBatches/HeldForReview");
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HeldForReview /></QueryClientProvider>);
    const sale = await screen.findByTestId("held-sale");
    expect(sale.textContent).toBe('"Oak chair" · order 1a2b3c4d…');
    expect(sale.querySelector("a")?.getAttribute("href")).toBe(`/admin?view=declutter&find=${ORDER}`);
    expect(screen.getAllByTestId("held-sale")).toHaveLength(1);
  });

  it("DEC-601: card header uses title/subtitle, rows are rounded-xl p-3, payee is a link with the id behind Copy id, no raw id", async () => {
    const { HeldForReview } = await import("@/components/admin/adminPayoutBatches/HeldForReview");
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HeldForReview /></QueryClientProvider>);
    expect(await screen.findByRole("heading", { name: "Held for review" })).toBeTruthy();
    const rows = await screen.findAllByTestId("held-row");
    expect(rows[0].className).toContain("rounded-xl");
    expect(rows[0].className).toContain("border-border");
    expect(rows[0].className).toContain("p-3");
    expect(rows[0].textContent).not.toContain(PAYEE);
    expect(rows[0].textContent).not.toContain("name not loaded");
    await waitFor(() => expect(screen.getByText("Loading name…")).toBeTruthy());
    expect(screen.getByRole("link", { name: "Loading name…" }).getAttribute("href")).toBe(`/admin?view=people&user=${PAYEE}`);
    expect(screen.getByRole("button", { name: "Copy id" })).toBeTruthy();
    expect(rows[1].textContent).toContain("Payee deleted");
  });

  it("DEC-592: every debt reason has its own words and the heading names Declutter and Shops", () => {
    const src = read("src/components/admin/userDetail/DeclutterAmountsOwed.tsx");
    for (const w of ["Parcel lost in the mail", "Delivery pay raise refunded", "Shop refund", "Other"]) expect(src).toContain(`"${w}"`);
    for (const k of ["ship_lost", "delivery_raise", "shop_refund", "other", "ship_label", "ship_void_rejected", "ship_adjustment", "ship_hazmat_fee", "admin_no_fault"]) {
      expect(src).toMatch(new RegExp(`\\b${k}: "`));
    }
    expect(src).toContain("Owed from refunds (Declutter and Shops)");
    expect(src).not.toContain("Owed from Declutter refunds\n");
  });

  it("DEC-602: preview notes read as plain words", async () => {
    const { previewNote } = await import("@/pages/admin/preview/declutterPreviewReads");
    expect(previewNote("respond offer", "write")).toBe("Preview: this would answer the offer.");
    expect(previewNote("book pickup", "write")).toBe("Preview: this would book the pickup.");
    expect(previewNote("change cart items", "write")).toBe("Preview: nothing was saved.");
    expect(previewNote("price hint", "read")).toBe("Preview: not loaded (price hint).");
    const page = read("src/pages/admin/preview/DeclutterPreviewPage.tsx");
    expect(page).toContain('sayWouldHave("open another page")');
    expect(page).not.toMatch(/sayWouldHave\(`open/);
  });

  it("DEC-603: an 8-character order reference is resolved to the one order it matches; none or several is refused", async () => {
    const { resolveOrderId } = await import("@/components/admin/settings/DeclutterShippingClaimsCard");
    expect(await resolveOrderId(ORDER)).toBe(ORDER);
    searchMock.mockResolvedValueOnce([{ order_id: ORDER }]);
    expect(await resolveOrderId(" 1A2B3C4D ")).toBe(ORDER);
    expect(searchMock).toHaveBeenLastCalledWith("1a2b3c4d", true);
    searchMock.mockResolvedValueOnce([{ order_id: ORDER }, { order_id: "1a2b3c4d-1111-4000-8000-000000000002" }]);
    expect(await resolveOrderId("1a2b3c4d")).toBeNull();
    searchMock.mockResolvedValueOnce([]);
    expect(await resolveOrderId("HLP-1a2b3c4d")).toBeNull();
    expect(await resolveOrderId("12345")).toBeNull();
  });
});
