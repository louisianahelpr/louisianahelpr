/**
 * Audit 12-03 Shops, Medium/Low lane 02 (12-15): the Shop settings pickers. One case per finding.
 * Red before: each @mutate below puts that line back as it was on origin/main 8f25f17911 (or plants the old defect),
 * measured by running this file.
 *
 * SHO-080: three ready-tap choices where two do the same thing (Mark ready is offered only from the day before).
 * @mutate src/components/shops/ShopReadyTapCancelPicker.tsx |   const options = PICKABLE_READY_TAP_CANCELS.map( |   const options = (["ends_at_tap", ...PICKABLE_READY_TAP_CANCELS] as ReadyTapCancel[]).map(
 * SHO-086 / SHO-087: fixed-height bones (h-20 / h-24) under lists two to four times taller.
 * @mutate src/components/shops/ShopReadyTapCancelPicker.tsx |         <SettingListBone><RadioCardList label={t("shb.set.tapTitle")} options={options} value="" onChange={() => {}} /></SettingListBone> |         <div className="h-20" data-setting-loading="" />
 * @mutate src/components/shops/ShopHandoverModePicker.tsx |         <SettingListBone><RadioCardList label={t("shb.set.howTitle")} options={options} value="" onChange={() => {}} /></SettingListBone> |         <div className="h-24" data-setting-loading="" />
 * SHO-088: a Helpr-delivery save re-seeded "I deliver" and the typed price and miles from the server.
 * @mutate src/components/shops/ShopDeliveryPicker.tsx |     if (!touched.current.delivers) setDelivers(offer.data.delivers); |     setDelivers(offer.data.delivers);
 * SHO-089: the old card stayed picked until the refetch landed, while "Saved" already showed.
 * @mutate src/components/shops/ShopCancelPolicyPicker.tsx |             value={pick.shown} |             value={policy.data ?? ""}
 * @mutate src/components/shops/ShopCancelPolicyPicker.tsx |       <ShopSettingSaved show={save.isSuccess && pick.landed} /> |       <ShopSettingSaved show={save.isSuccess} />
 * SHO-082: "Offer it" with no pickup address sent a call that could only be refused, with no link.
 * @mutate src/components/shops/ShopDeliveryPicker.tsx |     if (on && pickup.isSuccess && pickup.data === null) { setHelprNote("no_address"); return; } |
 * SHO-093: Helpr delivery on, address not on the map: the owner was not told and buyers were offered it.
 * @mutate src/components/shops/ShopDeliveryPicker.tsx |             {waitingForMap && ( |             {false && (
 * @mutate src/lib/shops/delivery.ts |   return offer.helpr_delivery ? { ...offer, helpr_ready: await fetchHelprDeliveryReady(shopId) } : offer; |   return offer;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const db = vi.hoisted(() => ({ ready: true as boolean, helpr: true as boolean, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { delivers: false, delivery_fee_cents: 0, delivery_radius_miles: 10, helpr_delivery: db.helpr }, error: null }) }) }) }),
    rpc: (...a: unknown[]) => db.rpc(...a),
  },
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const orders = vi.hoisted(() => ({ fetchReadyTapCancel: vi.fn(), setReadyTapCancel: vi.fn(), fetchCancelPolicy: vi.fn(), setCancelPolicy: vi.fn() }));
vi.mock("@/lib/shops/orders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/orders")>()), ...orders }));
const handover = vi.hoisted(() => ({ fetchHandoverMode: vi.fn(), setHandoverMode: vi.fn() }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), ...handover }));
const pickup = vi.hoisted(() => ({ fetchMyPickupAddress: vi.fn() }));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), ...pickup }));

import ReadyTapCancelPicker from "@/components/shops/ShopReadyTapCancelPicker";
import HandoverModePicker from "@/components/shops/ShopHandoverModePicker";
import CancelPolicyPicker from "@/components/shops/ShopCancelPolicyPicker";
import ShopDeliveryPicker from "@/components/shops/ShopDeliveryPicker";
import * as deliveryLib from "@/lib/shops/delivery";

const wrap = (n: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{n}</MemoryRouter></QueryClientProvider>,
);
const ADDRESS = { line1: "705 W University Ave", line2: null, city: "Lafayette", state: "LA", postal_code: "70506" };

beforeEach(() => {
  vi.clearAllMocks();
  db.rpc.mockImplementation(async (name: string) => (name === "shops_helpr_delivery_ready" ? { data: db.ready, error: null } : { data: true, error: null }));
  db.ready = true;
  db.helpr = true;
  pickup.fetchMyPickupAddress.mockResolvedValue(ADDRESS);
});
afterEach(() => { vi.restoreAllMocks(); });

describe("SHO-080 / SHO-086: the ready-tap choice", () => {
  it("offers only the two choices that differ; a shop on ends_at_tap sees the day-before one picked", async () => {
    orders.fetchReadyTapCancel.mockResolvedValue("ends_at_tap");
    wrap(<ReadyTapCancelPicker shopId="s1" />);
    const group = await screen.findByRole("radiogroup", { name: "If you mark an order ready early" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0].textContent).toMatch(/^Marking it ready counts from the day before/);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).not.toMatch(/Marking it ready ends the refund time/);
    // A <section> named by its heading, like every shop setting.
    expect(screen.getByRole("region", { name: "If you mark an order ready early" })).toBeTruthy();
  });

  it("saves inline (no toast) once the server holds the new choice", async () => {
    let saved = "from_day_before";
    orders.fetchReadyTapCancel.mockImplementation(async () => saved);
    orders.setReadyTapCancel.mockImplementation(async (c: string) => { saved = c; return c; });
    wrap(<ReadyTapCancelPicker shopId="s1" />);
    fireEvent.click(await screen.findByRole("radio", { name: /never ends the refund time early/ }));
    expect(await screen.findByText("Saved. New orders use it.")).toBeTruthy();
  });
});

describe("SHO-087 / SHO-086: each setting's placeholder is its own list", () => {
  for (const [name, mount, stall] of [
    ["ready tap", () => wrap(<ReadyTapCancelPicker shopId="s1" />), () => orders.fetchReadyTapCancel.mockReturnValue(new Promise(() => undefined))],
    ["handover", () => wrap(<HandoverModePicker shopId="s1" />), () => handover.fetchHandoverMode.mockReturnValue(new Promise(() => undefined))],
  ] as const) {
    it(name, () => {
      stall();
      mount();
      const bone = document.querySelector("[data-setting-loading]");
      expect(bone).toBeTruthy();
      expect(bone!.querySelectorAll('[role="radio"]').length).toBeGreaterThan(1);
      expect(bone!.className).not.toMatch(/\bh-(20|24)\b/);
    });
  }
});

describe("SHO-089: a tapped card shows at once and Saved waits for the server", () => {
  it("the picked card is checked while the save runs, the list is busy, and Saved only once the server agrees", async () => {
    let saved = "until_accept";
    let finish: () => void = () => undefined;
    // The read after the save is held until `land`, so "Saved" must not show while the server's answer is still old.
    let land: () => void = () => undefined;
    let hold = false;
    orders.fetchCancelPolicy.mockImplementation(() => (hold ? new Promise((res) => { land = () => res(saved); }) : Promise.resolve(saved)));
    orders.setCancelPolicy.mockImplementation((p: string) => new Promise((res) => { finish = () => { saved = p; res(p); }; }));
    wrap(<CancelPolicyPicker shopId="s1" />);
    const pickIt = await screen.findByRole("radio", { name: /Refund until the ready date/ });
    fireEvent.click(pickIt);
    expect(pickIt.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radiogroup", { name: "Cancel rule" }).parentElement?.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText("Saved. New orders use it.")).toBeNull();
    await waitFor(() => expect(orders.setCancelPolicy).toHaveBeenCalledWith("until_handover"));
    hold = true;
    finish();
    await waitFor(() => expect(orders.fetchCancelPolicy).toHaveBeenCalledTimes(2));
    expect(document.querySelector("[data-shop-setting-saved]")?.textContent).toBe("");
    land();
    await waitFor(() => expect(document.querySelector("[data-shop-setting-saved]")?.textContent).toBe("Saved. New orders use it."));
  });
});

describe("SHO-088 / SHO-082 / SHO-093: delivery and Helpr delivery", () => {
  it("SHO-088: turning Helpr delivery off keeps a picked 'I deliver' and the typed price and miles", async () => {
    vi.spyOn(deliveryLib, "setHelprDelivery").mockImplementation(async (on: boolean) => { db.helpr = on; return on as never; });
    wrap(<ShopDeliveryPicker shopId="s1" />);
    fireEvent.click(await screen.findByRole("radio", { name: /I deliver/ }));
    fireEvent.change(screen.getByLabelText("Delivery price ($)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Up to (miles)"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("radio", { name: /Don't offer/ }));
    await waitFor(() => expect(deliveryLib.setHelprDelivery).toHaveBeenCalledWith(false));
    // The save invalidates the offer, which comes back as a new object: the typed values must survive it.
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.getByRole("radio", { name: /I deliver/ }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("Delivery price ($)") as HTMLInputElement).value).toBe("10");
    expect((screen.getByLabelText("Up to (miles)") as HTMLInputElement).value).toBe("15");
  });

  it("SHO-082: with no pickup address, Offer it says where to add one and sends nothing", async () => {
    pickup.fetchMyPickupAddress.mockResolvedValue(null);
    const set = vi.spyOn(deliveryLib, "setHelprDelivery").mockResolvedValue(true as never);
    vi.spyOn(deliveryLib, "fetchDeliveryOffer").mockResolvedValue({ delivers: false, fee_cents: 0, radius_miles: 10, helpr_delivery: false });
    wrap(<ShopDeliveryPicker shopId="s1" />);
    await waitFor(() => expect(pickup.fetchMyPickupAddress).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(await screen.findByRole("radio", { name: /Offer it/ }));
    const note = await screen.findByTestId("shop-helpr-address-note");
    expect(note.textContent).toMatch(/^Add your pickup address first/);
    expect(within(note).getByRole("link", { name: "Pickup address" }).getAttribute("href")).toBe("/shops/mine#pickup");
    expect(set).not.toHaveBeenCalled();
  });

  it("SHO-093: Helpr on but the address not on the map: the owner is told, and the offer says not ready", async () => {
    db.ready = false;
    wrap(<ShopDeliveryPicker shopId="s1" />);
    expect((await screen.findByTestId("shop-helpr-waiting-map")).textContent).toMatch(/^Buyers can't pick Helpr delivery until your pickup address is found on the map/);
    const offer = await deliveryLib.fetchDeliveryOffer("s1");
    expect(offer.helpr_ready).toBe(false);
    expect(db.rpc).toHaveBeenCalledWith("shops_helpr_delivery_ready", { p_shop_id: "s1" });
  });
});
