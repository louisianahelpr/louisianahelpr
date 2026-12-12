/**
 * Q2268 bundle requests (Board 161): the seller answers one ask with Accept all (null), Pick some (the ticked
 * items) or Decline ([]); the buyer asks for 2+ of one seller's live items and sees what became of each ask.
 *
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | onClick={() => setConfirm(null)}> | onClick={() => setConfirm([...pick])}>
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | answer.mutate([]); setSayNo(false); | answer.mutate(null); setSayNo(false);
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | disabled={pickedItems.length < BUNDLE_MIN_ITEMS \|\| ask.isPending} | disabled={ask.isPending}
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx | return it.status === "live" && it.current_price_cents >= 100; | return it.status === "live";
 * Q2731: when every picked item sold meanwhile the seller is told so, never "Accepted 0."
 * @mutate src/components/declutter/DeclutterBundleRequests.tsx |         : n === 0 ? t("dof.bq.noneLeft")\n |
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { DeclutterItem } from "@/lib/declutter/api";
import type { BundleRequest } from "@/lib/declutter/bundleRequest";

const h = vi.hoisted(() => ({
  rows: [] as BundleRequest[] | null,
  answered: [] as (string[] | null)[],
  asked: [] as string[][],
  answerReturns: null as number | null,
}));

// FTU-0769: BundleAsk reads the buyer's saved card (fetchMyCard); here the buyer has one, so the ask goes as before.
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchMyCard: async () => ({ brand: "visa", last4: "4242" }),
}));
vi.mock("@/lib/declutter/bundleRequest", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundleRequest")>()),
  fetchBundleRequests: async () => h.rows,
  answerBundle: async (_id: string, ids: string[] | null) => { h.answered.push(ids); return h.answerReturns ?? (ids === null ? 3 : ids.length); },
  requestBundle: async (ids: string[]) => { h.asked.push(ids); return "r-new"; },
  withdrawBundle: async () => undefined,
}));
// Vinted vs Declutter #12: the seller's "Buy 2+, get 10% off" (the item page reads the same key).
vi.mock("@/lib/declutter/bundle", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/bundle")>()),
  fetchBundleRule: async () => 10,
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
// FTUD-83: the bundle ask and the seller's Accept read the seller's discount rule (none here).
vi.mock("@/lib/declutter/bundle", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/bundle")>()), fetchBundleRule: async () => null }));

import { toast } from "sonner";
import { BundleAsk, BundleRequestsSection } from "./DeclutterBundleRequests";

const soon = new Date(Date.now() + 3600_000).toISOString();
const req = (over: Partial<BundleRequest> = {}): BundleRequest => ({
  id: "r1", buyer_id: "b1", seller_id: "s1", status: "open", respond_by: soon, created_at: soon, closed_at: null,
  items: [
    { item_id: "i1", price_cents: 2000, outcome: null, title: "Lamp" },
    { item_id: "i2", price_cents: 1500, outcome: null, title: "Rug" },
    { item_id: "i3", price_cents: 500, outcome: null, title: "Vase" },
  ],
  ...over,
});
const item = (id: string, title: string, cents: number, status = "live") =>
  ({ id, title, seller_id: "s1", status, current_price_cents: cents }) as unknown as DeclutterItem;

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // FTU-0769: BundleAsk reads the router state (back from the card page), so it renders inside a router.
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

describe("Q2268 bundle requests", () => {
  beforeEach(() => { h.rows = []; h.answered = []; h.asked = []; h.answerReturns = null; vi.mocked(toast).mockClear(); });

  it("Q2731: every picked item sold meanwhile (0 accepted): the seller is told they are no longer available, never 'Accepted 0.'", async () => {
    h.rows = [req()];
    h.answerReturns = 0;
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" })); // DEC-092: the confirm sheet
    await waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith("Those items are no longer available, so nothing was accepted. The buyer is told."));
    expect(vi.mocked(toast).mock.calls.map((c) => String(c[0])).some((t) => /Accepted 0/.test(t))).toBe(false);
  });

  it("Q2731: a normal accept still says how many", async () => {
    h.rows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" })); // DEC-092: the confirm sheet
    await waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith("Accepted 3. The buyer has 24 hours to pay."));
  });

  it("the seller's Accept all sends null (every item)", async () => {
    h.rows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept all" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" })); // DEC-092: the confirm sheet
    await waitFor(() => expect(h.answered).toEqual([null]));
  });

  it("Pick some: untick one, Accept 2 picked sends just those two", async () => {
    h.rows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    // DEC-092: all ticked = Accept all and a line saying how to pick, never a disabled second button.
    expect(await screen.findByText("Untick any you want to keep, then accept the rest.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pick some" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Vase" }));
    fireEvent.click(screen.getByRole("button", { name: "Accept 2 picked" }));
    fireEvent.click(await screen.findByRole("button", { name: "Accept" })); // DEC-092: the confirm sheet
    await waitFor(() => expect(h.answered).toEqual([["i1", "i2"]]));
  });

  it("Say no sends an empty list, after its confirm (DEC-092)", async () => {
    h.rows = [req()];
    wrap(<BundleRequestsSection side="seller" userId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Say no" }));
    expect(h.answered).toEqual([]);
    expect(await screen.findByText("Say no to this bundle request?")).toBeTruthy();
    const sayNo = screen.getAllByRole("button", { name: "Say no" });
    fireEvent.click(sayNo[sayNo.length - 1]); // the confirm sheet's own button
    await waitFor(() => expect(h.answered).toEqual([[]]));
  });

  it("the buyer reads what became of an answered ask, item by item", async () => {
    h.rows = [req({ status: "answered", items: [
      { item_id: "i1", price_cents: 2000, outcome: "accepted", title: "Lamp" },
      { item_id: "i2", price_cents: 1500, outcome: "unavailable", title: "Rug" },
      { item_id: "i3", price_cents: 500, outcome: "not_picked", title: "Vase" },
    ] })];
    wrap(<BundleRequestsSection side="buyer" userId="b1" />);
    expect(await screen.findByText(/accepted 1 of 3 \(1 sold meanwhile\)\. They are in your cart: pay within 24 hours/)).toBeInTheDocument();
    expect(screen.getByText("In your cart")).toBeInTheDocument();
    expect(screen.getByText("No longer for sale")).toBeInTheDocument();
    expect(screen.getByText("Not picked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take it back" })).toBeNull();
  });

  it("nothing shows before the tables are on the server (null read)", async () => {
    h.rows = null;
    const { container } = wrap(<BundleRequestsSection side="seller" userId="s1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-bundle-requests]")).toBeNull();
  });

  it("the buyer's ask needs 2+ priced live items and sends the ticked ones", async () => {
    wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i2", "Rug", 1500), item("i4", "Free box", 0), item("i5", "Sold chair", 900, "reserved")]} viewerId="b1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Not ready to pay yet\?/ }));
    expect(screen.queryByRole("checkbox", { name: "Free box" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Sold chair" })).toBeNull();
    expect(screen.getByRole("button", { name: "Pick 2 or more" })).toBeDisabled();
    // Vinted vs Declutter #12: how far from the seller's deal on top, and a running total that follows the ticks.
    expect(await screen.findByText("Add 1 more to get 10% off")).toBeTruthy();
    const total = () => document.querySelector("[data-bundle-running-total]")?.textContent ?? "";
    expect(total()).toMatch(/^Total for 1, before the deal\$/);
    fireEvent.click(screen.getByRole("checkbox", { name: "Rug" }));
    expect(screen.getByText("This seller's deal: 10% off 2 or more")).toBeTruthy();
    expect(total()).toMatch(/^Total for 2, before the deal\$/);
    fireEvent.click(screen.getByRole("button", { name: /Ask for these 2/ }));
    await waitFor(() => expect(h.asked).toEqual([["i1", "i2"]]));
  });

  it("no ask on an item with only free or sold neighbours", async () => {
    const { container } = wrap(<BundleAsk item={item("i1", "Lamp", 2000)} others={[item("i4", "Free box", 0)]} viewerId="b1" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector("[data-bundle-ask-start]")).toBeNull();
  });
});
