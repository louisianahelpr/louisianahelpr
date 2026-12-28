/**
 * DSE-15 review (2026-12-28): a price typed one key at a time. A box that rewrote itself at each key dropped the point, so
 * 12.50 became 1250 in the box and $125 or $1,250 on the button: Raise the pay, a quote, and a seller's delivery price.
 * Each box here is typed into the way a person does, with a point and with a comma, and never by setting the whole value.
 *
 * @mutate src/components/declutter/DeliveryRaisePanel.tsx | setDollars(wholeDollarsBox(e.target.value, 3)) | setDollars(e.target.value.replace(/\D/g, "").slice(0, 3))
 * @mutate src/components/quotes/QuotePriceStepper.tsx | onChange(wholeDollarsBox(e.target.value, 5)) | onChange(e.target.value.replace(/\D/g, "").slice(0, 5))
 * @mutate src/components/declutter/SellerDeliverySettings.tsx | setRate(wholeDollarsBox(e.target.value, 3)) | setRate(e.target.value.replace(/\D/g, "").slice(0, 3))
 * @mutate src/components/declutter/SellerDeliverySettings.tsx | setFreeOver(wholeDollarsBox(e.target.value, 5)) | setFreeOver(e.target.value.replace(/\D/g, "").slice(0, 5))
 * @mutate src/components/ui/currency-input.tsx |   if (value.includes(",")) return plainAmount(value) ?? ""; |   if (value.includes(",") && plainAmount(value)) return plainAmount(value)!;
 * @mutate src/lib/rentals/listingDraft.ts |     sale_price_cents: typedCents(d.price) as number, |     sale_price_cents: typedCents(d.price.replace(/,/g, "")) as number,
 */
import { useState } from "react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { trackedFiles } from "@/test/helpers/trackedFiles";
import { cleanAmount, typedCents, wholeDollarsBox, wholeDollarsTyped } from "@/lib/moneyInput";
import type { MySellerDelivery } from "@/lib/declutter/sellerDelivery";
import type { SaleListingFields } from "@/lib/rentals/listings";

const state = vi.hoisted(() => ({ started: [] as unknown[][], saves: [] as unknown[][], sale: [] as unknown[], mine: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/useFeature", async (orig) => ({
  ...(await orig<object>()),
  useFeature: (key: string) => key === "declutter_seller_delivery",
  useFeatureStatus: () => ({ on: false, settled: true, lastAnswer: null }),
}));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeKnown: () => true }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async () => undefined }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({
  fetchDeliveryRaiseStatus: async () => ({ order_id: "o1", task_status: "open", open_until: null, delivery_cents: 2000, raised_cents: 0, can_raise: true, room_cents: 15000, raises: [] }),
  startDeliveryRaise: async (...a: unknown[]) => { state.started.push(a); return { page: { kind: "hosted" as const, url: "https://checkout.stripe.test/raise" }, paid: false }; },
}));
vi.mock("@/components/declutter/DeclutterPickupTimes", () => ({ PickupTimesEditor: () => null }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({
  ...(await orig<object>()),
  fetchMySellerDelivery: async () => state.mine,
  saveDeliverySchedule: async () => state.mine,
  saveSellerDelivery: async (...a: unknown[]) => { state.saves.push(a); return { ...(state.mine as object), enabled: a[0] }; },
}));
vi.mock("@/lib/rentals/listings", async (orig) => ({
  ...(await orig<object>()),
  saveSaleListing: async (_id: unknown, _p: unknown, f: unknown) => { state.sale.push(f); return "l1"; },
}));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig<object>()), useNavigate: () => () => undefined }));

import { DeliveryRaisePanel } from "@/components/declutter/DeliveryRaisePanel";
import { SellerDeliveryCard } from "@/components/declutter/SellerDeliverySettings";
import { SELLER_DELIVERY_RULES } from "@/lib/declutter/sellerDelivery";
import { QuotePriceStepper } from "@/components/quotes/QuotePriceStepper";
import { CurrencyInput } from "@/components/ui/currency-input";
import { SaleEditorForm } from "@/components/rentals/listings/SaleListingEditor";
import { enHomes } from "@/lib/i18n/enHomes";

/** One key at a time: each key is added to what the box shows now, as a keyboard does. */
function typeKeys(box: HTMLElement, keys: string) {
  const input = box as HTMLInputElement;
  fireEvent.focus(input);
  for (const k of keys) fireEvent.change(input, { target: { value: input.value + k } });
}
const inClient = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider>);

beforeEach(() => {
  state.started = []; state.saves = []; state.sale = [];
  state.mine = { enabled: false, rate_cents: null, free_over_cents: null, radius_miles: 10, windows: [], days_off: [], items_off: [], rules: SELLER_DELIVERY_RULES } satisfies MySellerDelivery;
});

describe("a price typed one key at a time", () => {
  it.each([["5.50", 500], ["5,50", 500], ["12.50", 1200], ["12,50", 1200], ["25", 2500]])("Raise the pay: %s sends %i cents", async (keys, cents) => {
    inClient(<DeliveryRaisePanel orderId="o1" />);
    fireEvent.click(await screen.findByRole("button", { name: "No Helpr yet? Offer more pay" }));
    const box = await screen.findByLabelText("Add to the pay");
    typeKeys(box, keys);
    expect(screen.getByText("Added to the Helpr's pay (they get all of it)").nextSibling?.textContent).toBe(`$${cents / 100}`);
    fireEvent.blur(box);
    expect(box).toHaveValue(String(cents / 100));
    fireEvent.click(screen.getByRole("button", { name: "Raise the pay" }));
    await waitFor(() => expect(state.started.map((a) => a[1])).toEqual([cents]));
  });

  it.each([["45.50", "45"], ["45,50", "45"], ["1,250", "1250"], ["1250", "1250"], ["1,250.75", "1250"]])("a quote: %s is $%s", (keys, dollars) => {
    let kept = "";
    function Form() { const [v, setV] = useState(""); kept = v; return <QuotePriceStepper value={v} onChange={setV} min={10} max={5000} />; }
    inClient(<Form />);
    const box = screen.getByLabelText("Your price in whole dollars");
    typeKeys(box, keys);
    expect(wholeDollarsTyped(kept)).toBe(dollars);
    fireEvent.blur(box);
    expect(box).toHaveValue(dollars);
  });

  it.each([["12.50", "60.25", 1200, 6000], ["12,50", "60,25", 1200, 6000]])("a seller's delivery price: %s, free over %s", async (rate, over, rateCents, overCents) => {
    inClient(<SellerDeliveryCard />);
    fireEvent.click(await screen.findByRole("button", { name: /I can deliver/ }));
    fireEvent.click(await screen.findByRole("switch", { name: "Offer delivery to buyers" }));
    typeKeys(document.getElementById("sd-rate")!, rate);
    fireEvent.click(document.getElementById("sd-free-over-on")!);
    typeKeys(document.getElementById("sd-free-over")!, over);
    fireEvent.click(screen.getByRole("button", { name: "Save delivery" }));
    await waitFor(() => expect(state.saves).toEqual([[true, rateCents, 10, overCents]]));
  });

  it.each([["12.50", 12.5], ["12,50", 12.5], ["1,250", 1250], ["1,250.75", 1250.75], ["0,125", undefined]])("the job price field: %s is %s", (keys, dollars) => {
    let last: number | undefined;
    function Form() { const [v, setV] = useState<number | undefined>(undefined); last = v; return <CurrencyInput aria-label="price" value={v} onChange={setV} />; }
    render(<Form />);
    typeKeys(screen.getByLabelText("price"), keys);
    expect(last).toBe(dollars);
  });

  const sale = (keys: string) => {
    inClient(<SaleEditorForm listing={null} propertyId="p1" uid="u1" />);
    fireEvent.change(screen.getByLabelText("Headline"), { target: { value: "Brick home near the park" } });
    typeKeys(screen.getByPlaceholderText("245,000"), keys);
    fireEvent.submit(document.querySelector("form")!);
  };
  it.each([["250000,50", 25_000_050], ["250000.50", 25_000_050], ["245,000", 24_500_000]])("a home's price: %s is %i cents", async (keys, cents) => {
    sale(keys);
    await waitFor(() => expect(state.sale.map((f) => (f as SaleListingFields).sale_price_cents)).toEqual([cents]));
  });
  // HOM-07: it was saved as a price of 0. Now nothing is sent and the box says why.
  it("a home's price that can't be read is asked again, never saved as 0", async () => {
    sale("0,125");
    expect(await screen.findByText(enHomes["hm.le.bad.money"])).toBeTruthy();
    expect(state.sale).toEqual([]);
  });

  it("every other price box keeps the separator at each key (sell, manage, Wanted, lowest price)", () => {
    const keys = (keep: (v: string) => string, typed: string) => [...typed].reduce((v, k) => keep(v + k), "");
    for (const [typed, cents] of [["12.50", 1250], ["12,50", 1250], ["1,250", 125_000], ["1,250.75", 125_075]] as const) {
      expect(typedCents(keys(cleanAmount, typed)), typed).toBe(cents);
      expect(wholeDollarsTyped(keys((v) => wholeDollarsBox(v, 5), typed)), typed).toBe(String(Math.trunc(cents / 100)));
    }
    // The boxes themselves: whatever a key handler keeps is one of the two keepers, never a reading of it.
    const files = trackedFiles("src").filter((f: string) => /\.tsx$/.test(f) && !/\.test\./.test(f));
    const uses = (re: RegExp) => files.filter((f) => re.test(readFileSync(f, "utf8")));
    expect(uses(/(?:cleanAmount|wholeDollarsBox)\(e\.target\.value/).length).toBeGreaterThan(7);
    expect(uses(/onChange=\{[^\n]*(?:wholeDollarsTyped|plainAmount|typedCents)\(e\.target\.value/)).toEqual([]);
  });
});
