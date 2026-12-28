/**
 * Shops M1b part 2, the private pickup address on screen (migration
 * 20261018210400_shops_pickup_address; the access rules themselves are proven
 * in SQL by src/test/pglite/shopsPickupAddress.pglite.mjs):
 *
 *  1. The buyer's order card shows where to pick up ONLY once the shop accepted
 *     (accepted only: after handover the buyer no longer reads it, authz review
 *     2026-10-18); a held or handed-over order never asks, and the shop's own
 *     card never shows it.
 *  2. The owner's pickup form (ShopPickupAddressSection): says an address is
 *     needed to take orders, refuses a non-Louisiana ZIP before sending, sends
 *     the fields, and loads a saved address back.
 *  3. ShopEditView mounts the form for an existing shop.
 *
 * @mutate src/components/shops/ShopOrderCard.tsx | const PICKUP_VISIBLE = new Set(["accepted"]); | const PICKUP_VISIBLE = new Set(["held", "accepted", "handed_over"]);
 * @mutate src/components/shops/ShopOrderCard.tsx |   const goesThere = side === "buyer" && !delivered |   const goesThere = !delivered
 * @mutate src/components/shops/ShopOrderCard.tsx |     !handover.isLoading && !handover.data?.shop_confirmed_at && !handover.data?.problem_at; |     true;
 * @mutate src/components/shops/ShopOrderCard.tsx |   const atBuyer = order.shop_order_lines.some((l) => l.at_buyer); |   const atBuyer = false;
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |     if (!isLouisianaZip5(zip.trim())) { |     if (false) {
 * @mutate src/lib/shops/pickupAddress.ts |   return /^[0-9]{5}$/.test(zip) && isLouisianaZip(zip); |   return /^7[01][0-9]{3}$/.test(zip);
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |       await saveMyPickupAddress(sent); |       void sent;
 * @mutate src/components/shops/ShopEditView.tsx |       {myId.data && <div id="pickup" className={`scroll-mt-20 pb-6 ${SHOP_FORM_MEASURE}`}><ShopPickupAddressSection /></div>} |
 * Q2146: a pickup address Stripe refused for tax says so (20261110205854, shops_my_pickup_address_problem).
 * @mutate src/components/shops/ShopPickupAddressSection.tsx |           {current.data && refused.data && ( |           {false && (
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import type { ShopOrder } from "@/lib/shops/orders";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const api = vi.hoisted(() => ({
  fetchOrderPickupAddress: vi.fn(),
  fetchMyPickupAddress: vi.fn(),
  fetchMyPickupAddressProblem: vi.fn(),
  saveMyPickupAddress: vi.fn(),
}));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  ...api,
}));

const handover = vi.hoisted(() => ({ fetchHandover: vi.fn() }));
vi.mock("@/lib/shops/handoverBatch", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handoverBatch")>()), ...handover }));

import { ShopOrderCard } from "./ShopOrderCard";
import ShopPickupAddressSection from "./ShopPickupAddressSection";

const ADDRESS = { line1: "705 W University Ave", line2: null, city: "Lafayette", state: "LA", postal_code: "70506" };

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // The order card's Message button (Shops chat, Q1947) reads ?talk= from the router.
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>{node}</QueryClientProvider>
    </MemoryRouter>,
  );
}

const order = (status: ShopOrder["status"]): ShopOrder => ({
  id: `order-${status}`, buyer_id: "u1", seller_id: "u2", shop_id: "s1", status, close_reason: null,
  ready_date: "2026-10-30", cancel_policy: "until_accept", note: null, decline_reason: null,
  items_cents: 3600, premium_cents: 250, tax_cents: 0, total_cents: 3850, captured_at: null,
  shop_order_lines: [{ id: "l1", title: "Kolache dozen", quantity: 2, unit_cents: 1800, line_cents: 3600 }],
} as unknown as ShopOrder);

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchOrderPickupAddress.mockResolvedValue(ADDRESS);
  api.fetchMyPickupAddress.mockResolvedValue(null);
  api.fetchMyPickupAddressProblem.mockResolvedValue(null);
  api.saveMyPickupAddress.mockResolvedValue(undefined);
});

describe("the buyer sees where to pick up only once the shop accepted", () => {
  it.each(["accepted"] as const)("%s: the address is on the buyer's card", async (status) => {
    wrap(<ul><ShopOrderCard order={order(status)} side="buyer" heading="Bayou Bakes" /></ul>);
    const box = await screen.findByTestId("shop-order-pickup-address");
    expect(box.textContent).toContain("705 W University Ave");
    expect(box.textContent).toContain("Lafayette, LA 70506");
    expect(api.fetchOrderPickupAddress).toHaveBeenCalledWith(`order-${status}`);
  });

  it.each(["held", "handed_over", "declined", "expired", "cancelled"] as const)("%s: never asked for, never shown", async (status) => {
    wrap(<ul><ShopOrderCard order={order(status)} side="buyer" heading="Bayou Bakes" /></ul>);
    await screen.findByText("Bayou Bakes");
    expect(screen.queryByTestId("shop-order-pickup-address")).toBeNull();
    expect(api.fetchOrderPickupAddress).not.toHaveBeenCalled();
  });

  it("work at the buyer's place never shows the shop's address (shops audit 11-08 #2)", async () => {
    const o = order("accepted");
    o.shop_order_lines = [{ ...o.shop_order_lines[0], at_buyer: true } as ShopOrder["shop_order_lines"][number]];
    wrap(<ul><ShopOrderCard order={o} side="buyer" heading="Bayou Bakes" /></ul>);
    await screen.findByText("Bayou Bakes");
    expect(screen.queryByTestId("shop-order-pickup-address")).toBeNull();
    expect(api.fetchOrderPickupAddress).not.toHaveBeenCalled();
  });

  const paid = () => ({ ...order("accepted"), captured_at: "2026-10-28T12:00:00Z" }) as ShopOrder;
  it("marked ready: still there", async () => {
    handover.fetchHandover.mockResolvedValue({ order_id: "order-accepted", ready_at: "2026-10-30T12:00:00Z", problem_at: null, shop_confirmed_at: null });
    wrap(<ul><ShopOrderCard order={paid()} side="buyer" heading="Bayou Bakes" /></ul>);
    expect((await screen.findByTestId("shop-order-pickup-address")).textContent).toContain("705 W University Ave");
  });
  it.each([["shop_confirmed_at", "The shop says you have it"], ["problem_at", "Problem reported. Money on hold"]])("%s: a maker's address is not shown or asked for any more", async (col, pill) => {
    handover.fetchHandover.mockResolvedValue({ order_id: "order-accepted", ready_at: null, problem_at: null, shop_confirmed_at: null, [col]: "2026-10-30T12:00:00Z" });
    wrap(<ul><ShopOrderCard order={paid()} side="buyer" heading="Bayou Bakes" /></ul>);
    await screen.findByText(pill);
    expect(screen.queryByText(/pickup address/i)).toBeNull();
    expect(api.fetchOrderPickupAddress).not.toHaveBeenCalled();
  });

  it("the shop's own card does not show its address back", async () => {
    wrap(<ul><ShopOrderCard order={order("accepted")} side="shop" heading="Accepted order" /></ul>);
    await screen.findByText("Accepted order");
    expect(api.fetchOrderPickupAddress).not.toHaveBeenCalled();
  });

  it("a failed read says so, with a way to try again", async () => {
    api.fetchOrderPickupAddress.mockRejectedValue(new Error("boom"));
    wrap(<ul><ShopOrderCard order={order("accepted")} side="buyer" heading="Bayou Bakes" /></ul>);
    expect(await screen.findByText(/couldn't load the pickup address/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});

describe("the owner's pickup address form", () => {
  const fill = (line1: string, city: string, zip: string) => {
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: line1 } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: city } });
    fireEvent.change(screen.getByLabelText("ZIP code"), { target: { value: zip } });
  };

  it("with none saved, says orders need one", async () => {
    wrap(<ShopPickupAddressSection />);
    expect(await screen.findByText("Add your pickup address to start taking orders.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add pickup address" })).toBeTruthy();
  });

  it("refuses a ZIP outside Louisiana before sending anything", async () => {
    wrap(<ShopPickupAddressSection />);
    await screen.findByLabelText("Street address");
    fill("12 Main St", "Houston", "77002");
    fireEvent.click(screen.getByRole("button", { name: "Add pickup address" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Louisiana ZIP code/);
    expect(api.saveMyPickupAddress).not.toHaveBeenCalled();
  });

  // Money (11-06): 715-719 are Arkansas and 702xx/709xx are unassigned; the old
  // /^7[01][0-9]{3}$/ let them in and a pickup sale is taxed where it is picked up.
  it.each(["71601", "70200", "70900", "71999", "70112-1234"])("refuses %s (not a 5-digit Louisiana ZIP) before sending", async (zip) => {
    wrap(<ShopPickupAddressSection />);
    await screen.findByLabelText("Street address");
    fill("12 Main St", "Pine Bluff", zip);
    fireEvent.click(screen.getByRole("button", { name: "Add pickup address" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Louisiana ZIP code/);
    expect(api.saveMyPickupAddress).not.toHaveBeenCalled();
  });

  it("isLouisianaZip5 takes the Louisiana edges and nothing past them", async () => {
    const { isLouisianaZip5 } = await vi.importActual<typeof import("@/lib/shops/pickupAddress")>("@/lib/shops/pickupAddress");
    for (const z of ["70001", "70112", "70399", "70899", "71001", "71497"]) expect(isLouisianaZip5(z), z).toBe(true);
    for (const z of ["69999", "70200", "70299", "70900", "70999", "71500", "71601", "71999", "72201", "7011", "701123"]) expect(isLouisianaZip5(z), z).toBe(false);
  });

  it("sends the fields and says it is saved", async () => {
    wrap(<ShopPickupAddressSection />);
    await screen.findByLabelText("Street address");
    fill("705 W University Ave", "Lafayette", " 70506 ");
    fireEvent.click(screen.getByRole("button", { name: "Add pickup address" }));
    await waitFor(() => expect(api.saveMyPickupAddress).toHaveBeenCalledWith({ line1: "705 W University Ave", line2: "", city: "Lafayette", postal_code: "70506" }));
    // SHO-039: toast.success never shows (toastPolicy), so the section says it under its button.
    expect((await screen.findByTestId("shop-pickup-saved")).textContent).toBe("Pickup address saved.");
  });

  it("a refusal shows the server's words", async () => {
    api.saveMyPickupAddress.mockRejectedValue(Object.assign(new Error("payout_setup_incomplete"), { userMessage: "Finish with Stripe first." }));
    wrap(<ShopPickupAddressSection />);
    await screen.findByLabelText("Street address");
    fill("705 W University Ave", "Lafayette", "70506");
    fireEvent.click(screen.getByRole("button", { name: "Add pickup address" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Finish with Stripe first."));
  });

  it("loads a saved address back into the form", async () => {
    api.fetchMyPickupAddress.mockResolvedValue({ ...ADDRESS, line2: "Suite 2" });
    wrap(<ShopPickupAddressSection />);
    await waitFor(() => expect((screen.getByLabelText("Street address") as HTMLInputElement).value).toBe("705 W University Ave"));
    expect((screen.getByLabelText("Apt, suite or unit (optional)") as HTMLInputElement).value).toBe("Suite 2");
    expect((screen.getByLabelText("ZIP code") as HTMLInputElement).value).toBe("70506");
    expect(screen.getByRole("button", { name: "Save pickup address" })).toBeTruthy();
    expect(screen.queryByTestId("pickup-address-refused")).toBeNull();
  });

  it("Q2146: an address Stripe refused for tax says so beside it, in plain words", async () => {
    api.fetchMyPickupAddress.mockResolvedValue(ADDRESS);
    api.fetchMyPickupAddressProblem.mockResolvedValue("2026-11-10T20:00:00Z");
    wrap(<ShopPickupAddressSection />);
    const note = await screen.findByTestId("pickup-address-refused");
    expect(note.getAttribute("role")).toBe("alert");
    expect(note.textContent).toBe("We couldn't work out sales tax for this address, so buyers can't order right now. Check the street, city and ZIP, then save it again.");
  });
});

describe("ShopEditView mounts the form for an existing shop", () => {
  it("renders ShopPickupAddressSection behind myId.data", () => {
    const src = blankComments(readFileSync(join(process.cwd(), "src/components/shops/ShopEditView.tsx"), "utf8"));
    expect(src.length).toBeGreaterThan(2000); // the real file (measured ~2026-10-18), never an empty read
    expect(src).toContain("{myId.data && <div id=\"pickup\" className={`scroll-mt-20 pb-6 ${SHOP_FORM_MEASURE}`}><ShopPickupAddressSection /></div>}");
  });
});
