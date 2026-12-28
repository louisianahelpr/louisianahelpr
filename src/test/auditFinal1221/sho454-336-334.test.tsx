/**
 * SHO-454: "Hide shop" says how many paid orders it refunds and how much, and the toast says what it did.
 * SHO-336: a custom request and a shop's price note can be reported. SHO-334: the shop sees who is asking.
 * @mutate src/lib/shops/hideShopWords.ts |   if (typeof n !== "number" \|\| typeof w !== "number") { |   if (n !== 0) {
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | (side === "shop" \|\| r.quote_note) && <ShopReportRequest | (side === "shop") && <ShopReportRequest
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | : r.buyer_first_name ? t("shb.cr.fromBuyer", { name: r.buyer_first_name }) : | : false ? "" :
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { hideShopSentence, readHideOutcome, shopHiddenToast } from "@/lib/shops/hideShopWords";

const fetchMyCustomRequests = vi.fn();
vi.mock("@/lib/shops/customRequests", () => ({ fetchMyCustomRequests: () => fetchMyCustomRequests() }));
// The shop side also reads whether the shop is paused (SMA-13).
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/api")>()), fetchShop: () => Promise.resolve({ paused: false }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";

const mount = (side: "shop" | "buyer") => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ShopCustomRequestsList side={side} />
  </QueryClientProvider></MemoryRouter>,
);
const row = { id: "r1", shop_id: "s1", shop_name: "Bayou Bakes", description: "A two-tier cake", wanted_date: null, payment_plan: "full_hold",
  created_at: "2026-12-10T15:00:00Z", quote_cents: null, quote_note: null, quoted_at: null, expires_at: null, status: "requested" };

describe("SHO-454 hide words", () => {
  it("counts the paid and the waiting orders", () => {
    const s = hideShopSentence("Bayou Bakes", { open_charged_count: 3, open_charged_cents: 12450, waiting_count: 1 });
    expect(s).toContain("3 paid orders ($124.50) are refunded to the buyers in full");
    expect(s).toContain("1 waiting order is cancelled with no charge.");
  });
  it("says so when nothing is refunded, and stays general without counts", () => {
    expect(hideShopSentence("It", { open_charged_count: 0, open_charged_cents: 0, waiting_count: 0 })).toContain("nothing is refunded");
    expect(hideShopSentence("It", undefined)).toContain("Open orders are refunded in full");
  });
  it("the toast says what the hide did; an older server's bare answer still confirms", () => {
    expect(shopHiddenToast(readHideOutcome({ hidden: true, refunded: 2, closed: 1 }))).toBe("Shop hidden. 2 orders refunded, 1 order cancelled. The owner was told why.");
    expect(shopHiddenToast(readHideOutcome(true))).toBe("Shop hidden. The owner was told why.");
  });
});

describe("SHO-336 / SHO-334 custom request card", () => {
  beforeEach(() => fetchMyCustomRequests.mockReset());
  it("the shop sees the first name and can report the request", async () => {
    fetchMyCustomRequests.mockResolvedValue([{ ...row, role: "shop", buyer_first_name: "Dana" }]);
    const { container } = mount("shop");
    expect(await screen.findByText(/^Dana/)).toBeTruthy();
    expect(container.querySelector("[data-report-request]")).toBeTruthy();
  });
  it("the buyer can report a shop's note, and has nothing to report without one", async () => {
    fetchMyCustomRequests.mockResolvedValue([{ ...row, role: "buyer" }]);
    const first = mount("buyer");
    await screen.findByText("A two-tier cake");
    expect(first.container.querySelector("[data-report-request]")).toBeNull();
    first.unmount();
    fetchMyCustomRequests.mockResolvedValue([{ ...row, role: "buyer", status: "quoted", quote_cents: 9000, quote_note: "Pay me outside the app", expires_at: "2026-12-30T00:00:00Z" }]);
    const second = mount("buyer");
    await screen.findByText("A two-tier cake");
    expect(second.container.querySelector("[data-report-request]")).toBeTruthy();
  });
});
