/**
 * S2-021 (Shops audit 2, the rest): the request form sends an optional "Need it by" date (the server took one; the form
 * always sent null, so "Wanted by" never showed), and the confirmation links to My orders, where the price shows up.
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | sendCustomRequest(shopId, text, needBy \|\| null) | sendCustomRequest(shopId, text, null)
 * SHO-190 (deep audit 12-03): the date is the shared DatePickerField (as the order form), opening on the first day it can
 * be, and the optional date can be cleared.
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | max={bounds.max} openAt={bounds.min} | max={bounds.max}
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | onClick={() => setNeedBy("")} | onClick={() => undefined}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const sent = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
// SHO-342 / SHO-190: the field is the app's DatePickerField. One stand-in for both lanes' checks: an input (a typed
// date, SHO-337) that a tap fills with the first allowed day (the calendar opening on it, SHO-190).
vi.mock("@/components/DatePickerField", () => ({
  DatePickerField: ({ id, value, onChange, placeholder, min, openAt, ...rest }: { id: string; value: string; onChange: (v: string) => void; placeholder: string; min: string; openAt?: string; "aria-invalid"?: boolean }) => (
    <input id={id} data-testid="need-by" data-open-at={openAt ?? ""} data-value={value} value={value} placeholder={placeholder}
      aria-invalid={rest["aria-invalid"]} onClick={() => onChange(min)} onChange={(e) => onChange(e.target.value)} />
  ),
}));
// SHO-420: the form reads the member's Shops strikes; none here.
vi.mock("@/lib/shops/strikes", async (io) => ({ ...(await io<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: async () => [] }));
vi.mock("@/lib/shops/orders", async (io) => ({ ...(await io<typeof import("@/lib/shops/orders")>()), fetchCustomOrders: async () => "full_hold" }));
vi.mock("@/lib/shops/customRequests", async (io) => ({
  ...(await io<typeof import("@/lib/shops/customRequests")>()),
  sendCustomRequest: async (...a: unknown[]) => { sent.calls.push(a); return "r1"; },
}));


import ShopCustomRequestSheet, { wantedDateBounds } from "@/components/shops/ShopCustomRequestSheet";

afterEach(cleanup);

describe("S2-021 the request form", () => {
  it("bounds are tomorrow to 180 days, in Louisiana's day", () => {
    expect(wantedDateBounds(new Date(2026, 10, 12, 23, 30))).toEqual({ min: "2026-11-13", max: "2027-05-11" });
  });
  it("sends the Need-by date and links the confirmation to My orders", async () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ShopCustomRequestSheet shopId="s1" /></QueryClientProvider></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A birthday cake" } });
    const { min } = wantedDateBounds();
    const picker = screen.getByTestId("need-by");
    expect(picker.getAttribute("data-open-at")).toBe(min);
    fireEvent.click(picker);
    fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));
    await waitFor(() => expect(sent.calls).toHaveLength(1));
    expect(sent.calls[0]).toEqual(["s1", "A birthday cake", min]);
    expect((await screen.findByRole("link", { name: "My orders" })).getAttribute("href")).toBe("/shops/orders");
  });
  it("SHO-190: a picked Need-by date can be cleared", async () => {
    sent.calls.length = 0;
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ShopCustomRequestSheet shopId="s1" /></QueryClientProvider></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.click(screen.getByTestId("need-by"));
    fireEvent.click(await screen.findByRole("button", { name: "Clear date" }));
    expect(screen.getByTestId("need-by").getAttribute("data-value")).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));
    await waitFor(() => expect(sent.calls).toHaveLength(1));
    expect(sent.calls[0]).toEqual(["s1", "A cake", null]);
  });
  it("SHO-337: an out-of-range date says why Send is greyed out; Clear date empties it", async () => {
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ShopCustomRequestSheet shopId="s1" /></QueryClientProvider></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.change(screen.getByLabelText("Need it by (optional)"), { target: { value: "2000-01-01" } });
    expect(screen.getByText("Pick a date from tomorrow to 6 months out.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send to the shop" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear date" }));
    expect(screen.queryByText("Pick a date from tomorrow to 6 months out.")).toBeNull();
    expect((screen.getByRole("button", { name: "Send to the shop" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("SHO-337: a sent request refreshes the My orders request list", async () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, "invalidateQueries");
    render(<MemoryRouter><QueryClientProvider client={qc}><ShopCustomRequestSheet shopId="s1" /></QueryClientProvider></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText("What you'd like"), { target: { value: "A cake" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the shop" }));
    await screen.findByRole("link", { name: "My orders" });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["shops", "custom-requests"] });
  });
});
