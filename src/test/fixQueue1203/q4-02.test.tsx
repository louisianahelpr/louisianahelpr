/**
 * Fix queue 12-03, Q4-02 (Declutter delivery: Helpr delivery and seller delivers). One test per finding, tagged with
 * its id; the copy/style-only findings share tests named with all their ids.
 *
 * @mutate src/components/declutter/DeliverPayoutPrompt.tsx | <HiredPayoutSetupDialog open kind="delivery" onOpenChange={(o) => { if (!o) prompt.close | <HiredPayoutSetupDialog open onOpenChange={(o) => { if (!o) prompt.close
 * @mutate src/components/declutter/DeliverPayoutPrompt.tsx | <HiredPayoutSetupDialog open kind="delivery" onOpenChange={(o) => { if (!o) own.close | <HiredPayoutSetupDialog open onOpenChange={(o) => { if (!o) own.close
 * @mutate src/components/declutter/DeliveryOnlinePill.tsx |   if (q.has("checkout")) return true; |   if (q.has("checkoutX")) return true;
 * @mutate supabase/migrations/20261203190109_declutter_deliver_off_falls_back_to_pickup.sql |       v_ways := CASE WHEN COALESCE(r.porch_ok, true) THEN ARRAY['porch'] ELSE ARRAY['pickup_home'] END::text[]; |       v_ways := ARRAY['delivery']::text[];
 * Behaviour: src/test/pglite/declutterDeliverOffFallsBackToPickup.pglite.mjs (3x; NEW_MIGRATION=skip turns its [fix] checks red, measured 2026-12-03; DEC-208 review case porch_ok=false + saved place measured red before the porch_ok-only fallback, 2026-12-05).
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx |       {decideLine && <p className="text-muted-foreground" data-problem-decide-by="">{decideLine}</p>} |
 * @mutate src/lib/declutter/handover.ts | reporter_side, reason, buyer_wants, decide_by, note") | reporter_side, reason, buyer_wants, note")
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx |   const noShowWaiting = noShowByBuyer && !answered; |   const noShowWaiting = false;
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx |   const noShowWaiting = noShowByBuyer && !answered; |   const noShowWaiting = problem.reason === "no_show" && !answered;
 * Behaviour (FTU-0820): src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs (3x; NEW_MIGRATION=skip turns its [fix] check red, measured 2026-12-03).
 * @mutate src/lib/declutter/decideBy.ts |   const locale = lang === "es" ? "es-US" : "en-US"; |   const locale = "en-US";
 * @mutate src/components/declutter/DeclutterProblemOpen.tsx | problem.reporter_side === side \|\| otherSideAdded ? "dpr.decideBy" | problem.reporter_side === side ? "dpr.decideBy"
 * @mutate src/components/declutter/useOrderProblemRow.ts |   const otherSideAdded = !!problem && row?.id === problem.id && !!(row.other_side_at \|\| row.other_side_note); |   const otherSideAdded = false;
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql | $%s for delivery comes back in full, and $%s for the item%s. | What you paid for delivery comes back in full, and most of the rest of your payment.%s%s%s
 * Behaviour (FTU-1164): src/test/pglite/declutterDeliveryFellThroughNamesAmounts.pglite.mjs (3x; NEW_MIGRATION=skip and MUTANT=always/order turn it red, measured 2026-12-03).
 * Behaviour (FTU-0820 joined refund): src/test/pglite/declutterProblemDecideByEveryProblem.pglite.mjs (NEW_MIGRATION=skip-join turns its joined-refund [fix] check red, measured 2026-12-03).
 * @mutate src/components/declutter/DeclutterNoHelpr.tsx |   const canMove = addHelpr && !meet && !!setup.data && setupKindsFor(setup.data.item_details, "pickup_home").includes("move"); |   const canMove = !!setup.data;
 * @mutate supabase/migrations/20261207034903_declutter_admin_redeliver_after_seller_no_show.sql |   PERFORM public.helpr_task_log(v_task.id, 'released', NULL, |   PERFORM public.helpr_task_log(v_task.id, 'released', v_uid,
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       {row.reporter_side === "helpr" && row.reason === "no_show" && helprNeverPickedUp && ( |       {false && (
 * @mutate src/components/admin/settings/DeclutterRedeliver.tsx |   const allowed = fault === "seller" \|\| fault === "none"; |   const allowed = true;
 * @mutate src/components/admin/settings/DeclutterRedeliver.tsx | onClick={() => setAsking(true)} | onClick={() => redeliver.mutate()}
 * Behaviour (DEC-204): src/test/pglite/declutterAdminRedeliverAfterSellerNoShow.pglite.mjs (3x; NEW_MIGRATION=skip is red with 19 failures,
 * MUTANT=anyProblem/noDeadline/noReopen each red, measured 2026-12-07; review fix: with the earlier helpr_task_reopen
 * build restored it is red with 5 failures (buyer 2 and seller 2 notices incl. "can't make it", admin as actor), and
 * MUTANT=viaReopen/adminActor each red, measured 2026-12-07).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import { newestFunction } from "@/test/helpers/parityReaders";

const h = vi.hoisted(() => ({
  paused: false,
  feature: false,
  choice: null as null | { refund_cents: number; card_fee_cents: number; delivery_refunded_cents: number; pickup_by: string },
  setupDetails: [] as Array<{ category: string; delivery_size: string }>,
  freeOver: null as number | null,
  daysOff: [] as string[],
  redeliver: [] as unknown[][],
}));

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => h.paused, usePayoutSetupBlock: () => null }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: vi.fn(), loading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => h.feature }));
vi.mock("@/lib/declutter/noHelpr", () => ({
  fetchNoHelprChoice: async () => h.choice,
  cancelAfterNoHelpr: async () => ({ result: "refunding" }),
  fetchHelprNoShowReport: async () => null,
  reportHelprNoShow: async () => ({ result: "helpr_told", answer_by: "" }),
  answerHelprNoShow: async () => "p1",
}));
vi.mock("@/lib/declutter/setupHelpr", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/setupHelpr")>()),
  fetchSetupHelpr: async () => ({ item_details: h.setupDetails, handover: "pickup_home", jobs: [] }),
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  adminRedeliverProblem: async (...args: unknown[]) => { h.redeliver.push(args); return { result: "redeliver" }; },
}));
vi.mock("@/components/declutter/DeclutterPickupTimes", () => ({ PickupTimesEditor: () => <div data-testid="times-editor" /> }));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => {
  const real = await orig<typeof import("@/lib/declutter/sellerDelivery")>();
  return {
    ...real,
    fetchMySellerDelivery: async () => ({ enabled: true, rate_cents: 1000, free_over_cents: h.freeOver, radius_miles: 10, windows: [], days_off: h.daysOff, items_off: [], rules: real.SELLER_DELIVERY_RULES }),
  };
});

import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { HiredPayoutSetupDialog } from "@/components/payouts/HiredPayoutSetupDialog";
import { HIRED_PAYOUT_TITLE } from "@/lib/payoutAfterHire";
import { NoHelprChoice } from "@/components/declutter/DeclutterNoHelpr";
import { SellerDeliveryCard } from "@/components/declutter/SellerDeliverySettings";
import { PriceNudgeSummary } from "@/components/declutter/DeclutterPriceNudge";
import { dockPillHiddenOn } from "@/components/declutter/DeliveryOnlinePill";
import { HANDOVER_WORDS } from "@/components/declutter/handoverCopy";
import { sellerPayoutRule } from "@/lib/declutter/sellerPayoutRule";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import type { DeclutterItem } from "@/lib/declutter/api";
import { ProblemOpenNote } from "@/components/declutter/DeclutterProblemOpen";
import { deliveryTermsLabel } from "@/lib/declutter/sellerDelivery";
import { dayOffBounds, dayOffLabel } from "@/lib/declutter/daysOff";
import { DeclutterRedeliver } from "@/components/admin/settings/DeclutterRedeliver";

const REPO = resolve(__dirname, "..", "..", "..");
const code = (f: string) => blankComments(readFileSync(resolve(REPO, f), "utf8"));
const wrap = (ui: ReactNode) => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>,
);

beforeEach(() => { h.paused = false; h.feature = false; h.choice = null; h.setupDetails = []; });
afterEach(() => { cleanup(); __resetLangForTests(); h.freeOver = null; h.daysOff = []; });

describe("Q4-02 Declutter delivery", () => {
  it("DEC-210 / FTU-0974: after taking a delivery the payout prompt names a delivery, never a hire or a job", () => {
    render(<HiredPayoutSetupDialog open kind="delivery" onOpenChange={() => {}} />);
    expect(screen.getByText("Delivery booked. Add your bank to get paid.")).toBeTruthy();
    expect(screen.getByText(/Your pay for this delivery is held safely until then\./)).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/hired|the job|checks your ID/i);
    cleanup();
    h.paused = true;
    render(<HiredPayoutSetupDialog open kind="delivery" onOpenChange={() => {}} />);
    expect(screen.getByText("Delivery booked.")).toBeTruthy();
    cleanup();
    h.paused = false;
    // Jobs keep their words.
    render(<HiredPayoutSetupDialog open onOpenChange={() => {}} />);
    expect(screen.getByText(HIRED_PAYOUT_TITLE)).toBeTruthy();
    // Both delivery screens that open it say it is a delivery.
    // FTU-1271 (Q3-19): the rows ask the Deliver tab's host (DeliverPayoutPrompt.tsx), which opens it for them.
    for (const f of ["src/components/declutter/DeliverPayoutPrompt.tsx"]) {
      const opens = code(f).match(/<HiredPayoutSetupDialog\b[^>]*>/g) ?? [];
      expect(opens.length, f).toBeGreaterThan(0);
      for (const tag of opens) expect(tag, f).toContain('kind="delivery"');
    }
  });

  it("DEC-209: checkout's Helpr delivery says it is left at the door with a photo, when the day is told, and that you can offer more", () => {
    const words = enDeclPanels["ho.words.delivery"];
    expect(words).toMatch(/leaves it at your door with a photo/);
    expect(words).toMatch(/You don't need to be home/);
    expect(words).toMatch(/told the day once a Helpr takes it/);
    expect(HANDOVER_WORDS.delivery).toBe(words);
    expect(esDeclPanels["ho.words.delivery"]).toMatch(/puerta con una foto/);
    // FTUD-110: checkout's fine print is one short line now; "offer more pay" lives on the waiting order (ddv.raise.open).
    expect(enDeclBuy["dbuy.co.noHelprRefund"]).toBe("If no Helpr takes it in 2 days, what you paid for delivery comes back.");
    expect(enDeclSell["ddv.raise.open"]).toBe("No Helpr yet? Offer more pay");
  });

  it("DEC-217: the empty open-deliveries state points to Go online above", () => {
    expect(enDeclSell["ddv.noneTruck"]).toContain("Go online above and we'll send you each new one near you.");
    expect(enDeclSell["ddv.noneCar"]).toContain("Go online above and we'll send you each new one near you.");
    expect(esDeclSell["ddv.noneTruck"]).toContain("Conéctese arriba");
    expect(esDeclSell["ddv.noneCar"]).toContain("Conéctese arriba");
  });

  it("DEC-216: the I can deliver note says no cancelling, one move, the 24-hour rule and the real payout timing", async () => {
    // FTUD-344: the note is three bullets (lp.sd.note1..3); the same facts, the payout rule word for word as the last.
    const note = [enListingParts["lp.sd.note1"], enListingParts["lp.sd.note2"], enListingParts["lp.sd.note3"]].join(" ");
    expect(note).toMatch(/A booked delivery can't be cancelled, and either of you can move it once\./);
    expect(note).toMatch(/if you don't answer within 24 hours they get everything back\./);
    expect(enListingParts["lp.sd.note3"]).toBe(sellerPayoutRule("seller_delivery"));
    expect(note).not.toMatch(/You're paid with the item/);
    // The Spanish note says the BUYER gets everything back (review 12-05: "se le devuelve todo" read as the seller).
    const esNote = [esListingParts["lp.sd.note1"], esListingParts["lp.sd.note2"], esListingParts["lp.sd.note3"]].join(" ");
    expect(esNote).toMatch(/si usted no responde en 24 horas, el comprador recibe todo de vuelta\./);
    expect(esNote).not.toMatch(/se le devuelve todo/);
    // The buyer picks the handoff, not the seller (usted "Elige" alone reads as "you choose").
    expect(esNote).toContain("El comprador elige");
    expect(esNote).not.toMatch(/\. Elige /);
    h.feature = true;
    wrap(<SellerDeliveryCard />);
    fireEvent.click(await screen.findByRole("button", { name: /I can deliver/ }));
    const bullets = (await screen.findByText(enListingParts["lp.sd.note1"])).closest("[data-sd-signup-note]");
    expect([...(bullets?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([enListingParts["lp.sd.note1"], enListingParts["lp.sd.note2"], enListingParts["lp.sd.note3"]]);
    // The seller's "Ask for a new time" says it can be done once.
    expect(enDeclBuy["dso.moveOnce"]).toBe("You can ask for a new time once.");
    expect(code("src/components/declutter/SellerDeliveryOrder.tsx")).toMatch(/data-move-once="">\{t\("dso\.moveOnce"\)\}/);
  });

  it("DEC-357: seller delivery settings, the price nudge and the review reason follow the member's language", async () => {
    setLang("es");
    await ensureLangLoaded();
    h.feature = true;
    wrap(<SellerDeliveryCard />);
    fireEvent.click(await screen.findByRole("button", { name: /Puedo entregar/ }));
    expect(await screen.findByText(esListingParts["lp.sd.priceLabel"])).toBeTruthy();
    expect(screen.getByText(esListingParts["lp.sd.radiusLabel"])).toBeTruthy();
    expect(screen.getByText(esListingParts["lp.sd.daysOff"])).toBeTruthy();
    expect(screen.getByRole("button", { name: esListingParts["lp.sd.save"] })).toBeTruthy();
    expect(screen.getByText(esListingParts["lp.sd.note3"])).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/Save delivery|How far you'll go|Days off|Your delivery price/);
    cleanup();
    const due = [{ id: "a" }, { id: "b" }] as DeclutterItem[];
    render(<PriceNudgeSummary due={due} onOpen={() => {}} />);
    // The nudge line itself was moved to the dictionary on the train (dt5.nudge.*, another packet); it reads Spanish here.
    expect(screen.getByText(/2 anuncios no se han vendido en 2 semanas\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bajar precios" })).toBeTruthy();
    // Every word the seller delivery card draws comes from t(): no English JSX text or quoted sentence is left.
    const sds = code("src/components/declutter/SellerDeliverySettings.tsx");
    expect(sds).not.toMatch(/>\s*(?:Free|A set price|Days off|Remove|Add day off|Cancel|or more)\s*</);
    expect(sds).not.toMatch(/"(?:Loading…|Saving…|Save delivery|I can deliver|Delivery is off\.)"/);
    expect(code("src/components/declutter/DeclutterItemView.tsx")).not.toContain(">Reason: ");
  });

  // @mutate src/lib/declutter/sellerDelivery.ts |   if (getLang() === "es") { |   if (getLang() === "xx") {
  // @mutate src/lib/declutter/daysOff.ts | toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { | toLocaleDateString("en-US", {
  it("DEC-357 review: the card's terms and day-off chips are Spanish for a Spanish seller, and English is unchanged", async () => {
    // English: the code's words are the same as the dictionary's English keys.
    expect(deliveryTermsLabel(0, null)).toBe(enListingParts["lp.sd.terms.free"]);
    expect(deliveryTermsLabel(1000, 5000)).toBe(enListingParts["lp.sd.terms.freeOver"].replace("{over}", "$50").replace("{rate}", "$10"));
    expect(deliveryTermsLabel(1000, null)).toBe(enListingParts["lp.sd.terms.rate"].replace("{rate}", "$10"));
    for (const k of ["lp.sd.terms.free", "lp.sd.terms.freeOver", "lp.sd.terms.rate"] as const) {
      expect(esListingParts[k]).toBeTruthy();
      expect(esListingParts[k]).not.toBe(enListingParts[k]);
      expect(esListingParts[k]).not.toMatch(/\u2014/);
    }
    const { min } = dayOffBounds();
    const day = new Date(`${min}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + 3);
    const dayKey = day.toISOString().slice(0, 10);
    const enChip = dayOffLabel(dayKey);
    setLang("es");
    await ensureLangLoaded();
    h.feature = true;
    h.freeOver = 5000;
    h.daysOff = [dayKey];
    wrap(<SellerDeliveryCard />);
    // The closed card's summary.
    expect(await screen.findByText("Encendido · Entrega gratis en pedidos de $50 o más; si no, $10 · hasta 10 millas")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Puedo entregar/ }));
    expect(await screen.findByText("Los compradores ven: Entrega gratis en pedidos de $50 o más; si no, $10")).toBeTruthy();
    const esChip = dayOffLabel(dayKey);
    expect(esChip).not.toBe(enChip);
    expect(screen.getByText(esChip)).toBeTruthy();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/Free delivery|otherwise|\$10 delivery/);
    expect(text).not.toContain(enChip);
  });

  it("V-244 / V-247: Listing defaults' Save is full size with an all-saved line, and Pickup places opens with the hidden-address line", () => {
    const ld = code("src/components/declutter/DeclutterListingDefaults.tsx");
    const saveBtn = ld.match(/<Button type="button"[^>]*onClick=\{\(\) => save\.mutate\(\)\}>/)?.[0];
    expect(saveBtn).toBeDefined();
    expect(saveBtn!).not.toMatch(/size="sm"/);
    expect(ld).toMatch(/data-defaults-all-saved="">\{t\("lp\.ld\.allSaved"\)\}/);
    expect(enListingParts["lp.ld.allSaved"]).toBe("All saved. Change anything above, then tap Save.");
    expect(esListingParts["lp.ld.allSaved"]).toBeTruthy();
    const pp = code("src/components/declutter/SellPorchPlaces.tsx");
    const hidden = pp.indexOf('data-address-hidden=""');
    expect(hidden).toBeGreaterThan(0);
    expect(hidden).toBeLessThan(pp.indexOf("{placesWords(places.length"));
    expect(pp).toMatch(/<Lock className=/);
    expect(enListingParts["lp.pp.hidden"]).toMatch(/^Your address stays hidden\./);
    expect(esListingParts["lp.pp.hidden"]).toMatch(/^Su dirección queda oculta\./);
  });

  it("DEC-218 / FTU-0173: the phone Online chip stays off screens with their own bottom bar and sits left of the FAB", () => {
    expect(dockPillHiddenOn("/declutter", "?tab=cart&checkout=seller-1")).toBe(true);
    expect(dockPillHiddenOn("/messages", "?chat=abc")).toBe(true);
    expect(dockPillHiddenOn("/declutter/sell", "")).toBe(true);
    expect(dockPillHiddenOn("/declutter/settings", "")).toBe(true);
    expect(dockPillHiddenOn("/messages", "")).toBe(false);
    expect(dockPillHiddenOn("/home", "")).toBe(false);
    expect(dockPillHiddenOn("/declutter", "?tab=buying")).toBe(false);
    const src = code("src/components/declutter/DeliveryOnlinePill.tsx");
    expect(src).toMatch(/className="pointer-events-none fixed left-4 z-40 flex"/);
    expect(src).not.toMatch(/fixed inset-x-0 z-40 flex justify-center/);
    expect(src).toMatch(/placement === "dock" && \(isWebDesktop \|\| onDeliverTab \|\| ownBottomBar \|\| dockPillHiddenOn\(pathname, search\)\)/);
  });

  it("DEC-211 / FTU-1164: the no-Helpr card shows the refund on the button, says why it is less, no strike, and that booking ends the choice", async () => {
    h.choice = { refund_cents: 4287, card_fee_cents: 213, delivery_refunded_cents: 1800, pickup_by: "2026-11-06T18:00:00Z" };
    wrap(<NoHelprChoice orderId="o1" />);
    expect(await screen.findByText(/Once you book a time, the sale goes ahead\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel and get $42.87 back" }));
    expect(await screen.findByText(/You get \$42\.87 back: the \$45 you paid for the item, less the card cost, which we don't get back when a sale is cancelled\. The \$18 you paid for delivery is already on its way back\. No strike\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep the sale" })).toBeTruthy();
    // membersSeeNoFeeWords (owner 2026-10-25): no fee named, no fee number.
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/fee/i);
    expect(text).not.toContain("$2.13");
    // The waiting line says cancelling will be a choice too.
    expect(enDeclSell["ddv.findingBuyer"]).toMatch(/you can pick it up or meet the seller, or cancel the sale\.$/);
  });

  it("DEC-208: unticking I'll deliver falls back to the seller's pickup way, never Helpr-delivery-only, and the toast says so", () => {
    const dir = resolve(REPO, "supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    expect(files.length).toBeGreaterThan(100);
    const name = "FUNCTION public.declutter_stop_my_seller_delivery(";
    const newestFile = [...files].reverse().find((f) => blankSqlComments(readFileSync(resolve(dir, f), "utf8")).includes(name));
    expect(newestFile).toBe("20261203190109_declutter_deliver_off_falls_back_to_pickup.sql");
    const body = blankSqlComments(readFileSync(resolve(dir, newestFile!), "utf8"));
    expect(body).not.toMatch(/ARRAY\['delivery'\]/);
    expect(body).toMatch(/THEN ARRAY\['porch'\] ELSE ARRAY\['pickup_home'\] END::text\[\];/);
    expect(body).toMatch(/v_has_place := EXISTS \(SELECT 1 FROM public\.declutter_porch_places p WHERE p\.seller_id = v_uid\)/);
    expect(body).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_stop_my_seller_delivery\(\) FROM PUBLIC, anon;/);
    expect(enListingParts["lp.ld.savedStopN"]).toMatch(/Any with no other way are now pickup\.$/);
    expect(esListingParts["lp.ld.savedStopN"]).toMatch(/ahora son para recoger\.$/);
  });

  it("FTU-0985: 'No truck? Book a Helpr to move it' shows only with the Add a Helpr switch on and a large item", async () => {
    h.choice = { refund_cents: 4287, card_fee_cents: 213, delivery_refunded_cents: 1800, pickup_by: "2026-11-06T18:00:00Z" };
    h.feature = true;
    h.setupDetails = [{ category: "furniture", delivery_size: "large" }];
    wrap(<NoHelprChoice orderId="o1" />);
    const link = await screen.findByRole("link", { name: "No truck? Book a Helpr to move it" });
    expect(link.getAttribute("href")).toBe("/post-job?declutterOrder=o1&help=move");
    cleanup();
    // A small item: no move, so no link.
    h.setupDetails = [{ category: "books", delivery_size: "small" }];
    wrap(<NoHelprChoice orderId="o2" />);
    await screen.findByText("No Helpr took your delivery.");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link", { name: /No truck\?/ })).toBeNull();
    cleanup();
    // Switch off: no link, even for a large item.
    h.feature = false;
    h.setupDetails = [{ category: "furniture", delivery_size: "large" }];
    wrap(<NoHelprChoice orderId="o3" />);
    await screen.findByText("No Helpr took your delivery.");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("link", { name: /No truck\?/ })).toBeNull();
  });

  it("FTU-0820: an open problem says when we usually decide, and asks the other side to add theirs before then", () => {
    // Every new problem gets decide_by 48 h after it opens (column default), and the cards read it.
    const mig = blankSqlComments(readFileSync(resolve(REPO, "supabase/migrations/20261203201500_declutter_problems_decide_by_on_every_problem.sql"), "utf8"));
    expect(mig).toMatch(/ALTER TABLE public\.declutter_problems ALTER COLUMN decide_by SET DEFAULT \(now\(\) \+ interval '48 hours'\);/);
    expect(code("src/lib/declutter/handover.ts")).toContain('select("id, order_id, reporter_side, reason, buyer_wants, decide_by, note")');
    const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
    const problem = { id: "p1", order_id: "o1", reporter_side: "buyer" as const, reason: "damaged" as const, decide_by: soon };
    // The side that reported it: the date only.
    const mine = render(<ProblemOpenNote problem={problem} side="buyer" />);
    const line = mine.container.querySelector("[data-problem-decide-by]")!;
    expect(line.textContent).toMatch(/^We usually decide within 2 days, by \w{3} \d{1,2}\/\d{1,2}, \d{1,2}(:\d{2})? [AP]M\.$/);
    cleanup();
    // The other side: add yours before then.
    const theirs = render(<ProblemOpenNote problem={problem} side="seller" />);
    expect(theirs.container.querySelector("[data-problem-decide-by]")!.textContent).toMatch(/Add your side before then so we can read it\.$/);
    cleanup();
    // Past the time: no date behind us.
    const late = render(<ProblemOpenNote problem={{ ...problem, decide_by: "2020-01-01T00:00:00Z" }} side="seller" />);
    expect(late.container.querySelector("[data-problem-decide-by]")!.textContent).toBe("This is taking longer than usual. We'll message you both.");
    cleanup();
    // An older problem with no time: nothing made up.
    const none = render(<ProblemOpenNote problem={{ ...problem, decide_by: null }} side="seller" />);
    expect(none.container.querySelector("[data-problem-decide-by]")).toBeNull();
    for (const k of ["dpr.decideBy", "dpr.decideByAddSide", "dpr.decideLate"] as const) {
      expect(esDeclSell[k]).toBeTruthy();
      expect(esDeclSell[k]).not.toBe(enDeclSell[k]);
      expect(enDeclSell[k]).not.toMatch(/\u2014/);
    }
  });

  it("FTU-0820 review: an unanswered buyer no-show report shows no 2-day line (the 24-hour answer rule covers it)", () => {
    const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
    const noShow = { id: "p2", order_id: "o2", reporter_side: "buyer" as const, reason: "no_show" as const, decide_by: soon };
    // Nobody answered yet: neither side sees the 2-day date (the seller has 24 hours to answer).
    for (const side of ["seller", "buyer"] as const) {
      const r = render(<ProblemOpenNote problem={noShow} side={side} />);
      expect(r.container.querySelector("[data-problem-open]")).not.toBeNull();
      expect(r.container.querySelector("[data-problem-decide-by]")).toBeNull();
      cleanup();
    }
    // Once the seller answered, the 2-day line comes back for both sides.
    const answered = render(<ProblemOpenNote problem={noShow} side="seller" answered />);
    expect(answered.container.querySelector("[data-problem-decide-by]")!.textContent).toMatch(/^We usually decide within 2 days/);
  });

  it("FTU-0820 third review: a Helpr's no-show report (seller wasn't there) still shows when we decide to both sides", () => {
    // declutter_delivery_on_task_event pickup_no_show inserts reporter_side 'helpr', reason 'no_show' and never sets the
    // handover's no_show_reported_at, so no 24-hour answer rule runs: an admin decides it, and both sides see by when.
    const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
    const helprNoShow = { id: "p3", order_id: "o3", reporter_side: "helpr" as const, reason: "no_show" as const, decide_by: soon };
    const seller = render(<ProblemOpenNote problem={helprNoShow} side="seller" />);
    expect(seller.container.querySelector("[data-problem-decide-by]")!.textContent).toMatch(/^We usually decide within 2 days, by .+ Add your side before then so we can read it\.$/);
    cleanup();
    const buyer = render(<ProblemOpenNote problem={helprNoShow} side="buyer" />);
    expect(buyer.container.querySelector("[data-problem-decide-by]")!.textContent).toMatch(/^We usually decide within 2 days, by .+ Add your side before then so we can read it\.$/);
  });

  it("FTU-1164: the 'Your delivery fell through' notice names the delivery refund and the item refund, less the card cost", () => {
    // The newest definition of the function that sends the notice (FTU-0850 restated other functions of its file later).
    const def = newestFunction("declutter_delivery_on_task_event");
    expect(def.file).toBe("20261211170000_declutter_no_helpr_becomes_a_meetup.sql");
    const sql = blankSqlComments(def.body);
    const at = sql.indexOf("'Your delivery fell through'");
    expect(at).toBeGreaterThan(0);
    const notice = sql.slice(at, sql.indexOf("'/declutter?tab=buying'", at));
    expect(notice).toContain("No Helpr could deliver %s in time, so this sale is cancelled. $%s for delivery comes back in full, and $%s for the item%s.");
    expect(notice).toContain("to_char(o.delivery_cents / 100.0, 'FM999990.00')");
    expect(notice).toContain("(v_out->>'refund_cents')::integer");
    expect(notice).toContain("' (less the card cost)'");
    expect(notice).not.toMatch(/most of the rest|\bfees?\b|card network/i);
    // The close runs before the notice, so the item amount is the one it records.
    expect(sql.lastIndexOf("v_out := public.declutter_close_paid_order(o.id, 'admin_no_fault'", at)).toBeGreaterThan(sql.lastIndexOf("IF o.paid_at + interval '7 days'", at));
  });

  it("FTU-0820 review: the decide-by date is Spanish for a Spanish member", async () => {
    setLang("es");
    await ensureLangLoaded();
    const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
    const problem = { id: "p3", order_id: "o3", reporter_side: "buyer" as const, reason: "damaged" as const, decide_by: soon };
    for (const side of ["buyer", "seller"] as const) {
      const r = render(<ProblemOpenNote problem={problem} side={side} />);
      const line = r.container.querySelector("[data-problem-decide-by]")!.textContent ?? "";
      expect(line).toMatch(/^Por lo general decidimos en 2 días, para el /);
      expect(line).not.toMatch(/Mon|Tue|Wed|Thu|Fri|Sat|Sun|\b[AP]M\b/);
      expect(line).toMatch(/(lun|mar|mié|jue|vie|sáb|dom)/);
      cleanup();
    }
  });

  it("FTU-0820 review: the side that did not report stops being asked to add its side once it has", () => {
    const soon = new Date(Date.now() + 24 * 3600_000).toISOString();
    const problem = { id: "p4", order_id: "o4", reporter_side: "buyer" as const, reason: "damaged" as const, decide_by: soon };
    const owed = render(<ProblemOpenNote problem={problem} side="seller" />);
    expect(owed.container.querySelector("[data-problem-decide-by]")!.textContent).toMatch(/Add your side before then/);
    cleanup();
    const added = render(<ProblemOpenNote problem={problem} side="seller" otherSideAdded />);
    const line = added.container.querySelector("[data-problem-decide-by]")!.textContent ?? "";
    expect(line).toMatch(/^We usually decide within 2 days, by /);
    expect(line).not.toMatch(/Add your side/);
    cleanup();
    // The order card reads the other side from the same problem read as the sides box (other_side_at / other_side_note).
    const views = code("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(code("src/components/declutter/useOrderProblemRow.ts")).toMatch(/row\.other_side_at \|\| row\.other_side_note/);
    expect(views).toContain("useOrderProblemRow(order.orderId, order.side, problem)");
    expect(views.match(/otherSideAdded=\{otherSideAdded\}/g)?.length).toBe(2);
  });

  it("DEC-204: after a Helpr's 'the seller wasn't there' the admin can send it to another Helpr, and both sides read it", async () => {
    // The server: a new admin RPC, only for a Helpr's no-show report on a delivery not picked up, that reopens the task.
    const f = "supabase/migrations/20261207034903_declutter_admin_redeliver_after_seller_no_show.sql";
    const sql = blankSqlComments(readFileSync(resolve(REPO, f), "utf8"));
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.declutter_admin_redeliver_problem\(p_problem_id uuid, p_fault text, p_strike boolean,\s+p_note text\)/);
    expect(sql).toContain("NOT public.has_role(v_uid, 'admin')");
    expect(sql).toContain("IF p.reporter_side IS DISTINCT FROM 'helpr' OR p.reason IS DISTINCT FROM 'no_show'");
    expect(sql).toContain("v_task.status <> 'accepted' OR o.status <> 'paid'");
    // Reopened in place, never through helpr_task_reopen: that fires helpr_task_source_event 'released', which tells
    // buyer and seller "Your Helpr can't make it" on top of the decision's own notices (review fix).
    expect(sql).not.toMatch(/helpr_task_reopen\(|helpr_task_source_event\(/);
    expect(sql).toContain("WHERE id = v_task.id AND status = 'accepted';");
    // Logged with no actor, so no back-out counter (actor_id = caller) counts it for the Helpr or the admin.
    expect(sql).toContain("PERFORM public.helpr_task_log(v_task.id, 'released', NULL, 'admin_redeliver:");
    expect(sql).toContain("decision IN ('refund_buyer', 'pay_seller', 'delivery_damage', 'refund_part', 'redeliver')");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.declutter_admin_redeliver_problem(uuid, text, boolean, text) FROM PUBLIC, anon;");
    // No money moves: nothing closes, refunds or pays the order.
    expect(sql).not.toMatch(/declutter_close_paid_order|declutter_complete_handover|declutter_delivery_refund/);
    // The admin card offers it only on a Helpr's no-show report.
    const card = code("src/components/admin/settings/DeclutterProblemsCard.tsx");
    expect(card).toContain('{row.reporter_side === "helpr" && row.reason === "no_show" && helprNeverPickedUp && (');
    expect(card).toContain("<DeclutterRedeliver problemId={row.id} fault={sentFault} strike={strike}");
    // The button: refused for the buyer's or the Helpr's fault, sends the seller's fault with its strike.
    h.redeliver = [];
    const off = wrap(<DeclutterRedeliver problemId="p9" fault="buyer" strike={false} note={null} busy={false} />);
    expect((screen.getByRole("button", { name: "Send it to another Helpr" }) as HTMLButtonElement).disabled).toBe(true);
    off.unmount();
    wrap(<DeclutterRedeliver problemId="p9" fault="seller" strike note="late" busy={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Send it to another Helpr" }));
    // FTUD-216: nothing is sent before the confirm, which says the seller gets a strike.
    expect(h.redeliver).toEqual([]);
    expect(await screen.findByText(/The seller gets a strike\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yes, send it" }));
    await vi.waitFor(() => expect(h.redeliver).toEqual([["p9", "seller", true, "late"]]));
    cleanup();
    // Buyer and seller read what was decided on the order card, in English and Spanish.
    expect(enDeclSell["dpr.dec.redeliver.buyer"]).toBe("The sale goes ahead, and the delivery is back up for another Helpr. Your money waits until it's delivered.");
    expect(enDeclSell["dpr.dec.redeliver.seller"]).toBe("The sale goes ahead with another Helpr. You'll be told the new pickup time.");
    expect(esDeclSell["dpr.dec.redeliver.buyer"]).toMatch(/otro Helpr/);
    expect(esDeclSell["dpr.dec.redeliver.seller"]).toMatch(/otro Helpr/);
    expect(code("src/components/declutter/DeclutterProblemSides.tsx")).toContain('redeliver: { buyer: "dpr.dec.redeliver.buyer", seller: "dpr.dec.redeliver.seller" },');
  });
});
