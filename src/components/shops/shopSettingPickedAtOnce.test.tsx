/**
 * SHO-089 (Shops deep audit 12-03): a shop setting shows the tapped card at once, is busy while it saves (a second
 * tap waits, it is never silently dropped), shows "Saved" only once the refetched value equals the pick, and goes
 * back to the server's card when the save is refused.
 * SHO-086: the ready-tap picker says "Saved" inline (no toast) and its placeholder is the list itself.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const h = vi.hoisted(() => ({ mode: "in_person" as string, resolveSave: null as null | ((v?: unknown) => void), rejectSave: null as null | ((e: unknown) => void) }));
vi.mock("@/lib/shops/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/handover")>()),
  fetchHandoverMode: vi.fn(async () => h.mode),
  setHandoverMode: vi.fn((m: string) => new Promise((res, rej) => {
    h.resolveSave = () => { h.mode = m; res(undefined); };
    h.rejectSave = rej;
  })),
}));
const tap = vi.hoisted(() => ({ value: "from_day_before" as string }));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchReadyTapCancel: vi.fn(async () => tap.value),
  fetchCustomOrders: vi.fn(() => new Promise(() => {})),
  setReadyTapCancel: vi.fn(async (v: string) => { tap.value = v; }),
}));

vi.mock("@/lib/shops/delivery", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/delivery")>()),
  fetchDeliveryOffer: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchMyPickupAddress: vi.fn(() => new Promise(() => {})),
}));

import { MemoryRouter } from "react-router-dom";
import HandoverModePicker from "./ShopHandoverModePicker";
import ShopDeliveryPicker from "./ShopDeliveryPicker";
import CustomOrdersPicker from "./ShopCustomOrdersPicker";
import ReadyTapCancelPicker from "./ShopReadyTapCancelPicker";

function wrap(node: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{node}</QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  h.mode = "in_person";
  toast.error.mockClear();
  toast.success.mockClear();
});

describe("SHO-089: a setting shows the pick at once and says Saved only when it is saved", () => {
  it("the tapped card is picked while saving, the list is busy, and Saved waits for the refetched value", async () => {
    wrap(<HandoverModePicker shopId="s1" />);
    const porch = await screen.findByRole("radio", { name: /Leave it out with a photo/ });
    fireEvent.click(porch);
    await waitFor(() => expect(porch.getAttribute("aria-checked")).toBe("true"));
    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(screen.queryByText("Saved. New orders use it.")).toBeNull();
    h.resolveSave?.();
    expect(await screen.findByText("Saved. New orders use it.")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Leave it out with a photo/ }).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[aria-busy='true']")).toBeNull();
  });

  it("a refused save puts the server's card back and says why", async () => {
    wrap(<HandoverModePicker shopId="s1" />);
    const porch = await screen.findByRole("radio", { name: /Leave it out with a photo/ });
    fireEvent.click(porch);
    await waitFor(() => expect(porch.getAttribute("aria-checked")).toBe("true"));
    h.rejectSave?.(new Error("shop_strikes_blocked"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("radio", { name: /Hand it over in person/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Saved. New orders use it.")).toBeNull();
  });
});

describe("SHO-086: the ready-tap picker", () => {
  it("says Saved inline, never in a toast", async () => {
    wrap(<ReadyTapCancelPicker shopId="s1" />);
    fireEvent.click(await screen.findByRole("radio", { name: /never/i }));
    expect(await screen.findByText("Saved. New orders use it.")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("its placeholder is the list itself under one bone, in a labelled section", () => {
    wrap(<ReadyTapCancelPicker shopId="s1" />);
    const loading = screen.getByTestId("shop-ready-tap-loading");
    expect(loading.querySelectorAll('[role="radio"]').length).toBeGreaterThan(1);
    expect(loading.closest("section")?.getAttribute("aria-labelledby")).toBe("shop-ready-tap-cancel");
  });
});

// SHO-087: the handover, delivery and custom-order placeholders are their real cards under one bone (Q1816), so the
// settings column does not jump when the answers land.
describe("SHO-087: each settings placeholder is its own list", () => {
  it("handover (2 cards), delivery (2 + Helpr 2) and custom orders (2) load as their cards", () => {
    h.mode = "in_person";
    const { unmount } = wrap(<HandoverModePicker shopId="s1" />);
    expect(screen.getByTestId("shop-handover-mode-loading").querySelectorAll('[role="radio"]')).toHaveLength(2);
    unmount();
    const d = wrap(<ShopDeliveryPicker shopId="s1" />);
    expect(screen.getByTestId("shop-delivery-loading").querySelectorAll('[role="radio"]')).toHaveLength(4);
    d.unmount();
    wrap(<CustomOrdersPicker shopId="s1" />);
    expect(screen.getByTestId("shop-custom-orders-loading").querySelectorAll('[role="radio"]').length).toBeGreaterThan(1);
  });
});

// SHO-078: the dashboard's time-left line and the delivery price problems read in Spanish.
describe("SHO-078: Shops owner words in Spanish", () => {
  it("time left to answer and the delivery price problems", async () => {
    const { __resetLangForTests, setLang, ensureLangLoaded } = await import("@/lib/i18n/language");
    const { timeLeftText } = await vi.importActual<typeof import("@/lib/shops/orders")>("@/lib/shops/orders");
    const { deliveryFeeProblem } = await vi.importActual<typeof import("@/lib/shops/delivery")>("@/lib/shops/delivery");
    const now = Date.parse("2026-10-19T10:00:00Z");
    expect(timeLeftText("2026-10-19T15:01:00Z", now)).toBe("5 h 1 min left to answer");
    expect(deliveryFeeProblem(250)).toBe("Use whole dollars.");
    setLang("es");
    await ensureLangLoaded();
    try {
      expect(timeLeftText("2026-10-19T15:01:00Z", now)).toBe("Le quedan 5 h 1 min para responder");
      expect(timeLeftText("2026-10-19T10:09:30Z", now)).toBe("Le quedan 9 min para responder");
      expect(deliveryFeeProblem(250)).toBe("Use dólares enteros.");
      expect(deliveryFeeProblem(20_000)).toBe("Hágalo gratis, o de $5 a $150.");
    } finally {
      __resetLangForTests();
    }
  });
});
