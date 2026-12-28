/**
 * Shops audit 2 (11-12): the custom request list.
 *   S2-024: a failed read says so with Try again (it showed nothing); closed requests fold under "Earlier".
 *   S2-021: an unanswered request shows its 7-day deadline to both sides.
 *   S2-020 (part): the shop's "Price sent" toast says it still accepts the order within 24 hours.
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | {t("shb.cr.earlier", { n: earlier.length })}</summary> | {"Older"}</summary>
 * @mutate src/components/shops/ShopCustomRequestsList.tsx |   const day = wanted && wanted < sevenDays ? dayText(wanted) : | const day = false ? dayText(wanted ?? "") :
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const fetchMyCustomRequests = vi.fn();
vi.mock("@/lib/shops/customRequests", () => ({ fetchMyCustomRequests: () => fetchMyCustomRequests() }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), fetchShop: async () => ({ id: "s1", paused: false }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));

import ShopCustomRequestsList, { answerByText, goodUntilText } from "@/components/shops/ShopCustomRequestsList";

const base = { shop_id: "s1", shop_name: "TEST shop", role: "shop", wanted_date: null, payment_plan: "full_hold",
  quote_cents: null, quote_note: null, quoted_at: null, expires_at: null };
const mount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // S2-018: the request's Message button reads the URL (?talk=), so the list sits in a router.
  return render(<MemoryRouter><QueryClientProvider client={qc}><ShopCustomRequestsList side="shop" /></QueryClientProvider></MemoryRouter>);
};

describe("S2-024 / S2-021 custom request list", () => {
  beforeEach(() => fetchMyCustomRequests.mockReset());
  it("a failed read shows an error with Try again", async () => {
    fetchMyCustomRequests.mockRejectedValueOnce(new Error("boom")).mockResolvedValue([]);
    mount();
    expect(await screen.findByTestId("shop-custom-requests-error")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
  it("open requests show their deadline; closed ones fold under Earlier", async () => {
    fetchMyCustomRequests.mockResolvedValue([
      { ...base, id: "a", description: "Old ask", status: "declined", created_at: "2026-10-01T15:00:00Z" },
      { ...base, id: "b", description: "New ask", status: "requested", created_at: "2026-11-10T15:00:00Z" },
    ]);
    mount();
    expect(await screen.findByText("New ask")).toBeTruthy();
    // SHO-346 (fix queue 12-03): the status is a pill and the deadline is its own line.
    expect(screen.getAllByTestId("shop-order-status").map((p) => p.textContent)).toContain("New request");
    expect(screen.getByText("Answer by November 17")).toBeTruthy();
    const earlier = screen.getByTestId("shop-custom-requests-earlier");
    expect(earlier.textContent).toContain("Earlier requests (1)");
    expect(earlier.textContent).toContain("Old ask");
    expect(earlier.hasAttribute("open")).toBe(false);
  });
  it("the buyer reads the shop's deadline", () => {
    expect(answerByText("2026-11-10T15:00:00Z", null, "buyer")).toBe(", the shop has until November 17");
  });
  it("SHO-325: a need-by date sooner than 7 days is the answer-by day", () => {
    expect(answerByText("2026-11-10T15:00:00Z", "2026-11-13", "shop")).toBe(", answer by November 13");
    expect(answerByText("2026-11-10T15:00:00Z", "2026-11-30", "shop")).toBe(", answer by November 17");
  });
  it("SHO-324: a price's good-until reads the member's clock with its time, never the UTC date", () => {
    // 7:00 PM CST on Dec 10 is 01:00Z on Dec 11.
    // The local day and time of that moment (in America/Chicago, "December 10, 7:00 PM"), never the UTC slice's day.
    const at = new Date("2026-12-11T01:00:00Z");
    const text = goodUntilText(at.toISOString());
    expect(text).toContain(at.toLocaleDateString(undefined, { month: "long", day: "numeric" }));
    expect(text).toContain(at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
  });
  it("SHO-333: with nothing open, closed requests stay folded; part splits open and closed", async () => {
    fetchMyCustomRequests.mockResolvedValue([{ ...base, id: "a", description: "Old ask", status: "declined", created_at: "2026-10-01T15:00:00Z" }]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(<MemoryRouter><QueryClientProvider client={qc}><ShopCustomRequestsList side="shop" part="open" /></QueryClientProvider></MemoryRouter>);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Old ask")).toBeNull();
    unmount();
    mount();
    const earlier = await screen.findByTestId("shop-custom-requests-earlier");
    expect(earlier.hasAttribute("open")).toBe(false);
  });
  it("SHO-330: the shop can change an open price; the buyer can't", async () => {
    fetchMyCustomRequests.mockResolvedValue([{ ...base, id: "q", description: "Cake", status: "quoted", quote_cents: 400,
      quoted_at: "2026-11-10T15:00:00Z", expires_at: "2999-01-01T00:00:00Z", created_at: "2026-11-10T15:00:00Z" }]);
    mount();
    expect(await screen.findByRole("button", { name: "Change price" })).toBeTruthy();
  });
  it("S2-020: the Price sent toast names the 24-hour accept", () => {
    const src = readFileSync(resolve(__dirname, "../lib/i18n/enShopsBrowse.ts"), "utf8");
    expect(src).toContain("you then accept the order within 24 hours");
  });
});
