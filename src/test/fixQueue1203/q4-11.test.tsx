/**
 * Fix queue 12-03, packets Q4-11 + Q4-62 (Declutter: Helpr delivery and seller delivers, DeclutterDeliveryViews). One
 * test per finding, each named by its id (merged repeats share their finding's test).
 *
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |       if (idSheetOpened(err)) { |       if (false) {
 * @mutate src/lib/helprTasks/errorCopy.ts |   return typeof code === "string" && code.trim() === "helper_identity_unverified"; |   return false;
 * @mutate src/components/declutter/RouteSuggestions.tsx |     return withTaskId ? <p className="text-ds-13 text-muted-foreground" role="status" data-route-suggestions-none=""> |     return false ? <p className="text-ds-13 text-muted-foreground" role="status" data-route-suggestions-none="">
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |     case "held_for_review":\n      return tl("ddv.q4.payHeld"); |     case "held_for_review":\n      return "Delivered. Your pay is on its way.";
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       : tl("ddv.q4.sellerFinding", { when: when(v.open_until) }); |       : "Finding a Helpr. You'll be told the pickup time.";
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       {inHand && showMine && yourDeliveries} |       {false && yourDeliveries}
 * @mutate src/components/declutter/SellerHandedOver.tsx | variant="primary" size="sm" className="text-ds-13 font-semibold" disabled={handed.isPending} | variant="outline" size="sm" className="text-ds-13 font-semibold" disabled={handed.isPending}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       {at !== undefined && !inCard && <StepTracker | {at !== undefined && <StepTracker
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |   const [picking, setPicking] = useState(restored !== null); |   const [picking, setPicking] = useState(true);
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | (vehicle.isSuccess \|\| vehicle.isError)) setVehicleFirst(vehicle.isError ? true : !vehicle.data?.has_car); | vehicle.isSuccess) setVehicleFirst(!vehicle.data?.has_car);
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |   const verified = !!me && identityView(me.idv_status) === "verified"; |   const verified = true;
 * @mutate src/lib/helprTasks/deliverIdStep.ts |   return useIdentityCheckOnStore() ? "ddv.q4.howBodyId" : "ddv.howBody"; |   return "ddv.howBody";
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       {!inCard && <p className="text-ds-13">{line}</p>} |       {<p className="text-ds-13">{line}</p>}
 * @mutate src/lib/declutter/deliveryHeadStep.ts |   if (task.status === "open" && task.open_until) return | if (false) return
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |   return t.payout_status != null && typeof t.amount_cents === "number" ? t.amount_cents : t.take_home_cents; |   return t.take_home_cents;
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |               {tl("ddw.open.accept")} |               Accept delivery
 * @mutate src/components/declutter/GoOnlineCard.tsx | <h2 className="text-base font-semibold">{tl("ddw.on.title")}</h2> | <h2 className="text-base font-semibold">Go online for deliveries</h2>
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |     line = tr("ddw.v.unfilled"); |     line = "No Helpr took this delivery. What you paid for delivery was refunded.";
 * @mutate src/components/declutter/DeliveryRoute.tsx | <h2 className="text-base font-semibold">{t("ddw.route.title")}</h2> | <h2 className="text-base font-semibold">Your route</h2>
 * @mutate src/lib/declutter/cantFinishWords.ts |       return t("ddv.q11.cfRetry", { who }); |       return `${who} is trying the delivery once more.`;
 * @mutate src/components/declutter/DeliveryTalk.tsx | <SheetHero title={tr("ddw.talk.title")} /> | <SheetHero title="Message about this delivery" />
 * @mutate src/components/declutter/BuyingOrders.tsx | view.facts.handover === "delivery" && !view.facts.cancelled && !view.facts.done && orderStepAt(view.facts) <= 1 && <p | false && <p
 * @mutate src/components/declutter/HelprComing.tsx |         {done && <span className="text-muted-foreground" data-helpr-deliveries-done="">· {done}</span>}\n |
 * @mutate src/components/declutter/HelprComing.tsx | n === 0 ? tl("ddv.q411.doneFirst") | n === 0 ? null
 * @mutate supabase/migrations/20261209210500_task_view_end_reason.sql | WHERE d.helpr_id = t.helpr_id AND d.status = 'confirmed'\n | WHERE d.helpr_id = t.helpr_id\n
 * @mutate supabase/migrations/20261209210500_task_view_end_reason.sql | (SELECT CASE WHEN s.review_count > 0 AND s.avg_rating IS NOT NULL | (SELECT CASE WHEN true
 * @mutate src/components/declutter/HelprComing.tsx |         {stars && <span className="text-muted-foreground" data-helpr-rating="">· {stars}</span>}\n |
 * @mutate src/components/declutter/HelprComing.tsx | r.count === 1 ? "ddv.q411.starsOne" : "ddv.q411.stars" | "ddv.q411.stars"
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({
  view: null as unknown,
  open: [] as unknown[],
  mine: [] as unknown[],
  vehicle: null as unknown,
  vehicleError: false,
  calls: [] as unknown[][],
  accept: null as null | ((...a: unknown[]) => Promise<void>),
  suggest: null as null | (() => Promise<unknown>),
  rpc: null as null | { data: unknown; error: { message: string } | null },
  sheetOpens: true,
  sheetCalls: [] as string[],
  idv: null as string | null,
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/noHelpr", () => ({ fetchHelprNoShowReport: async () => null, fetchNoHelprChoice: async () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({ useHiredPayoutPrompt: () => ({ open: false, offer: async () => true, close: () => {} }) }));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/integrations/supabase/client", () => {
  // FTU-0754: useMyIdentityProfile reads the signed-in member's profiles.idv_status (the ID sheet's own source).
  const profileRead = { select: () => profileRead, eq: () => profileRead, maybeSingle: async () => ({ data: { idv_status: state.idv, is_seed: false }, error: null }) };
  return { supabase: { rpc: async () => state.rpc, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => profileRead } };
});
vi.mock("@/lib/identityCheck", async () => {
  const real = await vi.importActual<typeof import("@/lib/identityCheck")>("@/lib/identityCheck");
  return { ...real, openIdentityCheck: (r: string) => { state.sheetCalls.push(r); return state.sheetOpens; } };
});
vi.mock("@/lib/helprTasks/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
  return {
    ...real,
    realAcceptTask: real.acceptTask,
    fetchTaskView: async () => state.view,
    fetchOpenTasks: async () => state.open,
    fetchMyTasks: async () => state.mine,
    fetchMyRoute: async () => ({ stops: [], miles: 1, drive_minutes: 0, finish_at: null }),
    fetchRouteSuggestions: async () => (state.suggest ? state.suggest() : { suggestions: [], reason: "none_near" }),
    fetchMyVehicle: async () => { if (state.vehicleError) throw new Error("network down"); return state.vehicle; },
    fetchOpenCount: async () => null,
    fetchTaskPickupWindows: async () => null,
    fetchSamePickupSlot: async () => null,
    taskPhotoUrl: async (p: string) => `https://signed.test/${p}`,
    acceptTask: async (...a: unknown[]) => { state.calls.push(["accept", ...a]); if (state.accept) await state.accept(...a); },
    releaseTask: async () => ({ result: "released", strike: false }),
    markHandedOver: async () => ({ result: "handed_over" }),
    confirmReceived: async () => {},
  };
});
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { toast } from "sonner";
import * as api from "@/lib/helprTasks/api";
import { DeliverView, OrderDeliveryPanel, confirmedPayLine, myTaskPayCents } from "@/components/declutter/DeclutterDeliveryViews";
import { DeliverExplainer } from "@/components/declutter/DeclutterDeliverExplainer";
import { BuyerOrderHead } from "@/components/declutter/BuyingOrders";
import { deliveryHeadStep } from "@/lib/declutter/deliveryHeadStep";
import { closeIdentityCheck } from "@/lib/identityCheck";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import type { TaskView } from "@/lib/helprTasks/api";
import { RouteSuggestions } from "@/components/declutter/RouteSuggestions";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeliverId } from "@/lib/i18n/enDeliverId";
import { esDeliverId } from "@/lib/i18n/esDeliverId";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { esIdentity } from "@/lib/i18n/esIdentity";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { sellerPayoutRule } from "@/lib/declutter/sellerPayoutRule";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import ts from "typescript";
import { cantFinishLine } from "@/lib/declutter/cantFinishWords";
import { HelprComing } from "@/components/declutter/HelprComing";

const realAcceptTask = (api as unknown as { realAcceptTask: typeof api.acceptTask }).realAcceptTask;

function show(el: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{el}</QueryClientProvider>);
}
const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const VIEW = {
  task_id: "t1", source_kind: "declutter_delivery", source_id: "o1", role: "customer", status: "open", size: "large",
  title: "Oak rocking chair", pickup_area: "Mid-City", dropoff_area: "Baker, LA", trip_miles: 9,
  take_home_cents: null, pay_cents: null, fee_cents: null, open_until: "2099-10-18T15:00:00Z", latest_pickup_at: "2099-10-23T15:00:00Z",
  pickup_slot_start: null, accepted_at: null, picked_up_at: null, delivered_at: null, confirmed_at: null, confirmed_by: null,
  helpr_first_name: null, pickup_address: null, pickup_lat: null, pickup_lng: null, dropoff_address: null, dropoff_lat: null,
  dropoff_lng: null, pickup_photo_path: null, dropoff_photo_path: null, problem_open: false, handed_over_at: null,
};
const OPEN = {
  task_id: "t9", source_kind: "declutter_delivery", size: "small", title: "Lamp", pickup_area: "Mid-City",
  dropoff_area: "Baker, LA", trip_miles: 9, miles_to_pickup: 3, take_home_cents: 2620, open_until: "2099-10-18T15:00:00Z",
  latest_pickup_at: "2099-10-23T15:00:00Z",
};
const MINE = { task_id: "t1", size: "small", title: "Rug", pickup_area: "A", dropoff_area: "B", trip_miles: 2, take_home_cents: 1000, pickup_slot_start: null };

beforeEach(() => {
  state.view = null;
  state.open = [];
  state.mine = [];
  state.vehicle = { has_car: true, has_truck: false, second_person: false, photo_path: null };
  state.vehicleError = false;
  state.calls = [];
  state.accept = null;
  state.suggest = null;
  state.rpc = null;
  state.sheetOpens = true;
  state.sheetCalls = [];
  state.idv = null;
  setIdentityCheckOn(false);
  sessionStorage.clear();
  vi.mocked(toast).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("Q4-11: Helpr delivery and seller delivers", () => {
  it("FTU-0975: an unverified Helpr's accept (helper_identity_unverified) opens the ID sheet and says the sheet answers it", async () => {
    state.rpc = { data: null, error: { message: "helper_identity_unverified" } };
    const err = await realAcceptTask("t9", "2099-10-20T15:00:00Z").catch((e: unknown) => e);
    expect(state.sheetCalls).toEqual(["deliver"]);
    expect(api.idSheetOpened(err)).toBe(true);
    // The sheet could not open: the caller's toast is the only answer, so it must still show.
    state.sheetOpens = false;
    const err2 = await realAcceptTask("t9", "2099-10-20T15:00:00Z").catch((e: unknown) => e);
    expect(api.idSheetOpened(err2)).toBe(false);
    // Any other refusal never opens the sheet.
    state.sheetCalls = [];
    state.rpc = { data: null, error: { message: "vehicle_needs_car" } };
    expect(api.idSheetOpened(await realAcceptTask("t9", "2099-10-20T15:00:00Z").catch((e: unknown) => e))).toBe(false);
    expect(state.sheetCalls).toEqual([]);
  });

  it("FTU-0754: taking a delivery that opens the ID sheet shows no red toast, and the picked time comes back after the check", async () => {
    state.open = [OPEN];
    state.accept = async () => { throw Object.assign(new Error("helper_identity_unverified"), { idSheetOpened: true }); };
    const first = show(<DeliverView />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose a pickup time" }));
    fireEvent.change(await screen.findByLabelText(/Pickup time \(inside/), { target: { value: "2099-10-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept delivery" }));
    await waitFor(() => expect(state.calls[0]?.[0]).toBe("accept"));
    const iso = state.calls[0]?.[2] as string;
    await waitFor(() => expect(sessionStorage.getItem("lh-deliver-pending-pick")).toContain(iso));
    expect(toast.error).not.toHaveBeenCalled();
    // Closing the sheet without verifying never says "You're verified".
    closeIdentityCheck();
    await new Promise((r) => setTimeout(r, 20));
    expect(toast).not.toHaveBeenCalledWith("You're verified. Tap Accept delivery to take it.");
    first.unmount();
    // Back from Stripe (the web reloads) and the ID status read says verified: the card opens with that time picked,
    // and says what is left.
    state.calls = [];
    state.accept = null;
    state.idv = "verified";
    show(<DeliverView />);
    const take = await screen.findByRole("button", { name: "Accept delivery" });
    expect(take).toBeEnabled();
    await waitFor(() => expect(toast).toHaveBeenCalledWith("You're verified. Tap Accept delivery to take it."));
    expect(sessionStorage.getItem("lh-deliver-pending-pick")).toBeNull();
    fireEvent.click(take);
    await waitFor(() => expect(state.calls[0]).toEqual(["accept", "t9", iso]));
  });

  it("FTU-0754: back on the tab without a verified ID, the time is kept and nothing claims they are verified", async () => {
    state.open = [OPEN];
    for (const idv of [null, "pending", "processing"]) {
      state.idv = idv;
      vi.mocked(toast).mockClear();
      sessionStorage.setItem("lh-deliver-pending-pick", JSON.stringify({ taskId: "t9", iso: "2099-10-20T15:00:00.000Z" }));
      const view = show(<DeliverView />);
      expect(await screen.findByRole("button", { name: "Accept delivery" })).toBeEnabled();
      await new Promise((r) => setTimeout(r, 30));
      expect(toast, String(idv)).not.toHaveBeenCalledWith("You're verified. Tap Accept delivery to take it.");
      expect(sessionStorage.getItem("lh-deliver-pending-pick"), String(idv)).toContain("2099-10-20T15:00:00.000Z");
      view.unmount();
    }
  });

  it("FTU-0754: 'How deliveries work' says a delivery Helpr shows a photo ID once, while the ID check is on", () => {
    expect(enDeliverId["ddv.q4.howBodyId"]).toContain("and a photo ID: Stripe checks it once, with a selfie, when you take your first delivery (about 2 minutes)");
    expect(esDeliverId["ddv.q4.howBodyId"]).toContain("identificación con foto");
    setIdentityCheckOn(true);
    const on = show(<DeliverExplainer />);
    expect(document.querySelector("[data-deliver-how-body]")?.textContent).toBe(enDeliverId["ddv.q4.howBodyId"]);
    on.unmount();
    // Switch off (no ID check anywhere): the old words, with no ID promised.
    setIdentityCheckOn(false);
    show(<DeliverExplainer />);
    expect(document.querySelector("[data-deliver-how-body]")?.textContent).toBe(enDeclSell["ddv.howBody"]);
  });

  it("FTU-0754: any other accept failure still shows its toast", async () => {
    state.open = [OPEN];
    state.accept = async () => { throw new Error("vehicle_needs_car"); };
    show(<DeliverView />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose a pickup time" }));
    fireEvent.change(await screen.findByLabelText(/Pickup time \(inside/), { target: { value: "2099-10-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept delivery" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(sessionStorage.getItem("lh-deliver-pending-pick")).toBeNull();
  });

  it("FTU-1295: the delivery ID sheet says who Stripe is and why, and the route suggestion's accept skips the toast too", () => {
    expect(enIdentity["idv.lead.deliver"]).toBe("Before you take a delivery, Stripe, our payments partner, checks a photo ID and a selfie, so sellers and buyers know who's coming to their door.");
    expect(esIdentity["idv.lead.deliver"]).toContain("nuestro socio de pagos");
    expect(src("src/components/declutter/RouteSuggestions.tsx")).toContain("onError: (err) => { if (!idSheetOpened(err)) toast.error(declutterErrorMessage(err)); },");
  });

  it("FTU-0977 + FTU-1154: the I got it sheet says the Helpr is paid now and the seller 24 hours later", async () => {
    state.view = { ...VIEW, status: "delivered", delivered_at: "2026-10-17T21:00:00Z", helpr_first_name: "Hank" };
    show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    fireEvent.click(await screen.findByRole("button", { name: "I got it" }));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Tapping I got it pays the Helpr. The seller is paid 24 hours later, so you can still ask them for a refund until then.");
    expect(sheet).not.toHaveTextContent(/the Helpr and the seller are paid/);
  });

  it("DEC-212: the seller's picked-up line and the seller-delivery settings use the one payout rule", async () => {
    state.view = { ...VIEW, role: "pickup_contact", status: "picked_up", picked_up_at: "2026-10-29T01:09:00Z", helpr_first_name: "Hallie", handed_over_at: "2026-10-29T01:05:00Z" };
    show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
    expect(await screen.findByText(/^Hallie picked it up\. You're paid 24 hours after the buyer taps "I got it", unless they ask for a refund\. If the Helpr leaves it and the buyer says nothing, you're paid about 48 hours after the drop-off\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/You're paid when the buyer has it/)).toBeNull();
    const settings = src("src/components/declutter/SellerDeliverySettings.tsx");
    // Q4-02 (DEC-216 / DEC-357) moved the note into the dictionary (lp.sd.note, English and Spanish); its English
    // still ends with the one rule, word for word.
    // FTUD-344: the note is now three bullets; the last is the one rule, word for word.
    expect(settings).toContain('<li>{t("lp.sd.note3")}</li>');
    expect(enListingParts["lp.sd.note2"]).toBe("A booked delivery can't be cancelled, and either of you can move it once. If you don't come, the buyer can say it wasn't delivered, and if you don't answer within 24 hours they get everything back.");
    expect(enListingParts["lp.sd.note3"]).toBe(sellerPayoutRule("seller_delivery"));
    expect(settings).not.toContain("You're paid with the item, when the buyer has it.");
    expect(enListingParts["lp.sd.note1"] + enListingParts["lp.sd.note2"]).not.toContain("You're paid with the item, when the buyer has it.");
  });

  it("DEC-212 (review): a Spanish seller reads the picked-up line all in Spanish", async () => {
    expect(enDeclSell["ddv.q4.ruleDelivery"]).toBe(sellerPayoutRule("delivery"));
    expect(esDeclSell["ddv.q4.ruleDelivery"]).toBe("Se le paga 24 horas después de que el comprador toque \"Lo recibí\", a menos que pida un reembolso. Si el Helpr lo deja y el comprador no dice nada, se le paga unas 48 horas después de la entrega.");
    state.view = { ...VIEW, role: "pickup_contact", status: "picked_up", picked_up_at: "2026-10-29T01:09:00Z", helpr_first_name: "Hallie", handed_over_at: "2026-10-29T01:05:00Z" };
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
      expect(await screen.findByText(`Hallie lo recogió. ${esDeclSell["ddv.q4.ruleDelivery"]}`)).toBeInTheDocument();
      expect(screen.queryByText(/You're paid/)).toBeNull();
    } finally {
      __resetLangForTests();
    }
  });

  it("DEC-212 (review): the seller's 'Picked up' notice and overdue nudge say the same payout rule on the server", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    const rule = "You''re paid 24 hours after the buyer taps \"I got it\", unless they ask for a refund. If the Helpr leaves it and the buyer says nothing, you''re paid about 48 hours after the drop-off.";
    for (const fn of ["declutter_delivery_on_task_event", "declutter_delivery_still_in_hand"]) {
      const body = defs.get(fn)?.stmt ?? "";
      expect(body, fn).toContain(rule);
      expect(body, fn).not.toMatch(/You''re paid (when|once) the buyer has it/);
    }
  });

  it("FTU-1163 (review): the damaged-delivery line reads plainly in both languages", () => {
    expect(enDeclBuy["dbuy.q4.dDamaged"]).toBe("Louisiana Helpr found this item was damaged on the way. What happens to your money shows on this order.");
    expect(esDeclPanels["dbuy.q4.dDamaged"]).toBe("Louisiana Helpr determinó que el artículo se dañó en el camino. Lo que pasa con su dinero aparece en este pedido.");
  });

  it("DEC-213: the seller waiting for a Helpr is told the deadline and what happens if nobody takes it", async () => {
    state.view = { ...VIEW, role: "pickup_contact", status: "open" };
    show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
    expect(await screen.findByText(/^Finding a Helpr\. You'll be told the pickup time\. If no Helpr takes it by .+, the buyer picks it up or meets you instead, or cancels and the item goes back on sale\.$/)).toBeInTheDocument();
  });

  it("DEC-205: 'Deliveries on the way' always answers: checking, none on the way, or an error with Retry", async () => {
    let release: (v: unknown) => void = () => {};
    state.suggest = () => new Promise((r) => { release = r; });
    const a = show(<RouteSuggestions withTaskId="t9" />);
    expect(await screen.findByText("Checking…")).toBeInTheDocument();
    release({ suggestions: [], reason: "none_near" });
    expect(await screen.findByText("No other deliveries on this way right now.")).toBeInTheDocument();
    a.unmount();
    state.suggest = async () => { throw new Error("boom"); };
    show(<RouteSuggestions withTaskId="t9" />);
    expect(await screen.findByText("We couldn't check for deliveries on the way.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  });

  it("DEC-206: a finished delivery's pay line follows every payout status, and shows no figure when nothing is sent", async () => {
    expect(confirmedPayLine("nothing_due")).toBe("Delivered. This pay covered what you owed, so nothing is sent.");
    expect(confirmedPayLine("held_for_review")).toBe("Delivered. Your pay is on hold while our team checks something.");
    expect(confirmedPayLine("settled_by_hand")).toBe("Delivered and paid.");
    expect(confirmedPayLine("succeeded")).toBe("Delivered and paid.");
    expect(confirmedPayLine("pending")).toBe("Delivered. Your pay is on its way.");
    state.mine = [{ ...MINE, status: "confirmed", payout_status: "nothing_due" }];
    show(<DeliverView />);
    expect(await screen.findByText("Delivered. This pay covered what you owed, so nothing is sent.")).toBeInTheDocument();
    expect(screen.getByText("Rug").closest("li")?.textContent).not.toMatch(/for you/);
  });

  it("DEC-206: once the payout row exists the card shows what it really sends (after debt and the setup fee), the take-home before", async () => {
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: null, amount_cents: null })).toBe(1000);
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: null })).toBe(1000);
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: "pending", amount_cents: 800 })).toBe(800);
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: "held_for_review", amount_cents: 500 })).toBe(500);
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: "settled_by_hand", amount_cents: 800 })).toBe(800);
    // An app reading the old function (no column yet) keeps the take-home.
    expect(myTaskPayCents({ take_home_cents: 1000, payout_status: "pending" })).toBe(1000);
    state.mine = [{ ...MINE, status: "confirmed", payout_status: "pending", amount_cents: 800 }];
    show(<DeliverView />);
    await screen.findByText("Rug");
    const line = (re: RegExp) => [...document.querySelectorAll("p")].some((p) => re.test(p.textContent ?? ""));
    await waitFor(() => expect(line(/\$8 for you/)).toBe(true));
    expect(line(/\$10 for you/)).toBe(false);
    // The server sends it: helpr_my_tasks returns the payout row's amount_cents (PGlite: helprMyTasksPayoutAmount).
    // The newest definition (Q1-18's 20261206151858 adds end_reason after it).
    const mig = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("helpr_my_tasks")?.stmt ?? "";
    expect(mig).toContain("ended_at timestamptz, amount_cents integer");
    expect(mig).toMatch(/\n\s+p\.amount_cents,?\n/);
    expect(mig).toContain("LEFT JOIN public.helpr_task_payouts p ON p.task_id = t.id");
  });

  it("DEC-214: with a delivery in hand, Your deliveries sits above the open list", async () => {
    state.open = [OPEN];
    state.mine = [{ ...MINE, status: "accepted", pickup_slot_start: "2099-10-20T15:00:00Z", payout_status: null }];
    state.view = { ...VIEW, role: "helpr", status: "accepted", pickup_slot_start: "2099-10-20T15:00:00Z" };
    const { container } = show(<DeliverView />);
    await screen.findByText("Lamp");
    await screen.findByText("Rug");
    const labels = [...container.querySelectorAll("section[aria-label]")].map((e) => e.getAttribute("aria-label"));
    expect(labels.indexOf("Your deliveries")).toBeGreaterThan(-1);
    expect(labels.indexOf("Your deliveries")).toBeLessThan(labels.indexOf(enDeclSell["ddv.nearAria"]));
  });

  it("DEC-214: with nothing in hand, the open list still comes first", async () => {
    state.open = [OPEN];
    state.mine = [{ ...MINE, status: "confirmed", payout_status: "succeeded" }];
    const { container } = show(<DeliverView />);
    await screen.findByText("Lamp");
    await screen.findByText("Rug");
    const labels = [...container.querySelectorAll("section[aria-label]")].map((e) => e.getAttribute("aria-label"));
    expect(labels.indexOf("Your deliveries")).toBeGreaterThan(labels.indexOf(enDeclSell["ddv.nearAria"]));
  });

  it("DEC-215: the seller's Helpr-pickup card has one main button, Handed over, and one row of text buttons", async () => {
    state.view = { ...VIEW, role: "pickup_contact", status: "accepted", helpr_first_name: "Yusef", pickup_slot_start: "2099-10-20T15:00:00Z" };
    show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" problemForm />);
    const handed = await screen.findByRole("button", { name: "Handed over" });
    expect(handed.className).toMatch(/bg-primary|primary/);
    expect(screen.getByText("Hand it to Yusef at your door, or leave it out on your porch for them before then. If you hand it over in person, tap Handed over.")).toBeInTheDocument();
    const row = document.querySelector<HTMLElement>("[data-seller-delivery-actions]")!;
    expect(row.className).toContain("flex-wrap");
    for (const name of ["Move pickup time", "Message the Helpr and buyer"]) {
      const b = within(row).getByRole("button", { name });
      expect(b.className).not.toMatch(/(^|\s)border(\s|$)/);
    }
    // Only one button outside the row.
    const outside = screen.getAllByRole("button").filter((b) => !row.contains(b));
    expect(outside.map((b) => b.textContent)).toEqual(["Handed over"]);
  });

  it("DEC-226 + FTU-0980: a picked-up delivery's card has no second 'I can't deliver this'; it points to the route", async () => {
    state.mine = [{ ...MINE, status: "picked_up", payout_status: null }];
    state.view = { ...VIEW, role: "helpr", status: "picked_up", picked_up_at: "2026-10-30T12:00:00Z", stuck_stage: "waiting_fix", dropoff_address: "900 Far Rd" };
    show(<DeliverView />);
    expect(await screen.findByText("900 Far Rd")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drop-off steps are on your route" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I can't deliver this" })).toBeNull();
    expect(screen.queryByText(/Waiting on the buyer to fix it/)).toBeNull();
  });
});

describe("Q4-62: Helpr delivery and seller delivers (part 2)", () => {
  it("FTU-1163: inside an order card with its own tracker, the delivery panel draws no second tracker", async () => {
    state.view = { ...VIEW, status: "accepted", helpr_first_name: "Hank", pickup_slot_start: "2099-10-20T15:00:00Z", accepted_at: "2099-10-19T15:00:00Z" };
    const a = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" inCard />);
    await screen.findByText(/Mid-City to Baker, LA/);
    expect(screen.queryByRole("list", { name: /^Step \d of 3/ })).toBeNull();
    // No second status line either: the card head says where it stands.
    expect(screen.queryByText(/Hank picks it up from the seller/)).toBeNull();
    a.unmount();
    show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    expect(await screen.findByRole("list", { name: /^Step 1 of 3/ })).toBeInTheDocument();
    expect(screen.getByText(/Hank picks it up from the seller/)).toBeInTheDocument();
    expect(src("src/components/declutter/DeclutterHandoverViews.tsx")).toContain("problemForm={!problem} inCard={!!view} />");
  });

  it("FTU-1163: the card head's one line carries what only the panel said (deadline, can't-finish, self-confirm, damaged)", () => {
    const tv = (over: Partial<TaskView>) => ({ ...VIEW, ...over }) as unknown as TaskView;
    expect(deliveryHeadStep(null)).toBeNull();
    const open = deliveryHeadStep(tv({ status: "open" }));
    expect(open?.text).toMatch(/^Finding a Helpr to bring it\. If nobody takes it by .+, what you paid for delivery comes back and you pick it up or meet the seller instead\.$/);
    const stuck = deliveryHeadStep(tv({ status: "picked_up", helpr_first_name: "Hank", stuck_stage: "waiting_fix", stuck_fix_by: "2099-10-20T15:00:00Z" } as Partial<TaskView>));
    expect(stuck).toMatchObject({ who: "you" });
    expect(stuck?.text).toMatch(/^Hank can't finish this delivery yet\. Fix it by /);
    expect(deliveryHeadStep(tv({ status: "picked_up", helpr_first_name: "Hank" }))).toBeNull();
    expect(deliveryHeadStep(tv({ status: "delivered", delivered_at: "2099-10-17T21:00:00Z" }))?.text).toMatch(/^Tap I got it once you have it\. If something is wrong, report a problem before .+\. After that it counts as received\.$/);
    expect(deliveryHeadStep(tv({ status: "failed", end_reason: "damaged" }))?.text).toBe(enDeclBuy["dbuy.q4.dDamaged"]);
    expect(deliveryHeadStep(tv({ status: "accepted", pickup_slot_start: "2099-10-20T15:00:00Z" }))).toBeNull();
    for (const k of Object.keys(enDeclBuy).filter((x) => x.startsWith("dbuy.q4.")) as (keyof typeof enDeclBuy)[]) {
      expect((esDeclPanels as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclBuy[k], k).not.toMatch(/—/);
    }
  });

  it("FTU-1163: the head explains the 'Helpr found' step until the item is picked up", () => {
    const view = (facts: Record<string, unknown>) => ({ orderId: "o1", facts: { handover: "delivery", side: "buyer", ...facts }, bucket: "waiting", action: null,
      next: { who: "them", text: "Finding a Helpr to bring it." }, money: null, paidCents: null, noShow: false }) as unknown as Parameters<typeof BuyerOrderHead>[0]["view"];
    const a = render(<BuyerOrderHead view={view({})} open={false} onOpen={() => {}} onClose={() => {}} />);
    expect(screen.getByText("A Helpr is a local person who delivers for pay.")).toBeInTheDocument();
    a.unmount();
    render(<BuyerOrderHead view={view({ done: true })} open={false} onOpen={() => {}} onClose={() => {}} />);
    expect(screen.queryByText("A Helpr is a local person who delivers for pay.")).toBeNull();
  });

  it("FTU-1272: each open delivery folds its pickup times behind one button, with no time read until it is opened", async () => {
    state.open = [OPEN, { ...OPEN, task_id: "t10", title: "Chair" }];
    show(<DeliverView />);
    await screen.findByText("Chair");
    expect(screen.getAllByRole("button", { name: "Choose a pickup time" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Accept delivery" })).toBeNull();
    expect(screen.queryByLabelText(/Pickup time \(inside/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Choose a pickup time" })[0]);
    const take = await screen.findByRole("button", { name: "Accept delivery" });
    expect(take).toBeDisabled();
    expect(screen.getByText("Pick a pickup time above.")).toBeInTheDocument();
  });

  it("FTU-1273: the accept toast's See it goes to the route, where the next photo step is", async () => {
    state.open = [OPEN];
    show(<DeliverView />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose a pickup time" }));
    fireEvent.change(await screen.findByLabelText(/Pickup time \(inside/), { target: { value: "2099-10-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept delivery" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const opts = vi.mocked(toast.success).mock.calls[0][1] as unknown as { action: { onClick: () => void } };
    const route = document.createElement("section");
    route.setAttribute("aria-label", "Your route");
    route.setAttribute("data-your-route", "");
    const scrolled = vi.fn();
    route.scrollIntoView = scrolled;
    document.body.appendChild(route);
    opts.action.onClick();
    expect(scrolled).toHaveBeenCalled();
    route.remove();
  });

  it("FTU-1278: a failed vehicle read still shows the vehicle form, with its error and Retry", async () => {
    state.vehicleError = true;
    show(<DeliverView />);
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  });

  it("FTU-1163 + FTU-1272 + DEC-205 + DEC-206 + DEC-213 + DEC-215 + DEC-226: every new string has its Spanish twin", () => {
    const keys = Object.keys(enDeclSell).filter((k) => k.startsWith("ddv.q4.")) as (keyof typeof enDeclSell)[];
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) {
      expect(esDeclSell[k], k).toBeTruthy();
      expect(enDeclSell[k], k).not.toMatch(/—/);
      expect(esDeclSell[k], k).not.toMatch(/—/);
    }
  });
});

/**
 * FTU-0990 + FTU-1269 (Q4-11): the Deliver tab and the delivery cards were half translated. Only the explainer, vehicle
 * form and list headings were in the dictionaries; every step after them was hard-coded English. The words now come
 * from enDeclDeliver / esDeclDeliver (and enDeclSell's ddv.q11.* for the shared line helpers).
 */
const DELIVERY_FILES = [
  "src/components/declutter/DeclutterDeliveryViews.tsx",
  "src/components/declutter/DeliverOpenTaskRow.tsx",
  "src/components/declutter/GoOnlineCard.tsx",
  "src/components/declutter/DeliveryRoute.tsx",
  "src/components/declutter/DeliveryRouteMap.tsx",
  "src/components/declutter/StopActions.tsx",
  "src/components/declutter/RouteSuggestions.tsx",
  "src/components/declutter/DeliveryCantFinish.tsx",
  "src/components/declutter/DeclutterNoHelpr.tsx",
  "src/components/declutter/DeliveryRaisePanel.tsx",
  "src/components/declutter/DeliveryTipPanel.tsx",
  "src/components/declutter/DeliveryTalk.tsx",
  "src/components/declutter/DeliveryLiveMap.tsx",
  "src/components/declutter/DeclutterAddHelpr.tsx",
  "src/components/declutter/DeliveryTaskPhotos.tsx",
  "src/components/declutter/useTaskSteps.ts",
  "src/components/declutter/SellerMoveHelprPickup.tsx",
  "src/lib/declutter/cantFinishWords.ts",
  "src/lib/declutter/stillInHand.ts",
];

/** Attributes a member reads or hears; their plain strings are always English left behind. */
const USER_ATTRS = new Set(["title", "label", "aria-label", "ariaLabel", "confirmLabel", "cancelLabel", "placeholder", "alt"]);
/** Attributes that never carry words (styling, ids, routes). */
const CODE_ATTRS = /^(className|data-|id$|htmlFor|to$|href|testId|variant|size|type|key|role|inputMode|target|rel|name|side|stage|aria-labelledby|aria-describedby)/;

/** Looks like a sentence or a phrase: mostly plain words, at least two of them. */
function prose(s: string): boolean {
  const words = s.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || /[{}<>=;]/.test(s)) return false;
  const plain = words.filter((w) => /^["'(]?[A-Za-z][A-Za-z']*[.,?!:)"']*$/.test(w) || w === "X");
  return plain.filter((w) => w !== "X").length >= 2 && plain.length / words.length >= 0.6;
}

/** Hard-coded English a member would read: JSX text, user-facing attributes, and sentence strings and templates. */
function englishLeft(source: string, file = "x.tsx"): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX);
  const hits: string[] = [];
  const skipped = (n: ts.Node): boolean => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) return true;
      if (ts.isJsxAttribute(p)) return CODE_ATTRS.test(p.name.getText(sf));
      if (ts.isCallExpression(p) && /^(console\.\w+|t|tl|tr|tw)$/.test(p.expression.getText(sf))) return true;
      if (ts.isNewExpression(p) && p.expression.getText(sf) === "Error") return true;
      if (ts.isPropertyAssignment(p) && /^(queryKey|meta)$/.test(p.name.getText(sf))) return true;
    }
    return false;
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) {
      const s = n.getText(sf).trim();
      if (/[A-Za-z]{2,}/.test(s)) hits.push(s);
    } else if (ts.isJsxAttribute(n) && USER_ATTRS.has(n.name.getText(sf)) && n.initializer && ts.isStringLiteral(n.initializer) && /[A-Za-z]{2,}/.test(n.initializer.text)) {
      hits.push(n.initializer.text);
    } else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !ts.isJsxAttribute(n.parent) && prose(n.text) && !skipped(n)) {
      hits.push(n.text);
    } else if (ts.isTemplateExpression(n)) {
      const text = [n.head.text, ...n.templateSpans.map((sp) => ` X ${sp.literal.text}`)].join("");
      if (prose(text) && !skipped(n)) hits.push(text);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

describe("Q4-11: the delivery flow reads Spanish in Spanish (FTU-0990 + FTU-1269)", () => {
  it("FTU-0990 + FTU-1269: no hard-coded English is left in the delivery screens and their line helpers", () => {
    // The scanner itself catches each shape it looks for.
    expect(englishLeft('const a = <p className="x">Your route</p>;')).toEqual(["Your route"]);
    expect(englishLeft('toast("Picked up. The buyer is told.");')).toHaveLength(1);
    expect(englishLeft("const f = (who: string) => `${who} is trying the delivery once more.`;")).toHaveLength(1);
    expect(englishLeft('const a = <ErrorState title="Retry" />;')).toEqual(["Retry"]);
    expect(englishLeft('const a = <p className="text-sm font-semibold">{t("ddw.route.title")}</p>;')).toEqual([]);
    expect(englishLeft('const pill = "inline-flex min-h-9 items-center gap-1.5 rounded-full";')).toEqual([]);
    expect(DELIVERY_FILES.length).toBeGreaterThan(15);
    const left = DELIVERY_FILES.flatMap((f) => englishLeft(src(f), f).map((h) => `${f}: ${h}`));
    expect(left).toEqual([]);
  });

  it("FTU-0990 + FTU-1269: every delivery word has a Spanish twin, in plain words", () => {
    const keys = Object.keys(enDeclDeliver) as (keyof typeof enDeclDeliver)[];
    expect(keys.length).toBeGreaterThan(200);
    const same: string[] = [];
    for (const k of keys) {
      expect(esDeclDeliver[k], k).toBeTruthy();
      expect(`${enDeclDeliver[k]} ${esDeclDeliver[k]}`, k).not.toMatch(/—/);
      // Every {name} the English fills is filled in the Spanish too.
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
      expect(vars(esDeclDeliver[k]), k).toBe(vars(enDeclDeliver[k]));
      if (enDeclDeliver[k].length > 8 && esDeclDeliver[k] === enDeclDeliver[k]) same.push(k);
    }
    expect(same).toEqual([]);
    const q11 = Object.keys(enDeclSell).filter((k) => k.startsWith("ddv.q11.")) as (keyof typeof enDeclSell)[];
    expect(q11.length).toBeGreaterThan(10);
    for (const k of q11) expect(esDeclSell[k], k).toBeTruthy();
  });

  it("FTU-0990 + FTU-1269: a Spanish Helpr reads the open delivery card in Spanish, from its label to Accept", async () => {
    state.open = [OPEN];
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      const { container } = show(<DeliverView />);
      await screen.findByText("Lamp");
      // Q3-19 FTU-1298: a Declutter card carries no "Helpr delivery" label in either language (only a shop's names its source).
      expect(screen.queryByText(esDeclDeliver["ddw.open.kind"])).toBeNull();
      expect(screen.getByText(esDeclDeliver["ddw.size.small"])).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: esDeclSell["ddv.q4.chooseTime"] }));
      expect(await screen.findByRole("button", { name: esDeclDeliver["ddw.open.accept"] })).toBeInTheDocument();
      const text = `${container.textContent ?? ""} ${Array.from(container.querySelectorAll("[aria-label]")).map((e) => e.getAttribute("aria-label")).join(" ")}`;
      const english = Object.values(enDeclDeliver).filter((s) => s.length >= 8 && !s.includes("{"));
      expect(english.filter((s) => text.includes(s))).toEqual([]);
      expect(text).not.toMatch(/Accept delivery|Helpr delivery|What you're carrying|Pick up by/);
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-0990 + FTU-1269: a Spanish buyer reads the booked delivery panel and the can't-finish line in Spanish", async () => {
    state.view = { ...VIEW, status: "accepted", pickup_slot_start: "2099-10-20T15:00:00Z", accepted_at: "2099-10-19T15:00:00Z", helpr_first_name: "Yusef" };
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      const { container } = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
      expect(await screen.findByText(/^Yusef lo recoge donde el vendedor el /)).toBeInTheDocument();
      expect(screen.getByText(/^Yusef tomó la entrega/)).toBeInTheDocument();
      expect(container.textContent).not.toMatch(/picks it up|took the delivery|Large \(needs a truck\)/);
      const line = cantFinishLine({ ...(VIEW as unknown as TaskView), stuck_stage: "retrying" } as TaskView, "buyer", "Yusef");
      expect(line).toBe("Yusef está intentando la entrega una vez más.");
    } finally {
      __resetLangForTests();
    }
  });
});

describe("Q4-11: DEC-207 who is coming to the door", () => {
  it("DEC-207: helpr_task_view gives the buyer and the seller the Helpr's finished deliveries, never the Helpr, a candidate or across a block", () => {
    // Proof with the DB rules: src/test/pglite/taskViewHelprDeliveriesDone.pglite.mjs (MUTANT=roles, blocked, status each fail).
    const body = effectiveDefs(resolve(__dirname, "../../../supabase/migrations")).get("helpr_task_view")?.stmt ?? "";
    const key = body.slice(body.indexOf("'helpr_deliveries_done'"));
    expect(key.length, "helpr_task_view returns helpr_deliveries_done").toBeGreaterThan(30);
    expect(key).toMatch(/^'helpr_deliveries_done', CASE WHEN v_role IN \('customer', 'pickup_contact'\) AND t\.helpr_id IS NOT NULL\s+AND NOT public\.are_users_blocked\(v_uid, t\.helpr_id\) THEN/);
    // Test data never counts (land #5223): seed deliveries and those for a test customer are left out.
    expect(key).toMatch(/count\(\*\)::integer FROM public\.helpr_tasks d WHERE d\.helpr_id = t\.helpr_id AND d\.status = 'confirmed'\s+AND d\.is_seed IS NOT TRUE AND NOT public\.is_test_member\(d\.customer_id\)\) END\)/);
  });

  it("DEC-207: the seller and the buyer see how many deliveries the Helpr has done, in English and Spanish", async () => {
    const tv = (over: Record<string, unknown>) => ({ ...VIEW, status: "accepted", helpr_first_name: "Yusef", helpr_vehicle: "truck", ...over }) as unknown as TaskView;
    const shown = (over: Record<string, unknown>, side: "buyer" | "seller" = "seller") => {
      const { container, unmount } = render(<HelprComing v={tv(over)} side={side} />);
      const text = container.querySelector("[data-helpr-deliveries-done]")?.textContent ?? null;
      unmount();
      return text;
    };
    expect(shown({ helpr_deliveries_done: 12 })).toBe("· 12 deliveries done");
    expect(shown({ helpr_deliveries_done: 12 }, "buyer")).toBe("· 12 deliveries done");
    expect(shown({ helpr_deliveries_done: 1 })).toBe("· 1 delivery done");
    expect(shown({ helpr_deliveries_done: 0 })).toBe("· First delivery");
    // Older server (no key) or a blocked pair (null): nothing, never a made-up number.
    expect(shown({})).toBeNull();
    expect(shown({ helpr_deliveries_done: null })).toBeNull();
    for (const k of ["ddv.q411.doneFirst", "ddv.q411.doneOne", "ddv.q411.doneMany"] as const) {
      expect(enDeclSell[k], k).toBeTruthy();
      expect((esDeclSell as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclSell[k]).not.toMatch(/[—!]/);
    }
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      expect(shown({ helpr_deliveries_done: 12 })).toBe("· 12 entregas hechas");
      expect(shown({ helpr_deliveries_done: 0 })).toBe("· Primera entrega");
    } finally {
      __resetLangForTests();
    }
  });

  it("DEC-207: helpr_task_view gives the buyer and the seller the Helpr's public star rating, never the Helpr, a candidate or across a block", () => {
    // Proof with the DB rules: src/test/pglite/taskViewHelprRating.pglite.mjs (MUTANT=roles, blocked, zero each fail).
    const body = effectiveDefs(resolve(__dirname, "../../../supabase/migrations")).get("helpr_task_view")?.stmt ?? "";
    const key = body.slice(body.indexOf("'helpr_rating'"));
    expect(key.length, "helpr_task_view returns helpr_rating").toBeGreaterThan(30);
    expect(key).toMatch(/^'helpr_rating', CASE WHEN v_role IN \('customer', 'pickup_contact'\) AND t\.helpr_id IS NOT NULL\s+AND NOT public\.are_users_blocked\(v_uid, t\.helpr_id\) THEN/);
    // The same public rating the profile shows, and nothing (never a 0 rating) when there is no public review.
    expect(key).toMatch(/CASE WHEN s\.review_count > 0 AND s\.avg_rating IS NOT NULL\s+THEN jsonb_build_object\('avg', s\.avg_rating, 'count', s\.review_count\) END\s+FROM public\.get_public_profile_stats\(ARRAY\[t\.helpr_id\]\) s/);
  });

  it("DEC-207: the seller and the buyer see the Helpr's star rating, in English and Spanish, and nothing without a review", async () => {
    const tv = (over: Record<string, unknown>) => ({ ...VIEW, status: "accepted", helpr_first_name: "Yusef", ...over }) as unknown as TaskView;
    const shown = (over: Record<string, unknown>, side: "buyer" | "seller" = "seller") => {
      const { container, unmount } = render(<HelprComing v={tv(over)} side={side} />);
      const text = container.querySelector("[data-helpr-rating]")?.textContent ?? null;
      unmount();
      return text;
    };
    expect(shown({ helpr_rating: { avg: 4.75, count: 12 } })).toBe("· 4.8 stars, 12 reviews");
    expect(shown({ helpr_rating: { avg: 4.75, count: 12 } }, "buyer")).toBe("· 4.8 stars, 12 reviews");
    expect(shown({ helpr_rating: { avg: 5, count: 1 } })).toBe("· 5.0 stars, 1 review");
    // Older server (no key), no public review or a blocked pair (null): nothing, never a made-up rating.
    expect(shown({})).toBeNull();
    expect(shown({ helpr_rating: null })).toBeNull();
    expect(shown({ helpr_rating: { avg: null, count: 0 } })).toBeNull();
    for (const k of ["ddv.q411.stars", "ddv.q411.starsOne"] as const) {
      expect(enDeclSell[k], k).toBeTruthy();
      expect((esDeclSell as Record<string, string>)[k], k).toBeTruthy();
      expect(enDeclSell[k]).not.toMatch(/[—!]/);
    }
    try {
      setLang("es");
      await act(async () => { await ensureLangLoaded(); });
      expect(shown({ helpr_rating: { avg: 4.75, count: 12 } })).toBe("· 4.8 estrellas, 12 reseñas");
      expect(shown({ helpr_rating: { avg: 5, count: 1 } })).toBe("· 5.0 estrellas, 1 reseña");
    } finally {
      __resetLangForTests();
    }
  });
});
