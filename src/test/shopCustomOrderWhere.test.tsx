/**
 * A custom order reaches the buyer like any other order (SHO-328, SHO-329): work the shop does at the buyer's place
 * asks for that address, and goods can be picked up, brought by the shop or brought by a Helpr, with the price shown
 * sent for the server to check. The requests list says its status in the order card's pill, its deadline on its own
 * line, that withdrawing after a price means not ordering it, and that an order which fell through can be placed again
 * (SHO-338, SHO-346, SHO-350). Both order pages wait for the requests with their first load (SHO-347).
 *
 * @mutate src/components/shops/ShopCustomOrderForm.tsx |     && (!atHome \|\| workAddressOk(svc)) && |     &&
 * @mutate src/components/shops/ShopCustomOrderForm.tsx | ...(atHome ? { serviceAddress: | ...(false ? { serviceAddress:
 * @mutate src/components/shops/ShopCustomOrderForm.tsx | ...(how === "shop" ? { delivery: dropoff, | ...(false ? { delivery: dropoff,
 * @mutate src/components/shops/ShopCustomOrderForm.tsx |  && (how !== "helpr" \|\| helprCents !== null); | ;
 * @mutate src/components/shops/ShopCustomOrderForm.tsx | setupFeeCents + deliveryCents)} | setupFeeCents)}
 * @mutate src/components/shops/ShopCustomQuoteForm.tsx | statements: need, readyFrom, atBuyer }) | statements: need, readyFrom })
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | description={closingQuoted\n | description={false\n
 * @mutate src/components/shops/ShopCustomRequestsList.tsx | r.status === "quoted" && r.reopened && | false &&
 * @mutate src/components/shops/ShopMyOrdersView.tsx | orders.isLoading \|\| requestsFirstRead \|\| !user | orders.isLoading \|\| !user
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { CustomRequest } from "@/lib/shops/customRequests";

const db = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), rows: [] as unknown[], shop: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: db.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.shop, error: null }) }) }) }),
    functions: { invoke: db.invoke },
  },
}));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async () => {} }));
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} aria-label="Ready date" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import ShopCustomOrderForm from "@/components/shops/ShopCustomOrderForm";
import ShopCustomRequestsList from "@/components/shops/ShopCustomRequestsList";

const req = (over: Partial<CustomRequest> = {}): CustomRequest => ({
  id: "r1", shop_id: "sh1", shop_name: "Bayou Cakes", role: "buyer", description: "A blue cake", wanted_date: null,
  payment_plan: "full_hold", status: "quoted", quote_cents: 4000, quote_note: null, quoted_at: "2026-11-07T10:00:00Z",
  expires_at: "2026-11-14T10:00:00Z", created_at: "2026-11-06T10:00:00Z", kind: "handmade", subtype: null, at_buyer: false, ...over,
});
const show = (ui: ReactElement) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const pay = () => screen.getByRole("button", { name: "Go to payment" }) as HTMLButtonElement;
const sentOrder = () => db.invoke.mock.calls.map((c) => c[1].body).find((b) => b.action === "order");

beforeEach(() => {
  db.rows = [];
  db.shop = { delivers: false, delivery_fee_cents: 0, delivery_radius_miles: 10, helpr_delivery: false };
  db.rpc.mockReset();
  db.rpc.mockImplementation(async (name: string) => {
    if (name === "shops_order_terms") return { data: { cancel_policy: "until_accept", ready_tap_cancel: "from_day_before", paused: false,
      open_weekdays: [1, 2, 3, 4, 5, 6], daily_order_cap: 5, today: "2026-11-09", last_day: "2027-02-07", full_days: [] }, error: null };
    if (name === "shops_helpr_delivery_ready") return { data: true, error: null };
    if (name === "shops_my_custom_requests") return { data: db.rows, error: null };
    return { data: null, error: null };
  });
  db.invoke.mockReset();
  db.invoke.mockImplementation(async (_fn: string, { body }: { body: { action: string } }) =>
    body.action === "helpr_quote" ? { data: { delivery_cents: 1500, delivery_miles: 4 }, error: null } : { data: { url: "https://checkout.stripe.com/c/pay/x" }, error: null });
});

describe("where a custom order is done or brought", () => {
  it("SHO-328: work at the buyer's place needs its address, and sends it", async () => {
    show(<ShopCustomOrderForm request={req({ kind: "service", subtype: "cleaning", at_buyer: true })} onDone={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Ready date"), { target: { value: "2026-11-10" } });
    const box = screen.getByTestId("shop-order-service-address");
    expect(pay().disabled).toBe(true);
    const [street, city, zip] = [...box.querySelectorAll("input")];
    fireEvent.change(street, { target: { value: "12 Oak St" } });
    fireEvent.change(city, { target: { value: "Baton Rouge" } });
    fireEvent.change(zip, { target: { value: "70808" } });
    await waitFor(() => expect(pay().disabled).toBe(false));
    fireEvent.click(pay());
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder()).toMatchObject({ custom_request_id: "r1", service_address: { line1: "12 Oak St", city: "Baton Rouge", postal_code: "70808" } });
    expect(sentOrder().delivery).toBeUndefined();
  });

  it("SHO-329: the shop brings it: its fee is in the total and sent with the drop-off", async () => {
    db.shop = { delivers: true, delivery_fee_cents: 700, delivery_radius_miles: 10, helpr_delivery: false };
    show(<ShopCustomOrderForm request={req()} onDone={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Ready date"), { target: { value: "2026-11-10" } });
    const before = screen.getByTestId("shop-custom-order-total").textContent;
    expect(screen.queryByTestId("shop-custom-order-delivery")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Shop delivers/ }));
    expect(pay().disabled).toBe(true);
    expect(screen.getByTestId("shop-custom-order-delivery").textContent).toContain("$7.00");
    const money = (s: string | null) => Math.round(Number((s ?? "").replace(/[^0-9.]/g, "")) * 100);
    expect(money(screen.getByTestId("shop-custom-order-total").textContent) - money(before)).toBe(735); // SHO-201: the $7.00 fee plus 5% of it
    const f = screen.getByTestId("shop-order-delivery").querySelectorAll("input");
    expect(f.length).toBeGreaterThan(3);
    ["5 Elm St", "", "Baton Rouge", "70808"].forEach((v, i) => fireEvent.change(f[i], { target: { value: v } }));
    await waitFor(() => expect(pay().disabled).toBe(false));
    fireEvent.click(pay());
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder()).toMatchObject({ delivery: { line1: "5 Elm St", city: "Baton Rouge", postal_code: "70808" }, delivery_cents: 700 });
  });

  it("SHO-329: a Helpr brings it only at the price seen for that address", async () => {
    db.shop = { delivers: false, delivery_fee_cents: 0, delivery_radius_miles: 10, helpr_delivery: true };
    show(<ShopCustomOrderForm request={req()} onDone={() => {}} />);
    fireEvent.change(await screen.findByLabelText("Ready date"), { target: { value: "2026-11-10" } });
    fireEvent.click(screen.getByRole("button", { name: /^Helpr delivery/ }));
    const f = screen.getByTestId("shop-order-delivery").querySelectorAll("input");
    ["5 Elm St", "", "Baton Rouge", "70808"].forEach((v, i) => fireEvent.change(f[i], { target: { value: v } }));
    expect(pay().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /price/i }));
    await waitFor(() => expect(pay().disabled).toBe(false));
    fireEvent.click(pay());
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder()).toMatchObject({ delivery_by: "helpr", delivery_cents: 1500 });
  });

  it("goods from a shop that brings nothing are picked up, with no choice shown", async () => {
    show(<ShopCustomOrderForm request={req()} onDone={() => {}} />);
    expect((await screen.findByTestId("shop-custom-order-pickup")).textContent).toContain("Pickup only");
    expect(screen.queryByTestId("shop-order-delivery")).toBeNull();
    expect(screen.queryByTestId("shop-order-service-address")).toBeNull();
  });
});

describe("the shop's price form", () => {
  it("SHO-328: says where a service is done, and sends it", () => {
    const src = readFileSync(join(process.cwd(), "src/components/shops/ShopCustomQuoteForm.tsx"), "utf8");
    expect(src).toContain('{kind === "service" ? <ShopItemWhere id={id("where")} value={atBuyer}');
    expect(src).toContain("statements: need, readyFrom, atBuyer })");
  });
});

describe("the requests list", () => {
  it("SHO-346, SHO-350: a pill, the deadline on its own line, and the fallen-through order", async () => {
    db.rows = [req({ reopened: true })];
    show(<ShopCustomRequestsList side="buyer" />);
    const card = await screen.findByTestId("shop-custom-request");
    expect(within(card).getByTestId("shop-custom-request-deadline").textContent).toMatch(/until/i);
    expect(within(card).getByTestId("shop-custom-request-reopened").textContent).toContain("You can order it again");
  });

  it("SHO-338: withdrawing after a price says the price goes with it", async () => {
    db.rows = [req()];
    show(<ShopCustomRequestsList side="buyer" />);
    const card = await screen.findByTestId("shop-custom-request");
    expect(within(card).queryByTestId("shop-custom-request-reopened")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Turn down price" }));
    expect(await screen.findByText("You won't be able to order this price. The shop is told. To get a new one, send the shop a new request. This can't be undone.")).toBeTruthy();
  });
});

it("SHO-347: both order pages wait for the custom requests before their first paint", () => {
  const read = (f: string) => readFileSync(join(process.cwd(), "src/components/shops", f), "utf8");
  expect(read("ShopMyOrdersView.tsx")).toContain(") : orders.isLoading || requestsFirstRead || !user ? (");
  expect(read("ShopDashboardView.tsx")).toMatch(/buyerNames\.isLoading\) \|\| requestsFirstRead\)\);/);
});
