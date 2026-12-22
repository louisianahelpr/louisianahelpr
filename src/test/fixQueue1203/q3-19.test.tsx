/**
 * Fix queue 12-03, packet Q3-19 (Declutter: DeclutterDeliveryViews, DeclutterGuestHome, the Browse cards and header).
 * One test per finding, each named by its id (merged repeats share their finding's test).
 *
 * @mutate src/lib/declutter/tradeLine.ts |       : pricedSellers.has(l.seller_id) ? (l.price_cents === 0 ? "free" : "paid") : null; |       : null;
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx | src={squarePhotoUrl(photoPublicUrl(t.photo_path), THUMB_PHOTO_PX) ?? photoPublicUrl(t.photo_path)} | src={photoPublicUrl(t.photo_path)}
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       ? tl("ddv.q319.buyerAccepted", { who, when: when(v.pickup_slot_start) }) |       ? `${who} picks it up from the seller ${when(v.pickup_slot_start)}.`
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       {side === "buyer" && v.status === "accepted" && <p | {false && <p
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx | {v.pickup_slot_start && (v.problem_open \|\| v.status !== "accepted") && <p | {v.pickup_slot_start && <p
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |         {t.source_kind === "shop_delivery" && <p | {true && <p
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |   return <DeliverPayoutPromptHost><DeliverViewBody /></DeliverPayoutPromptHost>; |   return <DeliverViewBody />;
 * @mutate src/components/declutter/DeclutterItemCard.tsx |   const town = away ? null : item.area_label?.trim() \|\| null; |   const town = null as string \| null;
 * @mutate src/components/dashboard/browseTasksToolbar/FiltersIconButton.tsx |       {word && <span data-filters-word="" | {false && <span data-filters-word=""
 * @mutate src/components/dashboard/browseTasksToolbar/FiltersIconButton.tsx | wordInLang("section.filters", "Filters") | "Filters"
 * @mutate src/components/sections/SectionTabs.tsx | aria-hidden title={tr("tabs.nToDo", { n: o.count })} className="inline-flex h-5 | aria-hidden className="inline-flex h-5
 * @mutate src/components/sections/SectionTabs.tsx |               title={title}\n |
 * @mutate src/components/sections/SectionTabs.tsx |               aria-description={o.hint}\n |
 * @mutate src/components/sections/SectionTabs.tsx | countAsDot: t.countAsDot, hint: t.hint })) | countAsDot: t.countAsDot }))
 * @mutate src/components/declutter/declutterTabRow.tsx |   free: "decl.tabHint.free",\n |
 * @mutate src/components/declutter/declutterTabRow.tsx |   deliver: "decl.tabHint.deliver",\n |
 * @mutate src/components/declutter/DeclutterHomeView.tsx | top={<><DeclutterMemberIntro /><StrikeCount | top={<><StrikeCount
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx | seenCount() < MEMBER_INTRO_SHOWS \|\| openThisSession() | true
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx | const MEMBER_INTRO_SHOWS = 1; | const MEMBER_INTRO_SHOWS = 3;
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx | sessionStorage.setItem(MEMBER_INTRO_SESSION_KEY, "closed"); | void 0;
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx |     if (show && firstThisSession()) safeStorage.setItem( |     if (false) safeStorage.setItem(
 * @mutate src/components/declutter/DeclutterMemberIntro.tsx |     if (show && firstThisSession()) safeStorage.setItem( |     if (show) safeStorage.setItem(
 * @mutate src/components/declutter/DeclutterHomeView.tsx | const tabDefs = withTabHints(lists.map( | const tabDefs = ((x: unknown[]) => x)(lists.map(
 * @mutate src/components/declutter/DeclutterDeliveryViews.tsx |       <HelprComing v={v} side={side} />\n |
 * @mutate src/components/declutter/HelprComing.tsx |         {v.helpr_id_verified === true && ( |         {(v.helpr_id_verified ?? true) && (
 * @mutate src/components/declutter/HelprComing.tsx | (side === "buyer" && v.status === "picked_up") | v.status === "picked_up"
 * @mutate supabase/migrations/20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql | 'free', 'paid', 0) | 'free', 'awaiting_payment', 0)
 * @mutate src/components/declutter/DeliverOpenTaskRow.tsx |           {t.photo_path && <FallbackImg |           {false && <FallbackImg
 * @mutate supabase/migrations/20261212191152_helpr_open_deliveries_nearest_saved_area.sql |          (public.helpr_task_items(t.source_kind, t.source_id) -> 0 ->> 'photo_path') |          NULL::text
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { resolve } from "node:path";

const state = vi.hoisted(() => ({
  view: null as unknown,
  open: [] as unknown[],
  mine: [] as unknown[],
  vehicle: null as unknown,
  calls: [] as unknown[][],
  accept: null as null | (() => Promise<void>),
  cart: [] as unknown[],
}));

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/noHelpr", () => ({ fetchHelprNoShowReport: async () => null, fetchNoHelprChoice: async () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
// The real prompt reads the switch and the profile; here offer() always opens it, so only WHERE it lives is tested.
vi.mock("@/components/payouts/useHiredPayoutPrompt", () => ({
  useHiredPayoutPrompt: () => {
    const [open, setOpen] = useState(false);
    return { open, offer: async () => { setOpen(true); return true; }, close: () => setOpen(false) };
  },
}));
vi.mock("@/components/payouts/HiredPayoutSetupDialog", () => ({
  HiredPayoutSetupDialog: ({ kind }: { kind?: string }) => <div data-hired-payout-setup={kind ?? "job"}>payout prompt</div>,
}));
vi.mock("@/components/busyAreas/BusyAreasCard", () => ({ BusyAreasCard: () => null }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false, usePayoutSetupBlock: () => null }));
vi.mock("@/components/DateTimeField", () => ({
  DateTimeField: ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => (
    <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock("@/integrations/supabase/client", () => {
  const profileRead = { select: () => profileRead, eq: () => profileRead, maybeSingle: async () => ({ data: { idv_status: null, is_seed: false }, error: null }) };
  const storage = { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `/storage/v1/object/public/declutter/${path}` } }) }) };
  return { supabase: { storage, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) }, from: () => profileRead } };
});
vi.mock("@/lib/helprTasks/api", async () => {
  const real = await vi.importActual<typeof import("@/lib/helprTasks/api")>("@/lib/helprTasks/api");
  return {
    ...real,
    fetchTaskView: async () => state.view,
    fetchOpenTasks: async () => state.open,
    fetchMyTasks: async () => state.mine,
    fetchMyRoute: async () => ({ stops: [], miles: 1, drive_minutes: 0, finish_at: null }),
    fetchRouteSuggestions: async () => ({ suggestions: [], reason: "none_near" }),
    fetchMyVehicle: async () => state.vehicle,
    fetchOpenCount: async () => null,
    fetchMyDeliveryStrikes: async () => 0,
    fetchTaskPickupWindows: async () => null,
    fetchSamePickupSlot: async () => null,
    taskPhotoUrl: async (p: string) => `https://signed.test/${p}`,
    acceptTask: async (...a: unknown[]) => { state.calls.push(["accept", ...a]); if (state.accept) await state.accept(); },
    releaseTask: async () => ({ result: "released", strike: false }),
    markHandedOver: async () => ({ result: "handed_over" }),
    confirmReceived: async () => {},
  };
});
// FTU-1761: the cart's lines come from the test; every other Declutter read stays real.
vi.mock("@/lib/declutter/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/declutter/api")>("@/lib/declutter/api")),
  fetchMyCart: async () => state.cart,
  fetchPhotos: async () => [],
  fetchBundleRule: async () => null,
}));
vi.mock("@/components/declutter/DeclutterFreeClaim", async () => ({
  ...(await vi.importActual<typeof import("@/components/declutter/DeclutterFreeClaim")>("@/components/declutter/DeclutterFreeClaim")),
  FreeCheckoutForSeller: ({ sellerId }: { sellerId: string }) => <div data-free-checkout={sellerId} />,
}));
vi.mock("@/lib/helprTasks/online", () => ({ fetchOnlineStatus: async () => null, isOnline: () => false, setOnline: vi.fn() }));
vi.mock("@/lib/declutter/deliveryRaise", () => ({ fetchDeliveryRaiseStatus: async () => null, startDeliveryRaise: vi.fn() }));
vi.mock("@/lib/declutter/deliveryTip", () => ({ fetchMyPaidDeliveryTips: async () => [], fetchTipsOnMyDeliveries: async () => new Map(), startDeliveryTip: vi.fn() }));

import { DeliverView, OrderDeliveryPanel } from "@/components/declutter/DeclutterDeliveryViews";
import { CartView } from "@/components/declutter/DeclutterTradeViews";
import { OpenTaskRow } from "@/components/declutter/DeliverOpenTaskRow";
import { ItemCard } from "@/components/declutter/DeclutterItemCard";
import { FiltersIconButton } from "@/components/dashboard/browseTasksToolbar/FiltersIconButton";
import { SectionTabs } from "@/components/sections/SectionTabs";
import { withTabHints } from "@/components/declutter/declutterTabRow";
import { DeclutterMemberIntro, MEMBER_INTRO_SEEN_KEY, MEMBER_INTRO_SESSION_KEY } from "@/components/declutter/DeclutterMemberIntro";
import { t as tEn, setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import type { DeclutterItem } from "@/lib/declutter/api";
import type { OpenTask } from "@/lib/helprTasks/api";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { ID_VERIFIED_LABEL, ID_VERIFIED_PILL_STYLE } from "@/components/profile/IdVerifiedPill";
import { enCore } from "@/lib/i18n/enCore";
import { es } from "@/lib/i18n/es";
import { enGuest } from "@/lib/i18n/enGuest";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { esCreateSheets } from "@/lib/i18n/esCreateSheets";
import { enNewMember } from "@/lib/i18n/enNewMember";
import { esNewMember } from "@/lib/i18n/esNewMember";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

function show(el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}
const src = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const VIEW = {
  task_id: "t1", source_kind: "declutter_delivery", source_id: "o1", role: "customer", status: "accepted", size: "large",
  title: "Oak rocking chair", pickup_area: "Mid-City", dropoff_area: "Baker, LA", trip_miles: 9,
  take_home_cents: null, pay_cents: null, fee_cents: null, open_until: "2099-10-18T15:00:00Z", latest_pickup_at: "2099-10-23T15:00:00Z",
  pickup_slot_start: "2099-10-20T15:00:00Z", accepted_at: "2099-10-17T15:00:00Z", picked_up_at: null, delivered_at: null, confirmed_at: null, confirmed_by: null,
  helpr_first_name: "Yusef", pickup_address: null, pickup_lat: null, pickup_lng: null, dropoff_address: null, dropoff_lat: null,
  dropoff_lng: null, pickup_photo_path: null, dropoff_photo_path: null, problem_open: false, handed_over_at: null,
};
const OPEN: OpenTask = {
  task_id: "t9", source_kind: "declutter_delivery", size: "small", title: "Lamp", pickup_area: "Mid-City",
  dropoff_area: "Baker, LA", trip_miles: 9, miles_to_pickup: 3, take_home_cents: 2620, open_until: "2099-10-18T15:00:00Z",
  latest_pickup_at: "2099-10-23T15:00:00Z",
};
const MINE = { task_id: "t1", size: "small", title: "Rug", pickup_area: "A", dropoff_area: "B", trip_miles: 2, take_home_cents: 1000, status: "accepted", pickup_slot_start: "2099-10-20T15:00:00Z", payout_status: null };
const ITEM = {
  id: "i1", seller_id: "s1", status: "live", title: "Oak dresser", description: "", category: "furniture", condition_stars: 4,
  delivery_size: "large", price_cents: 4000, current_price_cents: 4000, area_label: "Lafayette", area_lat: 30.2, area_lng: -92.0,
  created_at: "2099-10-01", live_at: "2099-10-01", porch_ok: true,
} as unknown as DeclutterItem;

beforeEach(() => {
  state.view = null;
  state.open = [];
  state.mine = [];
  state.vehicle = { has_car: true, has_truck: false, second_person: false, photo_path: null };
  state.calls = [];
  state.accept = null;
  state.cart = [];
  sessionStorage.clear();
});

describe("Q3-19: Declutter delivery and Browse", () => {
  it("FTU-0983: the buyer is told it comes to their door and they needn't be home; the seller may hand it over or leave it on the porch", async () => {
    state.view = { ...VIEW };
    const buyer = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    expect(await screen.findByText(/^Yusef picks it up from the seller .+, then brings it to your door\.$/)).toBeInTheDocument();
    expect(screen.getByText(enDeclSell["ddv.q319.buyerHome"])).toBeInTheDocument();
    buyer.unmount();
    // Inside the order card the head draws the status line, and the home note still shows.
    const inCard = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" inCard />);
    expect(await screen.findByText(enDeclSell["ddv.q319.buyerHome"])).toBeInTheDocument();
    inCard.unmount();
    state.view = { ...VIEW, role: "pickup_contact" };
    show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
    expect(await screen.findByText(/^Yusef picks it up .+\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/Have it ready\./)).toBeNull();
    expect(screen.getByText("Hand it to Yusef at your door, or leave it out on your porch for them before then. If you hand it over in person, tap Handed over.")).toBeInTheDocument();
    expect(screen.queryByText(enDeclSell["ddv.q319.buyerHome"])).toBeNull();
    // Spanish twins exist for every new word.
    for (const k of ["ddv.q319.buyerAccepted", "ddv.q319.buyerHome", "ddv.q319.sellerAccepted", "ddv.q319.shopOrder"] as const) expect(esDeclSell[k]).toBeTruthy();
    expect(enDeclSell["ddv.q319.buyerHome"]).not.toMatch(/—/);
  });

  it("FTU-1275 / FTU-0998: the seller and the buyer see who is coming: photo, name, ID verified only when true, truck or car", async () => {
    state.view = { ...VIEW, role: "pickup_contact", helpr_avatar_url: null, helpr_id_verified: true, helpr_vehicle: "truck" };
    const seller = show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" inCard />);
    const row = await waitFor(() => { const el = document.querySelector("[data-helpr-coming]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(row.textContent).toContain("Yusef");
    expect(row.querySelector("[data-helpr-id-verified]")?.textContent).toBe("ID verified");
    // Q987: the one ID-verified form, the gold pill with its shield; its English word is ID_VERIFIED_LABEL itself.
    expect(enDeclSell["ddv.q319.idVerified"]).toBe(ID_VERIFIED_LABEL);
    expect((row.querySelector("[data-helpr-id-verified]") as HTMLElement).style.background).toBe(ID_VERIFIED_PILL_STYLE.background);
    expect(row.querySelector("[data-helpr-vehicle]")?.textContent).toBe("· Truck");
    expect(row.querySelector("[data-helpr-check-who]")?.textContent).toBe("Check it's Yusef before you hand it over.");
    seller.unmount();
    // Not verified (or an older server with no key): no chip, never assumed. The buyer gets no hand-over line.
    state.view = { ...VIEW, helpr_id_verified: false, helpr_vehicle: "car" };
    const buyer = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    const row2 = await waitFor(() => { const el = document.querySelector("[data-helpr-coming]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(row2.querySelector("[data-helpr-id-verified]")).toBeNull();
    expect(row2.querySelector("[data-helpr-vehicle]")?.textContent).toBe("· Car");
    expect(row2.querySelector("[data-helpr-check-who]")).toBeNull();
    buyer.unmount();
    // A truck owner on a small item: the server sends no vehicle, so no vehicle word (never a guessed one).
    state.view = { ...VIEW, role: "pickup_contact", helpr_id_verified: true, helpr_vehicle: null };
    const unknown = show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" inCard />);
    const rowU = await waitFor(() => { const el = document.querySelector("[data-helpr-coming]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(rowU.querySelector("[data-helpr-vehicle]")).toBeNull();
    expect(rowU.textContent).not.toMatch(/Car|Truck/);
    unknown.unmount();
    // Once it's picked up: still on its way to the buyer, already gone from the seller's door.
    state.view = { ...VIEW, status: "picked_up", picked_up_at: "2099-10-20T15:10:00Z", helpr_vehicle: "car" };
    const onWay = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    await waitFor(() => expect(document.querySelector("[data-helpr-coming]")).not.toBeNull());
    onWay.unmount();
    state.view = { ...VIEW, role: "pickup_contact", status: "picked_up", picked_up_at: "2099-10-20T15:10:00Z", helpr_vehicle: "car" };
    const gone = show(<OrderDeliveryPanel taskId="t1" side="seller" orderId="o1" />);
    await screen.findByText(/./, { selector: "[data-delivery-route]" });
    expect(document.querySelector("[data-helpr-coming]")).toBeNull();
    gone.unmount();
    state.view = { ...VIEW };
    const older = show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    const row3 = await waitFor(() => { const el = document.querySelector("[data-helpr-coming]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(row3.querySelector("[data-helpr-id-verified]")).toBeNull();
    older.unmount();
    // Nobody has it yet: nothing about a Helpr.
    state.view = { ...VIEW, status: "open", helpr_first_name: null, accepted_at: null };
    show(<OrderDeliveryPanel taskId="t1" side="buyer" orderId="o1" />);
    await screen.findByText(/./, { selector: "[data-delivery-route]" });
    expect(document.querySelector("[data-helpr-coming]")).toBeNull();
    for (const k of ["ddv.q319.idVerified", "ddv.q319.truck", "ddv.q319.car", "ddv.q319.checkWho"] as const) expect(esDeclSell[k]).toBeTruthy();
    // The read carries the three keys for the customer and the seller only.
    const def = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("helpr_task_view");
    const body = blankSqlComments(def?.stmt ?? "");
    expect(body).toMatch(/'helpr_id_verified', CASE WHEN v_role IN \('customer', 'pickup_contact'\) AND t\.helpr_id IS NOT NULL\s+AND NOT public\.are_users_blocked\(v_uid, t\.helpr_id\) THEN\s+public\.is_identity_verified\(t\.helpr_id\)/);
    expect(body).toMatch(/'helpr_vehicle', CASE WHEN v_role IN \('customer', 'pickup_contact'\)/);
    // Every truck owner also has has_car (a truck is a car), so 'car' only for a car and no truck; a truck owner on a
    // small item reads no vehicle word rather than the wrong one.
    expect(body).toMatch(/WHEN t\.size IN \('large', 'xl'\) AND hv\.has_truck THEN 'truck' WHEN hv\.has_car AND NOT hv\.has_truck THEN 'car' END/);
    expect(body).not.toMatch(/WHEN hv\.has_car THEN 'car'/);
    expect(body).toMatch(/'helpr_avatar_url', CASE WHEN v_role IN \('customer', 'pickup_contact'\)/);
  });

  it("FTU-1287: the Helpr's card shows the pickup time once (in the next step), and the Pickup line only when there is no next step", async () => {
    state.mine = [MINE];
    state.view = { ...VIEW, role: "helpr", pickup_address: "1 Oak St", dropoff_address: "2 Elm St" };
    const first = show(<DeliverView />);
    await screen.findByText("Pick up at:", { exact: false });
    expect(first.container.textContent).toMatch(/pick it up from the seller/i);
    expect(screen.queryByText("Pickup:", { exact: false })).toBeNull();
    first.unmount();
    // Held by a problem: no next step, so the time is its own line.
    state.view = { ...VIEW, role: "helpr", pickup_address: "1 Oak St", problem_open: true };
    show(<DeliverView />);
    expect(await screen.findByText("Pickup:", { exact: false })).toBeInTheDocument();
  });

  it("FTU-1298: an open Declutter delivery card has no repeated 'Helpr delivery' label; a shop's names its source", () => {
    const one = show(<OpenTaskRow t={OPEN} />);
    expect(screen.getByText("Lamp")).toBeInTheDocument();
    expect(screen.queryByText("Helpr delivery")).toBeNull();
    expect(document.querySelector("[data-open-task-source]")).toBeNull();
    one.unmount();
    show(<OpenTaskRow t={{ ...OPEN, source_kind: "shop_delivery" }} />);
    expect(document.querySelector("[data-open-task-source]")?.textContent).toBe("Shop order");
  });

  it("FTU-0979: an open delivery card shows the item's photo before it is taken; the list read returns it", () => {
    const one = show(<OpenTaskRow t={{ ...OPEN, photo_path: "items/lamp-front.jpg" }} />);
    const img = document.querySelector<HTMLImageElement>("img[data-open-task-photo]");
    // A small square of the photo (like ListingThumb), not the full-size original: the list holds up to 100 cards.
    expect(img?.getAttribute("src")).toBe("/storage/v1/render/image/public/declutter/items/lamp-front.jpg?width=160&height=160&resize=cover&quality=55");
    expect(img?.getAttribute("alt")).toBe("Lamp");
    expect(img?.closest("[data-open-task-thumb]")?.className).toMatch(/\bh-16 w-16\b/);
    one.unmount();
    // No photo (a shop delivery, or the item was removed): the tinted placeholder tile, never a blank box.
    show(<OpenTaskRow t={{ ...OPEN, photo_path: null }} />);
    expect(document.querySelector("[data-open-task-photo]")).toBeNull();
    expect(document.querySelector("[data-open-task-thumb]")?.children.length).toBe(1);
    // The list read (newest helpr_tasks_open_near) returns the first item's first listing photo, as the route's stop card.
    const def = blankSqlComments(effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("helpr_tasks_open_near")?.stmt ?? "");
    expect(def.length).toBeGreaterThan(400);
    expect(def).toMatch(/latest_pickup_at timestamptz, photo_path text\)/);
    expect(def).toMatch(/\(public\.helpr_task_items\(t\.source_kind, t\.source_id\) -> 0 ->> 'photo_path'\)/);
  });

  it("FTU-1271 / FTU-1462: after a take, the payout prompt stays open though the taken card leaves the list", async () => {
    state.open = [OPEN];
    // The take succeeds and the open list now comes back without it, so the row unmounts.
    state.accept = async () => { state.open = []; };
    show(<DeliverView />);
    fireEvent.click(await screen.findByRole("button", { name: "Choose a pickup time" }));
    fireEvent.change(await screen.findByLabelText(/Pickup time \(inside/), { target: { value: "2099-10-20T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Accept delivery" }));
    await waitFor(() => expect(state.calls[0]?.[0]).toBe("accept"));
    // Waits for BOTH: the taken row has left the list and the payout prompt is up (an absence alone passes on poll #1).
    await waitFor(() => {
      expect(screen.queryByText("Lamp")).toBeNull();
      expect(document.querySelector("[data-hired-payout-setup]")).not.toBeNull();
    });
    expect(document.querySelector("[data-hired-payout-setup]")?.getAttribute("data-hired-payout-setup")).toBe("delivery");
    // The delivery words (DEC-210), not "You're hired".
    const en = src("src/lib/i18n/enDeclPayout.ts");
    expect(en).toMatch(/"dpo\.hiredDelivery\.title": "Delivery booked\./);
  });

  it("V-199: with no distance (a guest), the card names the item's town on desktop and phone; with a distance, only the distance (train's DEC-003 / FTU-0704 fix)", () => {
    const guest = show(<ItemCard item={ITEM} miles={null} approximate={false} />);
    expect(document.querySelector("[data-card-town]")?.textContent).toBe("Lafayette");
    expect(document.querySelector("[data-card-town-phone]")?.textContent).toBe("Lafayette");
    expect(document.querySelector("[data-card-place]")?.textContent).toMatch(/ · Lafayette$/);
    guest.unmount();
    show(<ItemCard item={ITEM} miles={3} approximate={false} />);
    expect(document.querySelector("[data-card-town]")).toBeNull();
    expect(document.querySelector("[data-card-town-phone]")).toBeNull();
    expect(document.querySelector("[data-card-away]")).not.toBeNull();
  });

  // Owner 12-21 (quiet list): a signed-out visitor has the icon alone, as on Jobs; a member keeps the word.
  it("V-201: a member's desktop Filters control says 'Filters' in words beside the sliders", async () => {
    const first = render(<FiltersIconButton plain word="Filters" open={false} count={0} onClick={() => undefined} />);
    expect(document.querySelector("[data-filters-word]")?.textContent).toBe("Filters");
    // The spoken name holds the visible word (WCAG 2.5.3): a Spanish reader sees "Filtros" and hears "Filtros".
    expect(screen.getByRole("button").getAttribute("aria-label")).toBe("Filters");
    first.unmount();
    setLang("es");
    await ensureLangLoaded();
    try {
      const word = tEn("decl.filters");
      expect(word).toBe("Filtros");
      const es0 = render(<FiltersIconButton plain word={word} open={false} count={0} onClick={() => undefined} />);
      expect(screen.getByRole("button").getAttribute("aria-label")).toBe("Filtros");
      es0.unmount();
      render(<FiltersIconButton plain word={word} open={false} count={2} onClick={() => undefined} />);
      const label = screen.getByRole("button").getAttribute("aria-label") ?? "";
      expect(label).toContain("Filtros");
      expect(label).toContain("2");
    } finally {
      __resetLangForTests();
    }
    expect(src("src/components/declutter/DeclutterBrowseView.tsx")).toMatch(/<FiltersIconButton plain word=\{member \? t\("decl\.filters"\) : undefined\}/);
  });

  it("V-202: Deliver, Wanted and Free say what they are on the tab (title + aria-description), Free opens on that line, and the to-do count reads without hovering the dot", () => {
    // The Declutter row as DeclutterHomeView builds it (one-word names stay: owner 10-19/10-28/10-30).
    const tabs = withTabHints([
      { value: "buying", label: "Buying", count: 2, countAsDot: true },
      { value: "selling", label: "Selling", quiet: 3 },
      { value: "deliver", label: "Deliver" },
      { value: "wanted", label: "Wanted" },
      { value: "free", label: "Free" },
    ], tEn);
    render(<MemoryRouter><SectionTabs label="Declutter view" value="browse" onChange={() => undefined} tabs={tabs} /></MemoryRouter>);
    const tab = (v: string) => document.querySelector(`[data-section-tab="${v}"]`) as HTMLElement;
    const lines = {
      deliver: "Drop off items for neighbors and get paid.",
      wanted: "What neighbors want, and where you post what you need.", // FTUD-356
      free: "Things people are giving away. Ask and pick them up.",
    };
    for (const [v, line] of Object.entries(lines)) {
      expect(tab(v).getAttribute("title"), v).toBe(line);
      expect(tab(v).getAttribute("aria-description"), v).toBe(line);
      expect(tab(v).textContent, `${v} keeps its one-word name`).toBe(v[0].toUpperCase() + v.slice(1));
    }
    // The dot's count on the whole tab, not only on the 8px dot.
    expect(tab("buying").getAttribute("title")).toBe("2 to do");
    expect(screen.getByTestId("tab-todo-dot").getAttribute("title")).toBe("2 to do");
    expect(tab("selling").getAttribute("title")).toBeNull();
    expect(tab("browse").getAttribute("aria-description")).toBeNull();
    // Free opens on its own intro (Q3-37's decl.fv.intro); no second line above it.
    expect(src("src/components/declutter/DeclutterFreeView.tsx")).toContain('{t("decl.fv.intro")}');
    const home = src("src/components/declutter/DeclutterHomeView.tsx");
    expect(home).not.toContain("FreeTabIntro");
    expect(home).toContain("const tabDefs = withTabHints(lists.map(");
    expect(home.match(/tabs=\{(phoneTabs\()?tabDefs[,}]/g)?.length, "desktop and (D-071) phone rows").toBe(2);
    // Both languages (append-only keys).
    for (const v of ["deliver", "wanted", "free"] as const) {
      expect(enDeclBrowse[`decl.tabHint.${v}`]).toBe(lines[v]);
      expect(esDeclutter[`decl.tabHint.${v}`]).toBeTruthy();
      expect(esDeclutter[`decl.tabHint.${v}`]).not.toBe(lines[v]);
    }
    // Deliver and Wanted still open on their own intro.
    expect(enDeclSell["ddv.title"]).toBe("Deliver Declutter items and get paid");
    expect(src("src/components/declutter/DeclutterWantedViews.tsx")).toMatch(/\{!underAge && <WantedIntro \/>\}/);
  });

  it("V-019: the Create button says what it starts", () => {
    expect(enCore["nav.create"]).toBe("Post or sell");
    expect(es["nav.create"]).toBe("Publicar o vender");
    // Nothing else still sends people to a button called "Create" (owner: nothing stale).
    expect(enCreateSheets["cz.howTo"]).toBe("Use the arrows to reorder. Hidden sections leave Home, the bottom bar and Post or sell. Nothing is deleted.");
    expect(esCreateSheets["cz.howTo"]).toBe("Use las flechas para cambiar el orden. Las secciones ocultas salen de Inicio, de la barra de abajo y de Publicar o vender. No se borra nada.");
    expect(enNewMember["home.gs.tourSub"]).toBe("See where Jobs, Declutter, Post or sell and your messages are.");
    expect(esNewMember["home.gs.tourSub"]).toBe("Vea dónde están Trabajos, Declutter, Publicar o vender y sus mensajes.");
    // The phone's round "+" is not wordless: it says its word under the "+" (FTU-1061), and its name stays on aria-label.
    const fab = src("src/components/sections/SectionCreateFab.tsx");
    expect(fab).toMatch(/\{round \? <span aria-hidden className="text-center text-ds-11 font-semibold leading-none" data-fab-word="">\{text\}<\/span>/);
    expect(fab).toMatch(/aria-label=\{add \? add\.label : text\}/);
  });

  it("V-205: the signed-out Wanted line is plain words, styled as a link (already fixed by FTU-1305)", () => {
    expect(enGuest["g.want.wantedPost"]).toBe("Looking for something? Join free to post what you want");
    expect(enGuest["g.want.wantedPost"]).not.toMatch(/a Wanted/);
    expect(src("src/components/declutter/DeclutterGuest.tsx")).toMatch(/className="link-standard font-semibold"[^>]*>\s*\{gw\("g\.want\.wantedPost"\)\}/);
  });

  it("FTU-0703: a new member's Browse says what Declutter is, in one muted line, on their first visit only (D-050)", () => {
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
    const line = enDeclBrowse["decl.memberIntro"];
    expect(line).toMatch(/^Used things for sale from people near you in Louisiana\./);
    expect(line).not.toMatch(/—|!/);
    for (let visit = 1; visit <= 1; visit++) {
      sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY); // FTUD-355: each visit is its own app session
      const v = show(<DeclutterMemberIntro />);
      const p = document.querySelector("[data-declutter-member-intro] p");
      expect(p?.textContent, `visit ${visit}`).toBe(`${line} How it works`);
      expect(p?.className).toContain("text-ds-13");
      expect(p?.className).toContain("text-muted-foreground");
      expect(p?.querySelectorAll("button").length).toBe(0);
      expect(p?.querySelector("a")?.getAttribute("href")).toBe("/declutter/how-it-works"); // VD2 item 5 (owner 12-12): the short How it works page, was the Help FAQ.
      v.unmount();
    }
    sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY);
    show(<DeclutterMemberIntro />);
    expect(document.querySelector("[data-declutter-member-intro]")).toBeNull();
    // It is member Browse's top, above the strike count; a guest has "How it works" in the foot row (owner 12-21).
    expect(src("src/components/declutter/DeclutterHomeView.tsx")).toContain("top={<><DeclutterMemberIntro /><StrikeCount userId={user.id} full={false} pausedOnly /></>}");
    expect(src("src/components/declutter/DeclutterGuestHome.tsx")).toContain('foot={<GuestFootRow at="declutter"');
    expect(esDeclutter["decl.memberIntro"]).toBeTruthy();
    expect(esDeclutter["decl.memberIntroHow"]).toBe("Cómo funciona");
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
  });

  it("D-050: the line closes with its own button and stays closed, in this sitting and after", () => {
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
    sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY);
    const v = show(<DeclutterMemberIntro />);
    fireEvent.click(screen.getByRole("button", { name: "Close this note" }));
    expect(document.querySelector("[data-declutter-member-intro]")).toBeNull();
    v.unmount();
    const again = show(<DeclutterMemberIntro />);
    expect(document.querySelector("[data-declutter-member-intro]")).toBeNull();
    again.unmount();
    sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY);
    show(<DeclutterMemberIntro />);
    expect(document.querySelector("[data-declutter-member-intro]")).toBeNull();
    expect(esDeclutter["decl.memberIntroClose"]).toBeTruthy();
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
  });

  it("FTUD-355: going back to Browse again and again in one sitting counts as one showing and keeps the line", () => {
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
    sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY);
    for (let visit = 1; visit <= 4; visit++) {
      const v = show(<DeclutterMemberIntro />);
      expect(document.querySelector("[data-declutter-member-intro]"), `Browse visit ${visit} in one session`).not.toBeNull();
      v.unmount();
    }
    expect(localStorage.getItem(MEMBER_INTRO_SEEN_KEY)).toBe("1");
    localStorage.removeItem(MEMBER_INTRO_SEEN_KEY);
    sessionStorage.removeItem(MEMBER_INTRO_SESSION_KEY);
  });

  // FTU-1761, measured on prod (read-only, 12-09): free ask 5e3ad8be was picked while the asker had a card checkout
  // with the same giver on its payment page, so the asked time was thrown away and the claim went to the cart.
  // Proof with the DB rules: src/test/pglite/freePickBesidePendingCheckout.pglite.mjs (MUTANT=awaiting, insertawaiting).
  it("FTU-1761: the giver's pick books the asked time even when the asker has a checkout with them waiting on its payment page", () => {
    const def = effectiveDefs(resolve(process.cwd(), "supabase/migrations")).get("declutter_pick_free_request");
    // Restated by Q4-53 (20261209210000, DEC-085), Q5-31 (20261211230000) and FTUD-309 (20261211235500, the
    // "It's yours" notice only) and FTUD H7 (20261212050000, the 2-hour pick lead).
    expect(def?.file).toMatch(/_ftud_h7_free_pick_lead_listing_lifecycle\.sql$/);
    const body = blankSqlComments(def?.stmt ?? "");
    // The confirmed-time path is still there and still books the time.
    expect(body).toMatch(/INSERT INTO public\.declutter_bookings/);
    // No "a checkout of theirs is awaiting payment" condition in front of it.
    expect(body).not.toMatch(/o\.status\s*=\s*'awaiting_payment'/);
    // The free order is made already paid, so it never meets declutter_orders_one_awaiting beside that checkout.
    const insert = body.match(/INSERT INTO public\.declutter_orders\s*\(([^)]*)\)\s*VALUES\s*\(([\s\S]*?)\)\s*RETURNING/);
    expect(insert).not.toBeNull();
    const cols = (insert?.[1] ?? "").split(",").map((c) => c.trim());
    const vals = (insert?.[2] ?? "").split(",").map((v) => v.trim());
    expect(cols.length).toBe(vals.length);
    expect(vals[cols.indexOf("status")]).toBe("'paid'");
    expect(vals[cols.indexOf("paid_with")]).toBe("'free'");
    // paid_at is set by its own UPDATE after the hours check, so the admin bell's "Order paid" still fires.
    expect(body).toMatch(/UPDATE public\.declutter_orders SET paid_at = now\(\) WHERE id = v_order AND paid_at IS NULL;/);
  });

  // FTU-1761 (review): a free claim (an ask with no time, or the giver's hours changed after it) leaves a $0 cart line. It
  // must never share a card with the same seller's paid lines, or show their deadline and strike words.
  it("FTU-1761: a free claim and an accepted-offer line from the same seller are two cards; the free one has no check-out deadline or strike words", async () => {
    const by = new Date(Date.now() + 20 * 3600_000).toISOString();
    const base = { my_side: "buyer", seller_id: "s1", status: "in_cart", checkout_by: by, pay_until: by, order_id: null, order_status: null,
      handover: null, premium_cents: null, total_cents: null, porch_ok: true, closed_at: null };
    state.cart = [
      { ...base, line_id: "free1", item_id: "i1", item_title: "AeroPress", price_cents: 0, source: "free" },
      { ...base, line_id: "paid1", item_id: "i2", item_title: "Oak chair", price_cents: 3000, source: "offer" },
    ];
    const { container } = show(<CartView />);
    await screen.findByText("Oak chair");
    const cards = [...container.querySelectorAll<HTMLElement>("[data-checkout-seller]")];
    expect(cards).toHaveLength(2);
    const free = cards.find((c) => c.textContent?.includes("AeroPress"));
    const paid = cards.find((c) => c.textContent?.includes("Oak chair"));
    expect(free).toBeTruthy();
    expect(paid).toBeTruthy();
    expect(free).not.toBe(paid);
    expect(free?.textContent).not.toContain("Oak chair");
    expect(paid?.textContent).not.toContain("AeroPress");
    // The free card: the free checkout, and none of the paid card's deadline or strike words.
    expect(free?.querySelector("[data-free-checkout]")).not.toBeNull();
    expect(free?.textContent).not.toMatch(/Check out by|you get a strike/);
    expect(free?.textContent).not.toMatch(/Reserved for you, not paid yet/);
    // The paid card keeps them.
    expect(paid?.textContent).toMatch(/Check out by/);
    // The server matches the screen: the paid checkout leaves the free claim out (20261211060150).
    const sql = blankSqlComments(readdirSync(resolve(process.cwd(), "supabase/migrations")).filter((f) => /_ftu1761_paid_checkout_leaves_free_claims_out\.sql$/.test(f)).map((f) => src(`supabase/migrations/${f}`)).join("\n"));
    expect(sql.match(/\(c2?\.price_cents > 0 OR c2?\.source = 'swap' OR NOT v_has_paid\)/g)).toHaveLength(2);
  });
});
