/**
 * FTUD-110 / FTUD-111 / FTUD-112 / FTUD-113 (Declutter first-time-user audit 12-11): the delivery fine print is one
 * short line, the ship-to form has an Apt/suite line that reaches ship-rates as street2, each box says its size, the
 * "Under 4 oz" hint no box can meet is gone, and a seller without a printer is told where to print the label.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { PARCEL_PRESETS } from "../../../supabase/functions/_shared/easypostRates";

const h = vi.hoisted(() => ({ rates: [] as unknown[] }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchShipRates: vi.fn(async (_s: string, to: unknown) => { h.rates.push(to); return []; }),
}));
vi.mock("@/lib/declutter/shipOrder", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/shipOrder")>()),
  fetchMyShipLabel: vi.fn(async () => ({ label_url: "https://x.test/l.pdf", label_state: "bought", service: "usps_ground_advantage", ship_by: null,
    packed_at: null, accepted_at: null, delivered_at: null, tracking_status: null, tracking_code: null, order_status: "paid" })),
}));

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
afterEach(() => { cleanup(); h.rates = []; });

describe("FTUD-M1 shipping and delivery copy", () => {
  it("FTUD-110: the no-Helpr fine print is one short sentence in English and Spanish", () => {
    expect(enDeclBuy["dbuy.co.noHelprRefund"]).toBe("If no Helpr takes it in 2 days, what you paid for delivery comes back.");
    expect(esDeclPanels["dbuy.co.noHelprRefund"]).toBe("Si ningún Helpr la toma en 2 días, se le devuelve lo que pagó por la entrega.");
  });

  it("FTUD-111: Apt, suite is its own optional line and is sent as street2", async () => {
    const { ShipToMe } = await import("@/components/declutter/ShipToMe");
    wrap(<ShipToMe sellerId="s1" picked={null} onPick={() => {}} />);
    fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "12 Oak St" } });
    // @mutate src/components/declutter/ShipToMe.tsx | ...(street2.trim() ? { street2: street2.trim() } : {}), | 
    fireEvent.change(screen.getByLabelText("Apt, suite (optional)"), { target: { value: "Apt 4B" } });
    fireEvent.change(screen.getByLabelText("City"), { target: { value: "Lafayette" } });
    fireEvent.change(screen.getByLabelText("ZIP"), { target: { value: "70501" } });
    fireEvent.click(screen.getByRole("button", { name: /prices/i }));
    await waitFor(() => expect(h.rates).toEqual([{ street1: "12 Oak St", street2: "Apt 4B", city: "Lafayette", state: "LA", zip: "70501" }]));
  });

  it("FTUD-112: each box names the sizes ship-rates quotes, and no line asks for under 4 oz", () => {
    const dims = (p: { lengthIn: number; widthIn: number; heightIn: number }, flat = false) =>
      flat ? `${p.lengthIn} × ${p.widthIn} in` : `${p.lengthIn} × ${p.widthIn} × ${p.heightIn} in`;
    const keys = ["envelope", "small_box", "medium_box", "large_box"] as const;
    expect(keys.length).toBeGreaterThan(3);
    for (const k of keys) {
      const want = dims(PARCEL_PRESETS[k], k === "envelope");
      expect(enListingParts[`lp.sh.p.${k}`], k).toContain(want);
      expect(esListingParts[`lp.sh.p.${k}`], k).toContain(want);
    }
    expect(enListingParts["lp.sh.line"]).not.toMatch(/4 oz/);
    expect(esListingParts["lp.sh.line"]).not.toMatch(/4 oz/);
  });

  it("FTUD-113: next to Print label the seller reads where to print without a printer", async () => {
    const { ShipOrderPanel } = await import("@/components/declutter/ShipOrderPanel");
    wrap(<ShipOrderPanel orderId="o1" side="seller" />);
    // @mutate src/components/declutter/ShipOrderPanel.tsx | <p className="w-full text-right text-ds-12 text-muted-foreground" data-no-printer="">{t("ship.noPrinter")}</p> | 
    await waitFor(() => expect(document.querySelector("[data-print-label]")).not.toBeNull());
    expect(document.querySelector("[data-no-printer]")?.textContent).toMatch(/^No printer\? .*library or the post office/);
  });
});
