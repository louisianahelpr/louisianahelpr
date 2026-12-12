/**
 * Fix queue 12-03, packet Q3-38 (Declutter: the sold email, Set up selling's times, the Deliver explainer).
 *
 *   FTU-0572 (+ repeats FTU-0814, FTU-1198): "You sold" said "Hand it over as planned; you get paid after the handover"
 *     with no time, no way, no next step, no 24 hours and no payout-setup line, and opened the top of Selling. It now
 *     words the next step by declutter_orders.handover, names a booked pickup or meetup slot, says the 24 hours
 *     (declutter_sale_final, 20261026155251), asks for payout setup when there is no ready account, and opens the sale.
 *     FTU-0814's card line (dsl.youGetAfter) says the 24 hours too.
 *   FTU-0988: the Deliver explainer says the pay is the same at any distance (it was "miles are seller to buyer" while
 *     miles set the pay; flat since 2026-12-11), that the drive to the pickup is unpaid, and
 *     that location is needed for the photo checks.
 *   V-238: Set up selling with saved times shows them (read only, with Change), so "where and when" is both answered.
 *     Review: no hard-coded English heading over it (it had no Spanish and said the same thing twice).
 *   FTU-0814 (review): the seller's "Buyer paid" bell notice (declutter_mark_order_paid, newest restated in
 *     20261207234000) says the 24 hours too, in English and Spanish. Backend proof:
 *     src/test/pglite/q338PaidNotice24Hours.pglite.mjs (3x replay, RED with NEW_MIGRATION=skip).
 *   V-239: the times picker shows the hours before a day is picked; the first day picked takes them.
 *   V-236: Set up selling shows the price drops a first-timer gets as a switch in normal text (off since FTUD-85, as SELLER_DEFAULTS),
 *     and what the switch says is what is saved; the fine print no longer carries the drops.
 *   FTU-1734: payout_payee_wait_seen's reminder (English fixed by DEC-290, 20261203231748: "You › Money") had no Spanish
 *     shapes, so a Spanish member got it in English. Every title and message it can write now reads in Spanish.
 *
 * Stripe is LIVE on prod: the edge part runs the REAL stripe-webhook source through the edge harness with Stripe and
 * Supabase doubled, so nothing reaches either.
 *
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |     return when ? `${what}: ${when}.${photo}` : "Open the sale to see how and when they'll pick it up."; |     return "Open the sale to see how and when they'll pick it up.";
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |         next?.needsPayoutSetup ? " Set up payouts now so we can send it." : ""}`, |         ""}`,
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |     const upcoming = Number.isFinite(startMs) && startMs > Date.now(); |     const upcoming = Number.isFinite(startMs);
 * @mutate supabase/functions/_shared/declutterSellerEmail.ts |   if (h === "ship") return "Ship it as shown in the sale."; |   if (h === "ship") return "Open the sale to see the next step.";
 * @mutate src/components/declutter/SellerSetup.tsx | {!needs.times && savedWindows.length > 0 && ( | {false && (
 * @mutate src/components/declutter/DeclutterPickupTimes.tsx |       const range = ws[0] ? { starts: ws[0].starts, ends: ws[0].ends } : firstRange; |       const range = ws[0] ? { starts: ws[0].starts, ends: ws[0].ends } : DEFAULT_RANGE;
 * @mutate src/components/declutter/DeclutterPickupTimes.tsx |           <RangeRow idBase="pw-first" w={firstRange} onChange={setFirstRange} /> |
 * @mutate src/lib/i18n/enDeclSell.ts | "ddv.payFlat": "The pay is the same for a short trip or a long one. | "ddv.payFlat": "The pay depends on the trip.
 * @mutate supabase/migrations/20261211210100_q5_16_declutter_admin_links_free_count_late_pay_notice.sql | %sYou''re paid 24 hours after the handover.%s' | %sYou get paid after the handover.%s'
 * @mutate supabase/functions/_shared/noticeEs.ts | 'El comprador pagó {amount} por "{q}". Le pagamos 24 horas después de la entrega.' | 'The buyer paid {amount} for "{q}". You\'re paid 24 hours after the handover.'
 * @mutate src/components/declutter/SellerSetup.tsx | data-setup-saved-times="">\n | data-setup-saved-times="">\n            <h2>When buyers can come</h2>\n
 * @mutate src/components/declutter/SellerSetup.tsx | await saveSellerSetup({ userId, needs, address, area, locate: place.locate, windows: times, savedWindows, qc, drops, handovers: [way] }); | await saveSellerSetup({ userId, needs, address, area, locate: place.locate, windows: times, savedWindows, qc, drops });
 * @mutate src/components/declutter/SellerSetup.tsx | await saveSellerSetup({ userId, needs, address, area, locate: place.locate, windows: times, savedWindows, qc, drops, handovers: [way] }); | await saveSellerSetup({ userId, needs, address, area, locate: place.locate, windows: times, savedWindows, qc, handovers: [way] });
 * @mutate src/lib/declutter/sellerSetupSave.ts | handovers: handovers ?? SELLER_DEFAULTS.handovers, | handovers: SELLER_DEFAULTS.handovers,
 * @mutate src/components/declutter/SellerSetupWays.tsx | w.way !== "seller_delivery" \|\| sellerDeliveryOpen | true
 * @mutate src/components/declutter/SellerSetup.tsx | !delivery.data?.enabled \|\| delivery.data.rate_cents == null \|\| delivery.data.windows.length === 0 | false
 * @mutate src/components/declutter/DeclutterBunchListStep.tsx | {sellerDeliveryOpen && savedWays.includes("seller_delivery") && <SellDeliveryOffNotice ticked />} | {null}
 * @mutate src/components/sections/GuestIntroLines.tsx | declutter: "Buy now or make an offer. Pay in the app, then pick it up or meet up.", | declutter: "Buy now or make an offer.",
 * @mutate src/components/sections/GuestIntroLines.tsx | jobsDesk: "Neighbors post these jobs. Each price is what the job pays, through Helpr.", | jobsDesk: "Each price is what the job pays.",
 * @mutate src/components/declutter/SellerSetup.tsx | tr(way === "porch" ? "dsu.address" : "dsu.addressYours")}</label> | tr("dsu.address")}</label>
 * @mutate src/components/declutter/SellerSetup.tsx | ariaLabel={tr(way === "porch" ? "dsu.address" : "dsu.addressYours")} | ariaLabel={tr("dsu.address")}
 * @mutate src/lib/declutter/sellerSetupSave.ts | drops: drops ?? SELLER_DEFAULTS.drops, | drops: SELLER_DEFAULTS.drops,
 * @mutate supabase/functions/_shared/noticeEs.ts |   ["Your payout account needs help", "Su cuenta de pagos necesita ayuda"],\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { loadEdgeFunction } from "../edge/harness";
import { setEnv, resetEnv } from "../edge/mocks/deno-runtime";
import { scenario, resetSupabaseMock } from "../edge/mocks/supabase";
import { resetSharedMocks } from "../edge/mocks/shared";
import { resetStripeMock, stripeMock } from "../edge/mocks/stripe";
import { emailRenders, queuedEmails, resetEmailMocks } from "../edge/mocks/email";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeliverId } from "@/lib/i18n/enDeliverId";
import { esDeliverId } from "@/lib/i18n/esDeliverId";
import type { PickupWindow } from "@/lib/declutter/api";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const state = vi.hoisted(() => ({
  places: [] as unknown[],
  row: null as unknown,
  windows: [] as unknown[],
}));
const savePickup = vi.hoisted(() => vi.fn(async (_w: unknown) => undefined));
const saveDefaults = vi.hoisted(() => vi.fn(async (_u: string, _d: unknown) => undefined));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "missing-token" }));
const flags = vi.hoisted(() => ({ sellerDelivery: true, delivery: { enabled: false, rate_cents: null as number | null, free_over_cents: null, radius_miles: 10, windows: [], days_off: [], items_off: [] } as Record<string, unknown> }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => (k === "declutter_seller_delivery" ? flags.sellerDelivery : true), useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({ ...(await orig<object>()), fetchMySellerDelivery: async () => flags.delivery }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false }) }));
vi.mock("@/components/AppPage", () => ({ default: ({ title, children }: { title: string; children: React.ReactNode }) => (<main><h1>{title}</h1>{children}</main>) }));
vi.mock("@/lib/declutter/lastSetup", () => ({ fetchLastSetup: async () => null }));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({ ...(await orig<object>()), fetchMyPorchPlaces: async () => state.places }));
vi.mock("@/lib/declutter/sellerDefaults", async (orig) => ({ ...(await orig<object>()), fetchSellerDefaults: async () => state.row, saveSellerDefaults: saveDefaults }));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<object>()), fetchMyPickupWindows: async () => state.windows, setPickupWindows: savePickup }));

import { SellerSetupGate } from "@/components/declutter/SellerSetup";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { PickupTimesEditor } from "@/components/declutter/DeclutterPickupTimes";
import { BunchListStep } from "@/components/declutter/DeclutterBunchListStep";
import { GuestIntroLines, GUEST_INTRO_EN } from "@/components/sections/GuestIntroLines";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { blankItem } from "@/lib/declutter/bunch";

const BUYER = "0000003e-0000-4000-8000-000000000001";
const SELLER = "0000003e-0000-4000-8000-000000000002";
const ORDER = "0000003e-0000-4000-8000-0000000000aa";

type Rendered = { type: { name: string }; props: Record<string, string> };
const soldRender = () => (emailRenders as Rendered[]).find((e) => /^(You sold|Vendió) /.test(e.props.title));

async function pay(order: Record<string, unknown>, seller: Record<string, unknown> = {}) {
  setEnv({
    SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon-key", SUPABASE_SERVICE_ROLE_KEY: "service-key",
    STRIPE_SECRET_KEY: "sk_live_q338", STRIPE_TEST_SECRET_KEY: "sk_test_q338", STRIPE_WEBHOOK_SECRET: "whsec_live",
  });
  const fn = await loadEdgeFunction("stripe-webhook");
  stripeMock.webhooks.constructEventAsync.mockResolvedValue({
    id: "evt_q338", type: "checkout.session.completed", livemode: true, created: 1_760_000_000,
    data: { object: {
      id: "cs_live_q338", mode: "payment", payment_status: "paid", payment_intent: "pi_q338", amount_total: 4600,
      client_reference_id: ORDER,
      metadata: { kind: "declutter_order", order_id: ORDER, buyer_id: BUYER, payer_id: BUYER, seller_id: SELLER },
    } },
  });
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: "pi_q338", latest_charge: { created: 1_760_000_000, balance_transaction: { fee: 163 } } });
  scenario.rpc.declutter_mark_order_paid = { result: "paid" };
  scenario.rpc.declutter_order_items_named = '"Lamp"';
  scenario.reads.profiles = {
    rows: [{ email: "buyer@test.dev", user_id: BUYER }],
    eqOverrides: [{ column: "user_id", value: SELLER, result: { rows: [{ email: "seller@test.dev", user_id: SELLER, full_name: "Sam Seller", language: null, ...seller }] } }],
  };
  scenario.reads.declutter_orders = { rows: [{ buyer_id: BUYER, seller_id: SELLER, items_cents: 2400, ...order }] };
  const res = await fn.fetch(fn.request({ rawBody: "{}", headers: { "stripe-signature": "t=1,v1=x" } }));
  expect(res.status).toBe(200);
  return soldRender();
}

const READY = { stripe_account_id: "acct_ready", stripe_payouts_enabled: true };

describe("Q3-38 edge: the seller's \"You sold\" email", () => {
  // The Dec 5 slots below are ahead of this clock; only Date is faked, so the webhook's own awaits run as usual.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
    resetSupabaseMock(); resetSharedMocks(); resetStripeMock(); resetEmailMocks();
  });
  afterEach(() => { vi.useRealTimers(); resetEnv(); });

  it("FTU-0572 review: a pickup time that has already passed is not named; the email says to open the sale", async () => {
    // Paid late on Sun Dec 6: the Sat Dec 5 slot was not booked (declutter_mark_order_paid needs pickup_slot_start > now()).
    vi.setSystemTime(new Date("2026-12-06T18:00:00Z"));
    const en = (await pay({ handover: "porch", pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" }, READY))?.props.message ?? "";
    expect(en).toMatch(/The buyer has paid\. Open the sale to see how and when they'll pick it up\. You're paid 24 hours/);
    expect(en).not.toMatch(/Pickup:|Dec 5|Central/);
    resetEmailMocks();
    const es = (await pay({ handover: "meetup", pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" }, { ...READY, language: "es" }))?.props.message ?? "";
    expect(es).toMatch(/El comprador ya pagó\. Abra la venta para ver cómo y cuándo lo van a recoger\. Le pagamos 24 horas/);
    expect(es).not.toMatch(/Encuentro:|hora del centro/);
  });

  it("FTU-0572 FTU-1198 FTU-0814: a porch pickup names the booked time, the 24 hours, and opens the sale", async () => {
    // Sat Dec 5 2026, 9-11 AM Central (CST, UTC-6).
    const r = await pay({ handover: "porch", pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" }, READY);
    expect(r?.props.message).toBe(
      'You sold "Lamp" for $24.00. The buyer has paid. Pickup: Sat, Dec 5 from 9:00 AM to 11:00 AM Central. Once it\'s out, post a photo of it from the sale. That photo is how you get paid. You\'re paid 24 hours after the handover if the buyer reports no problem.',
    );
    expect(r?.props.message).not.toMatch(/as planned/);
    expect(r?.props.actionUrl).toMatch(new RegExp(`/declutter\\?tab=selling&order=${ORDER}$`));
    expect(r?.props.actionLabel).toBe("See the sale");
  });

  it("FTU-0572: a meetup says Meetup; no booked time says to open the sale; ship and delivery get their own next step", async () => {
    expect((await pay({ handover: "meetup", pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" }, READY))?.props.message)
      .toMatch(/The buyer has paid\. Meetup: Sat, Dec 5 from 9:00 AM to 11:00 AM Central\. /);
    resetEmailMocks();
    expect((await pay({ handover: "pickup_home", pickup_slot_start: null }, READY))?.props.message)
      .toMatch(/The buyer has paid\. Open the sale to see how and when they'll pick it up\. You're paid 24 hours/);
    resetEmailMocks();
    expect((await pay({ handover: "ship" }, READY))?.props.message).toMatch(/The buyer has paid\. Ship it as shown in the sale\. /);
    resetEmailMocks();
    const helpr = (await pay({ handover: "delivery" }, READY))?.props.message ?? "";
    expect(helpr).toMatch(/A Helpr picks it up from you/);
    expect(helpr).not.toMatch(/porch/i);
  });

  it("FTU-1198: a seller with no ready payout account is asked to set up payouts; a ready one is not", async () => {
    expect((await pay({ handover: "porch" }, { stripe_account_id: null }))?.props.message).toMatch(/ Set up payouts now so we can send it\.$/);
    resetEmailMocks();
    expect((await pay({ handover: "porch" }, { stripe_account_id: "acct_x", stripe_payouts_enabled: false }))?.props.message).toMatch(/Set up payouts now/);
    resetEmailMocks();
    expect((await pay({ handover: "porch" }, READY))?.props.message).not.toMatch(/Set up payouts/);
  });

  it("FTU-0572: the Spanish email has the same branches", async () => {
    const r = await pay({ handover: "porch", pickup_slot_start: "2026-12-05T15:00:00Z", pickup_slot_end: "2026-12-05T17:00:00Z" }, { ...READY, language: "es" });
    expect(r?.props.message).toMatch(/^Vendió "Lamp" por \$24\.00\. El comprador ya pagó\. Recogida: .+\(hora del centro\)\. Cuando lo deje afuera, suba una foto desde la venta\. Esa foto es la que le permite cobrar\. Le pagamos 24 horas después de la entrega/);
    expect(r?.props.actionLabel).toBe("Ver la venta");
    expect(queuedEmails.some((e) => (e as { templateName?: string }).templateName === "declutter_sold")).toBe(true);
  });
});

describe("Q3-38 copy", () => {
  it("FTU-0814: the seller's \"Buyer paid\" notice says the 24 hours, in English and Spanish", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    expect(defs.size).toBeGreaterThan(500);
    const paid = blankSqlComments(defs.get("declutter_mark_order_paid")?.stmt ?? "");
    // DEC-135 review (20261208003100, bank line reworded in 20261208003200): the buyer is named and a no-bank seller's line follows the 24 hours.
    expect(paid).toContain("format('%s paid %s for %s. %sYou''re paid 24 hours after the handover.%s'");
    const stale = [...defs].filter(([, d]) => blankSqlComments(d.stmt).includes("You get paid after the handover.")).map(([fn]) => fn);
    expect(stale).toEqual([]);
    expect(noticeInSpanish('The buyer paid $30 for "Lamp". You\'re paid 24 hours after the handover.'))
      .toBe('El comprador pagó $30 por "Lamp". Le pagamos 24 horas después de la entrega.');
  });

  it("FTU-0814: the paid card's money line says the 24 hours, in English and Spanish", () => {
    expect(enDeclSell["dsl.youGetAfter"]).toBe("You get {amount}{parts} 24 hours after the handover, if the buyer reports no problem.");
    expect(esDeclSell["dsl.youGetAfter"]).toMatch(/24 horas después de la entrega/);
  });

  it("FTU-0988: the Deliver explainer says any distance, the unpaid drive and the location check, in both languages", () => {
    // FTUD-115 (M1): "at any distance" left ddv.payLarge for its own line, ddv.payFlat, said up front.
    expect(enDeclSell["ddv.payFlat"]).toMatch(/^The pay is the same for a short trip or a long one\./);
    expect(esDeclSell["ddv.payFlat"]).toMatch(/^Se paga lo mismo por un viaje corto o uno largo\./);
    for (const body of [enDeclSell["ddv.howBody"], enDeliverId["ddv.q4.howBodyId"]]) {
      expect(body).toMatch(/Your drive to the pickup isn't paid\. Turn on location: the photos at pickup and drop-off are checked at the address\./);
      expect(body).not.toMatch(/—/);
    }
    for (const body of [esDeclSell["ddv.howBody"], esDeliverId["ddv.q4.howBodyId"]]) {
      expect(body).toMatch(/El viaje hasta la recogida no se paga\. Active la ubicación/);
    }
  });
});

describe("Q3-38 Set up selling's times", () => {
  beforeEach(() => Object.assign(state, { places: [], row: null, windows: [] }));
  afterEach(cleanup);

  it("V-238: a seller with saved times but no address sees the times, read only, with Change", async () => {
    state.windows = [{ weekday: 6, starts_local: "09:00:00", ends_local: "12:00:00" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><SellerSetupGate><p>form</p></SellerSetupGate></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("heading", { name: "Set up selling" });
    expect(document.querySelector("[data-setup-times]")).toBeNull();
    const saved = document.querySelector("[data-setup-saved-times]");
    expect(saved).not.toBeNull();
    expect(saved?.querySelector("[data-setup-saved-times-line]")?.textContent).toBe("Saturdays 9:00 AM–12:00 PM");
    expect(screen.getByRole("link", { name: "Change" }).getAttribute("href")).toBe("/declutter/settings");
    // Review: one line, from the i18n keys only: no hard-coded English heading repeating it.
    expect(saved?.querySelector("h1, h2, h3")).toBeNull();
    expect(saved?.textContent).toBe("Buyers can come: Saturdays 9:00 AM–12:00 PM Change");
  });

  it("V-239: the hours show before a day is picked, and the first day picked takes them", () => {
    let latest: PickupWindow[] = [];
    function Harness() {
      const [ws, setWs] = useState<PickupWindow[]>([]);
      latest = ws;
      return <PickupTimesEditor windows={ws} setWindows={setWs} />;
    }
    render(<Harness />);
    expect(screen.getByText("Hours for the days you pick:")).toBeTruthy();
    const from = document.getElementById("pw-first-from") as HTMLSelectElement;
    const to = document.getElementById("pw-first-to") as HTMLSelectElement;
    expect(from).not.toBeNull();
    expect(to).not.toBeNull();
    fireEvent.change(from, { target: { value: "17:00" } });
    fireEvent.change(to, { target: { value: "20:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Saturday" }));
    expect(latest).toEqual([{ weekday: 6, starts: "17:00", ends: "20:00" }]);
    // Removing the last day keeps its hours for the next pick.
    fireEvent.click(screen.getByRole("button", { name: "Saturday" }));
    expect((document.getElementById("pw-first-from") as HTMLSelectElement).value).toBe("17:00");
  });
});

describe("Q3-38 Set up selling's price drops", () => {
  beforeEach(() => {
    saveDefaults.mockClear();
    // A saved place, no times and no settings yet: the screen asks the times and saves the settings with them.
    Object.assign(state, { places: [{ id: "p1", label: "Home", address: "1 Main St", area: "Baton Rouge", lat: 30.45, lng: -91.18, position: 0, weekdays: [] }], row: null, windows: [] });
  });
  afterEach(cleanup);

  const open = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><SellerSetupGate><p>form</p></SellerSetupGate></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("heading", { name: "Set up selling" });
  };

  // FTUD-85 (12-11): the switch starts OFF (owner's first-listing default); turning it on shows the drop line.
  it("V-236: the drops are a visible switch in normal text, off to start, and the fine print no longer carries them", async () => {
    await open();
    const row = document.querySelector("[data-setup-drops]");
    expect(row?.getAttribute("data-setup-drops")).toBe("off");
    const sw = screen.getByRole("switch", { name: /Lower the price each night if it doesn't sell/ });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    const line = row?.querySelector("[data-setup-drops-line]");
    expect(line?.textContent).toBe("Lowers 5% each evening, never below half your asking price. Turn it off to keep your price.");
    // Normal text, not the 13px grey fine print.
    expect(line?.className).toContain("text-foreground");
    expect(line?.className).not.toContain("text-muted-foreground");
    expect(line?.className).not.toContain("text-ds-13");
    const fine = document.querySelector("[data-setup-defaults]")?.textContent ?? "";
    expect(fine).toContain("porch pickup, offers on, trades off");
    expect(fine).not.toMatch(/5%|lowers|half/);
    fireEvent.click(sw);
    expect(document.querySelector("[data-setup-drops]")?.getAttribute("data-setup-drops")).toBe("off");
    expect(document.querySelector("[data-setup-drops-line]")?.textContent).toBe("It stays at your price until you change it.");
    expect(esSellForm["sf.fs.setupDropsOn"]).toMatch(/^Baja \{pct\}% cada tarde, nunca menos de la mitad/);
    expect(enSellForm["sf.fs.setupDefaultsRest"]).not.toMatch(/—/);
  });

  it("V-236: what the switch says is what is saved (left off saves drops off; turned on saves them on)", async () => {
    await open();
    // FTU-1234: the times start at the shown every day 5-8 PM, so no day needs picking first.
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await vi.waitFor(() => expect(saveDefaults).toHaveBeenCalledTimes(1));
    expect(saveDefaults.mock.calls[0][1]).toMatchObject({ drops: false, dropPct: 5, floorPct: 50, acceptsTrades: false });
    cleanup();
    saveDefaults.mockClear();
    await open();
    fireEvent.click(screen.getByRole("switch", { name: /Lower the price each night if it doesn't sell/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await vi.waitFor(() => expect(saveDefaults).toHaveBeenCalledTimes(1));
    expect(saveDefaults.mock.calls[0][1]).toMatchObject({ drops: true });
  });
});

describe("Q3-38 Set up selling asks how buyers get the things", () => {
  beforeEach(() => {
    saveDefaults.mockClear();
    Object.assign(state, { places: [{ id: "p1", label: "Home", address: "1 Main St", area: "Baton Rouge", lat: 30.45, lng: -91.18, position: 0, weekdays: [] }], row: null, windows: [] });
  });
  afterEach(cleanup);
  const open = async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MemoryRouter><SellerSetupGate><p>form</p></SellerSetupGate></MemoryRouter></QueryClientProvider>);
    await screen.findByRole("heading", { name: "Set up selling" });
  };

  it("V-237: three ways are offered, home first, and the address label and note follow the pick", async () => {
    await open();
    const radios = [...document.querySelectorAll("[data-setup-way]")].map((r) => r.getAttribute("data-setup-way"));
    expect(radios).toEqual(["porch", "meetup", "seller_delivery"]);
    expect((document.querySelector("[data-setup-way='porch']") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("How should buyers get your things?")).toBeTruthy();
    expect(enSellForm["sf.fs.wayHome"]).toMatch(/address stays private until they pay/);
    expect(enSellForm["sf.fs.wayMeetup"]).toMatch(/police station lobby/);
    for (const k of ["sf.fs.waysTitle", "sf.fs.wayHome", "sf.fs.wayMeetup", "sf.fs.wayDeliver", "sf.fs.setupDefaultsRestOther"] as const) {
      expect(esSellForm[k]).toBeTruthy();
      expect(enSellForm[k]).not.toMatch(/—/);
    }
  });

  it("V-237: what is picked is what is saved (meetup saves meetup, untouched saves porch)", async () => {
    for (const [way, saved] of [["meetup", ["meetup"]], ["porch", ["porch"]]] as const) {
      saveDefaults.mockClear();
      await open();
      fireEvent.click(document.querySelector(`[data-setup-way='${way}']`) as HTMLInputElement);
      fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
      await vi.waitFor(() => expect(saveDefaults).toHaveBeenCalledTimes(1));
      expect(saveDefaults.mock.calls[0][1]).toMatchObject({ handovers: saved });
      cleanup();
    }
  });

  it("V-237: with the delivery switch off for this member, \"I'll deliver\" is not offered", async () => {
    flags.sellerDelivery = false;
    try {
      await open();
      const radios = [...document.querySelectorAll("[data-setup-way]")].map((r) => r.getAttribute("data-setup-way"));
      expect(radios).toEqual(["porch", "meetup"]);
    } finally { flags.sellerDelivery = true; }
  });

  it("V-237: \"I'll deliver\" shows the delivery price and times, and Save waits until delivery is on with a price", async () => {
    flags.delivery = { ...flags.delivery, enabled: false, rate_cents: null };
    await open();
    expect(document.querySelector("[data-seller-delivery-details]")).toBeNull();
    fireEvent.click(document.querySelector("[data-setup-way='seller_delivery']") as HTMLInputElement);
    await vi.waitFor(() => expect(document.querySelector("[data-seller-delivery-details]")).toBeTruthy());
    // V-237: one "When you can deliver" (the delivery card's); the pickup times card is hidden, not relabelled.
    expect(screen.getAllByText("When you can deliver")).toHaveLength(1);
    expect(document.querySelector("[data-setup-times]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await vi.waitFor(() => expect(document.querySelector("[data-setup-problem]")?.textContent).toMatch(/Save your delivery price and times/));
    expect(saveDefaults).not.toHaveBeenCalled();
    cleanup();
    flags.delivery = { ...flags.delivery, enabled: true, rate_cents: 1000, windows: [{ weekday: 1, starts: "18:00", ends: "20:00" }] };
    await open();
    fireEvent.click(document.querySelector("[data-setup-way='seller_delivery']") as HTMLInputElement);
    await vi.waitFor(() => expect(document.querySelector("[data-seller-delivery-details]")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await vi.waitFor(() => expect(saveDefaults).toHaveBeenCalledTimes(1));
    expect(saveDefaults.mock.calls[0][1]).toMatchObject({ handovers: ["seller_delivery"] });
    // The times saved are the delivery times the seller gave, not the hidden every-day default.
    await vi.waitFor(() => expect(savePickup).toHaveBeenCalledTimes(1));
    expect(savePickup.mock.calls[0][0]).toEqual([{ weekday: 1, starts: "18:00", ends: "20:00" }]);
    flags.delivery = { ...flags.delivery, enabled: false, rate_cents: null, windows: [] };
  });

  it("V-237: away from home pickup the address says who sees it and why, in both languages, and the label follows", async () => {
    state.places = [];
    await open();
    expect(screen.getByLabelText("Pickup address")).toBeTruthy();
    expect(document.querySelector("label[for='setup-address']")?.textContent).toBe("Pickup address");
    fireEvent.click(document.querySelector("[data-setup-way='meetup']") as HTMLInputElement);
    expect(screen.getByLabelText("Your address")).toBeTruthy();
    expect(document.querySelector("label[for='setup-address']")?.textContent).toBe("Your address");
    expect(document.querySelector("[aria-label='Your address']")).toBeTruthy();
    expect(document.querySelector("[aria-label='Pickup address']")).toBeNull();
    const note = document.querySelector("[data-setup-address-note]")?.textContent ?? "";
    expect(note).toMatch(/Buyers only see your town/);
    expect(note).toMatch(/meeting spots/);
    expect(note).toMatch(/Helpr delivery, the Helpr picks up here/);
    expect(note).toMatch(/Free items are still picked up at your porch/);
    expect(esDeclSell["dsu.addressPrivateMeetup"]).toMatch(/Las cosas gratis se recogen en su porche/);
    expect(esDeclSell["dsu.addressPrivateDeliver"]).toMatch(/Las cosas gratis se recogen en su porche/);
    expect(enDeclSell["dsu.addressPrivateDeliver"]).toMatch(/Free items are still picked up at your porch/);
    fireEvent.click(screen.getByRole("button", { name: "Save and continue" }));
    await vi.waitFor(() => expect(document.querySelector("[data-setup-problem]")?.textContent).toBe("Add your address."));
    for (const k of ["dsu.addressYours", "dsu.addressPrivateMeetup", "dsu.addressPrivateDeliver", "dsu.addAddressOther", "dsu.deliveryFirst"] as const) {
      expect(esDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
      expect(enDeclSell[k]).not.toMatch(/—/);
    }
  });

  it("V-237: choosing meetup drops \"porch pickup\" from the fine print", async () => {
    await open();
    expect(document.querySelector("[data-setup-defaults]")?.textContent).toContain("porch pickup");
    fireEvent.click(document.querySelector("[data-setup-way='meetup']") as HTMLInputElement);
    expect(document.querySelector("[data-setup-defaults]")?.textContent).not.toContain("porch");
  });
});

describe("Q3-38 Sell a bunch tells the seller buyers can't pick \"I'll deliver\" yet", () => {
  afterEach(cleanup);
  const bunch = (savedWays: string[], open = true) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const item = { ...blankItem(["k"]), key: "i1", title: "Oak chair", price: "40", free: false };
    const choices = { choices: { keepUp: true, drops: false, dropPct: 5, floorPct: 50, freeAfterDays: null }, set: () => {}, remember: async () => {} };
    render(
      <QueryClientProvider client={qc}><MemoryRouter>
        <BunchListStep step={3} items={[item]} pricedDraftsOffered={false} readyCount={1}
          savedSetup={{ hasSettings: true, pickup: { areaLabel: "Lafayette" } } as never}
          savedWindows={{ isSuccess: true, isError: false, data: [] } as never} savedWays={savedWays as never}
          windows={[{ weekday: 6, starts: "09:00", ends: "12:00" }]} setWindows={() => {}} choices={choices as never}
          ways={savedWays as never} setWays={() => {}} sellerDeliveryOpen={open} tax={{ attested: false, setAttested: () => {}, askBox: true, checking: false, confirm: async () => false }}
          problem={null} blocked={false} listing={false} photoProgress={null} onList={() => {}} />
      </MemoryRouter></QueryClientProvider>,
    );
  };

  it("V-237: saved ways with seller delivery and \"I can deliver\" off show the notice beside the saved rows; porch only shows none", async () => {
    flags.delivery = { ...flags.delivery, enabled: false, rate_cents: null };
    bunch(["seller_delivery"]);
    expect(document.querySelector("[data-bunch-list-saved]")).toBeTruthy();
    await vi.waitFor(() => expect(document.querySelector("[data-seller-delivery-off]")).toBeTruthy());
    cleanup();
    bunch(["porch"]);
    expect(document.querySelector("[data-bunch-list-saved]")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector("[data-seller-delivery-off]")).toBeNull();
  });
});

describe("Q3-38 guests are told who posts and how pay works in the intro they already see", () => {
  afterEach(cleanup);
  it("FTU-1688: phone and desktop intro lines, both pages, no \"Sign up\", Spanish too", () => {
    for (const [at, desktop, line] of [["jobs", false, GUEST_INTRO_EN.jobs], ["jobs", true, GUEST_INTRO_EN.jobsDesk], ["declutter", false, GUEST_INTRO_EN.declutter], ["declutter", true, GUEST_INTRO_EN.declutter]] as const) {
      const { container, unmount } = render(<GuestIntroLines at={at} desktop={desktop} />);
      expect(container.textContent).toContain(line);
      unmount();
    }
    expect(GUEST_INTRO_EN.jobs).toMatch(/Neighbors post these jobs/);
    expect(GUEST_INTRO_EN.jobs).toMatch(/through Helpr/);
    // FTUD-221: who sells moved to Declutter's bold lead line; the intro line keeps how pay and pickup work.
    expect(GUEST_INTRO_EN.leadDeclutter).toMatch(/Louisiana neighbors/);
    expect(GUEST_INTRO_EN.declutter).toMatch(/Pay in the app/);
    expect(GUEST_INTRO_EN.declutter).toMatch(/pick it up/);
    for (const l of [GUEST_INTRO_EN.jobs, GUEST_INTRO_EN.jobsDesk, GUEST_INTRO_EN.declutter]) expect(l).not.toMatch(/sign up|—/i);
    expect(enPublic["pub.guest.intro.jobs"]).toBe(GUEST_INTRO_EN.jobs);
    expect(enPublic["pub.guest.intro.jobsDesk"]).toBe(GUEST_INTRO_EN.jobsDesk);
    expect(enPublic["pub.guest.intro.declutter"]).toBe(GUEST_INTRO_EN.declutter);
    expect(esPublic["pub.guest.intro.declutter"]).toMatch(/Pague en la app/);
    expect(esPublic["pub.guest.intro.declutter"]).not.toMatch(/reg[ií]strese/i);
    for (const k of ["pub.guest.intro.jobs", "pub.guest.intro.jobsDesk"] as const) {
      expect(esPublic[k]).toMatch(/Vecinos/);
      expect(esPublic[k]).not.toMatch(/reg[ií]strese/i);
    }
  });
  it("FTU-1688: no second line is added (the guest branch of SectionNewcomerLine and its cz.guest words are gone)", () => {
    const root = resolve(__dirname, "../../..");
    expect(readFileSync(resolve(root, "src/components/sections/SectionNewcomerLine.tsx"), "utf8")).not.toContain("data-section-guest-line");
    expect(readFileSync(resolve(root, "src/components/declutter/DeclutterBrowseView.tsx"), "utf8")).toContain("const newcomer = member ? <SectionNewcomerSubtitle");
    expect(readFileSync(resolve(root, "src/lib/i18n/enCreateSheets.ts"), "utf8")).not.toContain("cz.guest.");
  });
});

describe("Q3-38 payout reminder in Spanish", () => {
  it("FTU-1734: every title and message payout_payee_wait_seen writes says You › Money (no Earnings tab) and reads in Spanish", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    const body = blankSqlComments(defs.get("payout_payee_wait_seen")?.stmt ?? "");
    expect(body).toContain("declutter_notify");
    expect(body).not.toMatch(/Earnings tab/);
    const texts = [...body.matchAll(/format\('((?:[^']|'')*)',\s*v_amount\)/g)].map((m) => m[1]);
    const titles = [...body.matchAll(/(?:THEN|ELSE) '((?:[^']|'')*)'/g)].map((m) => m[1]).filter((x) => !x.startsWith("/"));
    expect(texts.length).toBeGreaterThan(7);
    expect(titles.length).toBeGreaterThan(4);
    const missing: string[] = [];
    for (const raw of [...texts, ...titles]) {
      const en = raw.replace(/''/g, "'").replace(/%s/g, "40.00");
      const es = noticeInSpanish(en);
      if (es === en) missing.push(en);
      if (en.includes("You › Money")) expect(es).toContain("Perfil › Dinero");
    }
    expect(missing).toEqual([]);
    expect(noticeInSpanish("$40.00 from your sale is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour."))
      .toBe("Le esperan $40.00 de su venta. Agregue su banco con Stripe en Perfil › Dinero (unos 5 minutos) y se los enviamos en más o menos una hora.");
  });
});
