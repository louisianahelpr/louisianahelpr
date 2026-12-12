/**
 * Fix queue 12-03 Q3-43 (Declutter): the decided refund's amount (FTU-0819, its repeat FTU-1178), the sell chooser's
 * More ways rows (FTU-1236) with the friend option (FTU-1260), the vehicle form (FTU-1277), and the pickup-day card,
 * porch-day picker, slot picker and meetup panel in Spanish (FTU-0825). FTU-1264 is q3-43-route.test.tsx; FTU-0853,
 * FTU-1195 and FTU-1776 are q3-43-manage.test.tsx.
 *
 * @mutate src/components/declutter/DeclutterProblemSides.tsx |   const line = back > 0 ? t("dpr.dec.refundAmt.buyer", { amount: formatPrice(back) }) : t(words); |   const line = t(words);
 * @mutate src/components/declutter/SellItForMe.tsx | onClick={() => setFriend(true)} | onClick={() => setFriend(false)}
 * @mutate src/components/declutter/DeliverVehicleForm.tsx |           <p className="text-ds-13 text-muted-foreground" data-vehicle-photo-why="">{t("ddv.v.photoWhy")}</p> |
 * @mutate src/components/declutter/DeclutterPorchDay.tsx |   if (near) return capital(t(near === "today" ? "dho.today" : "dho.tomorrow")); |   if (near) return near === "today" ? "Today" : "Tomorrow";
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { OrderProblem } from "@/lib/declutter/handover";

const state = vi.hoisted(() => ({
  problem: null as unknown,
  refunded: null as Map<string, number> | null,
  switches: {} as Record<string, boolean>,
  vehicle: null as unknown,
  meetup: null as unknown,
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
vi.mock("@/lib/declutter/strikes", async (orig) => ({ ...(await orig<object>()), fetchMyListingsHidden: async () => false })); // FTUD-172: the seller-hidden notice read
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchOrderProblem: async () => state.problem,
  fetchPorchDays: async () => [],
}));
vi.mock("@/lib/declutter/refundedCents", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundedCents")>()),
  fetchMyRefundedCents: async () => state.refunded,
}));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: (k: string) => state.switches[k] ?? false,
  useFeatureStatus: (k: string) => ({ on: state.switches[k] ?? false, settled: true }),
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/declutter/ManagerPanelGate", () => ({ ManagerPanelGate: ({ only }: { only: string }) => <p data-test-manager={only}>friend setup</p> }));
vi.mock("@/lib/helprTasks/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/helprTasks/api")>()),
  fetchMyDeliveryStrikes: async () => 0,
  fetchMyVehicle: async () => state.vehicle,
  saveVehicle: async () => undefined,
  uploadVehiclePhoto: async () => "p",
}));
vi.mock("@/lib/declutter/meetup", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/meetup")>()),
  fetchOrderMeetup: async () => state.meetup,
}));

import { DeclutterProblemDecided } from "@/components/declutter/DeclutterProblemSides";
import DeclutterSellChooser from "@/components/declutter/DeclutterSellChooser";
import { VehicleForm } from "@/components/declutter/DeliverVehicleForm";
import { porchDayWords, PorchDayPanel } from "@/components/declutter/DeclutterPorchDay";
import { MeetupPanel } from "@/components/declutter/DeclutterMeetup";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

afterEach(() => { cleanup(); __resetLangForTests(); state.switches = {}; });

function wrap(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MemoryRouter><QueryClientProvider client={qc}>{ui}</QueryClientProvider></MemoryRouter>);
}
const DECIDED: OrderProblem = {
  id: "p1", order_id: "o1", reported_by: "buyer", reason: "not_as_described", note: "Cracked", photos: [], status: "decided",
  decision: "refund_part", decided_at: "2026-12-05T04:26:46Z", other_note: null, other_photos: [], other_added_at: null,
} as unknown as OrderProblem;

describe("FTU-0819 FTU-1178: a decided refund says how much", () => {
  it("FTU-0819 FTU-1178: the buyer's card names the refunded amount, not 'a separate notice'", async () => {
    state.problem = DECIDED;
    state.refunded = new Map([["o1", 1550]]);
    wrap(<DeclutterProblemDecided orderId="o1" side="buyer" />);
    expect(await screen.findByText(/We're refunding you \$15\.50\./)).toBeTruthy();
    expect(document.body.textContent).toContain("5-10 business days");
    expect(document.body.textContent).not.toMatch(/separate notice/);
  });

  it("FTU-0819: before the refund is recorded the old words stay; the seller (no read of it) keeps theirs", async () => {
    state.problem = DECIDED;
    state.refunded = new Map();
    const a = wrap(<DeclutterProblemDecided orderId="o1" side="buyer" />);
    expect(await screen.findByText(/part of the payment\. A separate notice says how much\./)).toBeTruthy();
    a.unmount();
    state.refunded = new Map([["o1", 1550]]);
    wrap(<DeclutterProblemDecided orderId="o1" side="seller" />);
    expect(await screen.findByText(/refunding the buyer part of the payment\./)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\$15\.50/);
  });
});

describe("FTU-1236 FTU-1260: the sell chooser's More ways rows", () => {
  it("FTU-1236: each row says what it is, and the Wanted row says it's for buying", () => {
    state.switches = { declutter_moving_out: true, declutter_wanted: true };
    wrap(<DeclutterSellChooser />);
    const row = (k: string) => document.querySelector(`[data-sell-choice="${k}"]`)!;
    expect(row("move").textContent).toContain("List everything before your move date. Buyers see it as one sale.");
    expect(row("helpr").textContent).toContain("A local Helpr comes over and helps take the photos and write the listings. You set what you pay them.");
    expect(row("wanted").textContent).toContain("Looking to buy instead? Tell sellers near you what you want.");
    expect(document.querySelector('[data-sell-choice="friend"]')).toBeNull();
  });

  it("FTU-1260 FTU-0843: with friend selling on, 'Ask a friend' is a choice in the one Get help selling sheet and opens the friend setup", async () => {
    state.switches = { declutter_manager: true };
    wrap(<DeclutterSellChooser />);
    expect(screen.queryByRole("button", { name: /^Let a friend sell it/ })).toBeNull();
    expect(document.querySelector("[data-test-manager]")).toBeNull();
    fireEvent.click(document.querySelector('[data-sell-choice="helpr"]')!);
    const friend = await screen.findByTestId("get-help-friend");
    expect(friend.textContent).toContain("keep the share you set");
    fireEvent.click(friend);
    expect(document.querySelector('[data-test-manager="setup"]')).not.toBeNull();
  });
});

describe("FTU-1277: the vehicle form says what counts and why the truck photo", () => {
  it("FTU-1277: car, SUV or minivan; pickup truck for large items; a truck counts as a car; who sees the photo", async () => {
    state.vehicle = { has_car: false, has_truck: false, second_person: false, photo_path: null };
    wrap(<VehicleForm userId="u1" />);
    expect(await screen.findByRole("checkbox", { name: "I have a car, SUV or minivan" })).toBeTruthy();
    expect(document.querySelector("[data-vehicle-truck-is-car]")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "I have a pickup truck (for large items)" }));
    const car = screen.getByRole("checkbox", { name: "I have a car, SUV or minivan" });
    expect(car.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(car.getAttribute("aria-describedby")!)?.textContent).toBe("A truck counts as a car.");
    expect(document.querySelector("[data-vehicle-photo-why]")?.textContent).toBe("Large items go only to Helprs with a truck, so we ask for a photo. Only you and Louisiana Helpr's team can see it.");
  });
});

describe("FTU-0825: pickup day, porch day, slot picker and meetup in Spanish", () => {
  it("FTU-0825: porchDayWords says Today / Tomorrow / the date in the member's language", async () => {
    const now = new Date("2026-12-08T18:00:00Z"); // Tue Dec 8 in Louisiana
    expect(porchDayWords("2026-12-08", now)).toBe("Today");
    expect(porchDayWords("2026-12-09", now)).toBe("Tomorrow");
    expect(porchDayWords("2026-12-11", now)).toBe("Fri, Dec 11");
    setLang("es");
    await ensureLangLoaded();
    expect(porchDayWords("2026-12-08", now)).toBe("Hoy");
    expect(porchDayWords("2026-12-09", now)).toBe("Mañana");
    expect(porchDayWords("2026-12-11", now)).toMatch(/^vie/);
  });

  it("FTU-0825: the porch-day picker and the meetup panel read Spanish", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<PorchDayPanel orderId="o1" side="buyer" booking={null} fallback={null} />);
    expect(await screen.findByText("Elija un día de recogida")).toBeTruthy();
    expect(screen.getByText(/Al vendedor no le quedan días de recogida/)).toBeTruthy();
    // With no day left to pick there is nothing to book, so the panel draws no Book button; its words are Spanish.
    expect(screen.queryByRole("button", { name: "Reservar este día" })).toBeNull();
    expect(esDeclPanels["dpk.book"]).toBe("Reservar este día");
    cleanup();
    state.meetup = { spot_name: "Police station", spot_address: "1 Main St", spot_lat: 30, spot_lng: -91, buyer_here_at: null, seller_here_at: null };
    wrap(<MeetupPanel orderId="o1" side="buyer" slotStart={new Date(Date.now() + 10 * 60_000).toISOString()} />);
    expect(await screen.findByRole("button", { name: "Ya llegué" })).toBeTruthy();
    expect(screen.getByText("Abrir en Mapas")).toBeTruthy();
    expect(screen.getByText("El vendedor todavía no ha marcado su llegada.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Open in Maps|I'm here|hasn't checked in|Pick a pickup day|Book this day/);
  });

  it("FTU-0825: every pickup-day, porch-day, slot and meetup line has its own Spanish", () => {
    const keys = Object.keys(enDeclBuy).filter((k) => /^(dpd|dpk|dmt)\./.test(k));
    expect(keys.length).toBeGreaterThan(50);
    for (const k of keys) {
      const es = (esDeclPanels as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enDeclBuy as Record<string, string>)[k]);
    }
  });
});
