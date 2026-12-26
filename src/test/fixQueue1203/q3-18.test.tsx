/**
 * Fix queue 12-03, packet Q3-18 (Declutter: tabs, the buyer's order card, the porch moment, the item page).
 *
 * @mutate src/components/declutter/declutterMineItems.ts | { deliver: "decl.mine.deliver", free: "decl.mine.free" } | {}
 * @mutate src/components/sections/SectionTabs.tsx | const title = [o.hint, toDo] | const title = [toDo]
 * @mutate src/components/sections/MySectionSheet.tsx | {i.caption && <span | {false && <span
 * @mutate src/components/declutter/DeclutterHomeView.tsx | tr(DECLUTTER_MINE_LABELS[l.value] ?? l.labelKey) | tr(l.labelKey)
 * @mutate src/components/sections/SectionCreateFab.tsx | {round ? <span aria-hidden | {false ? <span aria-hidden
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx | <SellingHowSteps folded /> | <SellingHowSteps />
 * @mutate src/components/declutter/DeclutterMyListingsView.tsx |         {!returning && <SellingHowSteps />}\n |
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | const deliverLink = params.get("tab") === "deliver" \|\| params.get("view") === "deliver"; | const deliverLink = false;
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | loadModule(() => import("./guestDeliverIntroLoad")).then((m) => (m ? m.loadGuestDeliverIntro() : untilReload())) | import("./GuestDeliverIntro").then((m) => ({ default: m.GuestDeliverIntro }))
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | !(view && !cancelled) && <div data-order-talk-row=""> | <div data-order-talk-row="">
 * @mutate src/components/declutter/BuyingOrders.tsx |             {talk}{details} |             {details}
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | {t("dhs.wrongWithIt")} | {t("dhs.notRight")}
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |   if (porchBuyer && handover.data?.set_out_at) return null;\n |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | trigger={!porchOutBuyer && pickupTimeOver( | trigger={pickupTimeOver(
 * @mutate src/components/declutter/ItemTotalPickupNote.tsx | {t("ip.totalPickup")} | {null}
 * @mutate src/components/declutter/ItemTotalPickupNote.tsx |   return ways.includes("porch") \|\| ways.includes("meetup"); |   return true;
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |         photo={porchBuyer ? <GotItPickupPhoto | photo={false ? <GotItPickupPhoto
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | held={anyProblem} free={free} onDone={() => setAsking(false)} | held={anyProblem} onDone={() => setAsking(false)}
 * @mutate src/components/declutter/GotItPickupPhoto.tsx |       toast(free ? t("dho.pickedFree") : | toast(
 * @mutate src/components/declutter/GotItPickupPhoto.tsx |   const payWords = !held && !free; |   const payWords = !held;
 * @mutate src/components/declutter/GotItPickupPhoto.tsx | who={who} free={free} pending | who={who} free={false} pending
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx |         {photo}\n |
 * @mutate src/components/declutter/GotItPickupPhoto.tsx |       onDone();\n |
 * @mutate src/components/declutter/GotItPickupPhoto.tsx | {t(payWords ? "dho.hint.buyerPay" : "dho.hint.buyer")} | {t("dho.hint.buyerPay")}
 * @mutate src/lib/i18n/esDeclutter.ts | Agregue su banco | Configura los pagos
 * @mutate src/lib/i18n/enDeclBuy.ts |   "dhs.wrongWithIt": "Something's wrong with it", |   "dnh.title": "No Helpr took your delivery.", "dhs.wrongWithIt": "Something's wrong with it",
 * @mutate src/components/declutter/ItemPickupBlock.tsx | {wayWords(r.way)}</p>} | {wayWords(r.way)}</p>}<p data-item-porch-how="">{wayWords(r.way)}</p>
 * @mutate src/components/declutter/BuyingOrders.tsx | && place && <div data-order-head-place=""> | && false && <div data-order-head-place="">
 * @mutate src/components/declutter/BuyingOrders.tsx | ? "dbuy.order.pickupDetails" : "dbuy.order.orderDetails" | ? "dbuy.order.details" : "dbuy.order.details"
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |  place={order.handover === "meetup" ? <MeetupPlace orderId={order.orderId} /> : <PickupAddresses lines={order.lines} />} |
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | {t("dhs.weLookTap")} | {"We'll look at it before anyone is paid."}
 * @mutate src/components/declutter/DeclutterHandoverSheets.tsx | porch ? t("dhs.nothingOnPorch") :  |
 * @mutate src/components/declutter/DeclutterNoShowAnswer.tsx |  porch={porchBuyer} |
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | ? t("dho.porchOutBuyerCap") | ? "This photo shows where it is. Something wrong? Report it before you take your pickup photo."
 * @mutate src/lib/helprTasks/deliverFirstPay.ts |   if (guest) return { feeCents: platform.data ?? 0, feeKnown: platform.isSuccess };\n |
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const hand = vi.hoisted(() => ({ setOutAt: null as string | null, places: [] as unknown[], ways: ["porch"] as string[] | null, calls: [] as string[] }));

// FTU-1266: `guest.on` makes the viewer a signed-out visitor (auth has answered, no user), and `guest.fee` the
// platform's setup-fee read (not loaded unless a test sets it; never the network).
const guest = vi.hoisted(() => ({ on: false, fee: null as { data: number | null | undefined; isSuccess: boolean } | null }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: () => {}, hapticLight: () => {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: guest.on ? null : { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => {
  const real = await orig<typeof import("@/hooks/useAuthReady")>();
  return { ...real, useAuthReady: () => (guest.on ? { user: null, isReady: true } : real.useAuthReady()) };
});
vi.mock("@/hooks/useOnboardingFee", async (orig) => {
  const real = await orig<typeof import("@/hooks/useOnboardingFee")>();
  return { ...real, useOnboardingFeeQuery: (() => guest.fee ?? { data: undefined, isSuccess: false }) as unknown as typeof real.useOnboardingFeeQuery };
});
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => 0, useFirstPayoutFeeKnown: () => true, useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0 }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, status: "paid", side: "buyer", confirmed_at: null,
    set_out_at: hand.setOutAt, set_out_photo_path: hand.setOutAt ? "p.jpg" : null, set_out_note: null, picked_up_at: null,
    no_show_reported_at: null, seller_confirmed_at: null }),
  handoverPhotoUrl: async (path: string) => `https://signed.test/${path}`,
  reportNoShow: async () => ({}),
  fetchItemPickupWindows: async () => [],
  uploadHandoverPhoto: async () => { hand.calls.push("upload"); return "u1/declutter/handover/o1/pick.jpg"; },
  porchPhoto: async () => { hand.calls.push("porch_photo"); return { result: "picked_up", paid: true }; },
  confirmHandover: async () => { hand.calls.push("confirm"); return {}; },
}));
vi.mock("@/lib/declutter/position", () => ({ currentPosition: async () => ({ lat: 30.45, lng: -91.15 }) }));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchItemHandovers: async () => { hand.calls.push("ways"); return hand.ways; },
}));
vi.mock("@/lib/declutter/porchPlaces", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/porchPlaces")>()),
  fetchItemPickupPlaces: async () => hand.places,
}));

import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { SectionTabs } from "@/components/sections/SectionTabs";
import MySectionSheet from "@/components/sections/MySectionSheet";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { DECLUTTER_MINE_LABELS, DECLUTTER_TAB_CAPTIONS, declutterMineItems } from "@/components/declutter/declutterMineItems";
import { SellingHowSteps } from "@/components/declutter/SellingHowSteps";
import { GuestDeliverIntro } from "@/components/declutter/GuestDeliverIntro";
import { BuyerOrderHead, type BuyerOrderView } from "@/components/declutter/BuyingOrders";
import type { OrderFacts } from "@/components/declutter/OrderSteps";
import { GotItSheet } from "@/components/declutter/DeclutterHandoverSheets";
import { GotItPickupPhoto } from "@/components/declutter/GotItPickupPhoto";
import { ItemTotalPickupNote, offersPickup } from "@/components/declutter/ItemTotalPickupNote";
import { NoShowButton } from "@/components/declutter/DeclutterNoShowAnswer";
import { ItemPickupBlock } from "@/components/declutter/ItemPickupBlock";
import { PorchOutPhoto } from "@/components/declutter/DeclutterPorchHandover";
import { DeliverExplainer } from "@/components/declutter/DeclutterDeliverExplainer";
import { useDeliverFirstPayFee } from "@/lib/helprTasks/deliverFirstPay";
import type { PaidOrder } from "@/components/declutter/paidOrders";

afterEach(() => { cleanup(); guest.on = false; guest.fee = null; hand.setOutAt = null; hand.places = []; hand.ways = ["porch"]; hand.calls = []; });

/** The QueryClient the last show() rendered with, so a test can wait for a read to answer before checking an absence. */
let lastClient: QueryClient | null = null;
function show(el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = qc;
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}
const code = (f: string) => blankComments(readFileSync(f, "utf8"));
const HOME = "src/components/declutter/DeclutterHomeView.tsx";
const CARD = "src/components/declutter/DeclutterHandoverViews.tsx";

/** Words a real person wrote: no em dash, no buzzwords, no exclamation marks (owner 12-3). */
function plain(s: string) {
  expect(s).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
}

const lists = [
  { value: "buying", label: "Buying" },
  { value: "selling", label: "Selling" },
  { value: "deliver", label: "Deliver for pay" },
  { value: "free", label: "Free near you" },
];

describe("Q3-18 Declutter tabs", () => {
  it("FTU-0174 FTU-1313: each list says what it holds (menu caption + tab title); the menu's Free and Deliver say they aren't yours", () => {
    expect(Object.keys(DECLUTTER_TAB_CAPTIONS).sort()).toEqual(["buying", "deliver", "free", "selling", "wanted"]);
    for (const k of Object.values(DECLUTTER_TAB_CAPTIONS)) {
      expect(enDeclutter[k as keyof typeof enDeclutter], k).toBeTruthy();
      expect(esDeclutter[k as keyof typeof esDeclutter], k).toBeTruthy();
      plain(enDeclutter[k as keyof typeof enDeclutter]);
    }
    // Owner 2026-12-12 (pop-up, FTU-0987/FTU-1074; replaces the 10-19 one-word tab): the Deliver tab says it pays.
    expect(enDeclutter["decl.tab.deliver"]).toBe("Deliver for pay");
    expect(esDeclutter["decl.tab.deliver"]).toBe("Entregar por pago");
    expect(DECLUTTER_MINE_LABELS).toEqual({ deliver: "decl.mine.deliver", free: "decl.mine.free" });
    expect(enDeclutter["decl.mine.deliver"]).toBe("Deliver for pay");
    expect(esDeclutter["decl.mine.deliver"]).toBe("Entregar por pago");
    expect(enDeclutter["decl.mine.free"]).toBe("Free near you");
    expect(esDeclutter["decl.mine.free"]).toBe("Gratis cerca de usted");
    const items = declutterMineItems(lists.map((l) => ({ ...l, caption: enDeclutter[DECLUTTER_TAB_CAPTIONS[l.value] as keyof typeof enDeclutter] })), 0, () => "");
    show(<MySectionSheet menu={{ title: "My Declutter", items }} open onOpenChange={() => {}} />);
    const deliverRow = document.querySelector('[data-mine-item="deliver"]') as HTMLElement;
    expect(within(deliverRow).getByText("Earn money delivering neighbors' items")).toHaveAttribute("data-mine-caption", "deliver");
    expect(document.querySelector('[data-mine-caption="free"]')?.textContent).toBe("Free stuff near you");
    cleanup();
    render(<MemoryRouter><SectionTabs label="Declutter" value="browse" onChange={() => {}} tabs={[{ value: "wanted", label: "Wanted", hint: "Ask for something you need" }]} /></MemoryRouter>);
    expect(screen.getByRole("tab", { name: "Wanted" })).toHaveAttribute("title", "Ask for something you need");
    const src = code(HOME);
    expect(src).toContain('label: tr(DECLUTTER_MINE_LABELS[l.value] ?? l.labelKey), caption: tr(DECLUTTER_TAB_CAPTIONS[l.value])');
    expect(src).toContain("hint: tr(DECLUTTER_TAB_CAPTIONS[l.value])");
  });

  it("FTU-1061: the round Sell button on phone Browse says Sell under the +, same round size", () => {
    render(<MemoryRouter><SectionCreateFab section="declutter" text="Sell" round /></MemoryRouter>);
    const fab = screen.getByTestId("section-create-fab");
    expect(fab.querySelector("[data-fab-word]")?.textContent).toBe("Sell");
    expect(fab.className).toMatch(/(^|\s)w-12(\s|$)/);
    expect(fab.className).toMatch(/(^|\s)flex-col(\s|$)/);
    expect(fab.getAttribute("aria-label")).toBeTruthy();
    cleanup();
    render(<MemoryRouter><SectionCreateFab section="declutter" text="Sell" /></MemoryRouter>);
    expect(screen.getByTestId("section-create-fab").querySelector("[data-fab-word]")).toBeNull();
  });
});

describe("Q3-18 Selling and the guest Deliver link", () => {
  it("FTU-1184: a seller with no sale yet reads how selling works in three steps", () => {
    render(<SellingHowSteps />);
    expect(screen.getByRole("heading", { name: "How selling works" })).toBeInTheDocument();
    const steps = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[1]).toContain("You keep your whole price");
    expect(steps[2]).toContain("24 hours later");
    for (const k of ["decl.sl.how1", "decl.sl.how2", "decl.sl.how3", "decl.sl.howTitle"] as const) {
      plain(enDeclutter[k]);
      expect(esDeclutter[k]).toBeTruthy();
    }
    // Q3-18 review: the strip speaks to usted with commands, this last sentence too.
    expect(esDeclutter["decl.sl.how3"]).toBe("Entréguelo. Su dinero se envía 24 horas después. Agrega su banco en su primera venta.");
    const src = [code(HOME), code("src/components/declutter/DeclutterMyListingsView.tsx")].join("\n"); // MyListingsView moved out of HomeView (12-12)
    expect(src).toContain("{!returning && <SellingHowSteps />}");
    // D-004: with a listing on the page the steps are one line that opens on tap.
    expect(src).toContain("{!searching && !anySold && <SellingHowSteps folded />}");
    cleanup();
    render(<SellingHowSteps folded />);
    const line = document.querySelector<HTMLDetailsElement>("details[data-selling-how]")!;
    expect(line.open).toBe(false);
    expect(line.querySelector("summary")?.textContent).toBe("How selling works");
    expect(line.querySelectorAll("li")).toHaveLength(3);
  });

  it("FTU-1266: a signed-out Deliver for pay link shows the Deliver explainer with Sign up to deliver and Log in", () => {
    show(<GuestDeliverIntro />);
    expect(document.querySelector("[data-deliver-explainer]")).not.toBeNull();
    const back = encodeURIComponent("/declutter?tab=deliver");
    expect(screen.getByRole("link", { name: "Sign up to deliver" })).toHaveAttribute("href", `/signup?redirect=${back}`);
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", `/login?redirect=${back}`);
    expect(esDeclutter["decl.guestDeliver.signUp"]).toBeTruthy();
    const guest = code("src/components/declutter/DeclutterGuestHome.tsx");
    expect(guest).toContain('const deliverLink = params.get("tab") === "deliver" || params.get("view") === "deliver";');
    expect(guest).toContain("{deliverLink && <Suspense fallback={null}><GuestDeliverIntroLazy /></Suspense>}");
    // Off plain guest Browse's first paint: loaded only for that link, through its own tiny loader chunk (land #5221:
    // the explainer's preload list sat in DeclutterGuestHome, on every member's Selling first screen).
    expect(guest).toContain('import("./guestDeliverIntroLoad")');
    expect(guest).not.toContain('import("./GuestDeliverIntro")');
    expect(guest).not.toMatch(/^import .*(GuestDeliverIntro|guestDeliverIntroLoad)/m);
    const loader = code("src/components/declutter/guestDeliverIntroLoad.ts");
    expect(loader).toContain('import("./GuestDeliverIntro")');
    // Boot code only (loadModule), so the first hop's preload list is the loader alone.
    expect(loader.match(/^import .*$/gm)).toEqual(['import { loadModule, untilReload } from "@/lib/loadModule";']);
  });
});

const facts: OrderFacts = { handover: "pickup_home", side: "buyer", free: false, trade: false, booked: true, done: false, cancelled: false };
const view = (over: Partial<BuyerOrderView> = {}): BuyerOrderView => ({
  orderId: "o1", facts, bucket: "needs_you", action: "Book a pickup time", next: { who: "you", text: "Book a pickup time", by: null }, money: "You paid $12.00.", ...over,
});

describe("Q3-18 the buyer's order card", () => {
  it("FTU-0811 FTU-1165: Message the seller sits beside Details on the folded card, and leaves the folded body", () => {
    render(<BuyerOrderHead view={view()} open={false} onOpen={() => {}} onClose={() => {}} talk={<button type="button">Message the seller</button>} />);
    const details = screen.getByRole("button", { name: "Pickup details" });
    expect(details.parentElement).toContainElement(screen.getByRole("button", { name: "Message the seller" }));
    cleanup();
    render(<BuyerOrderHead view={view({ action: null, bucket: "waiting" })} open={false} onOpen={() => {}} onClose={() => {}} talk={<button type="button">Message the seller</button>} />);
    expect(screen.getByRole("button", { name: "Pickup details" }).parentElement).toContainElement(screen.getByRole("button", { name: "Message the seller" }));
    const src = code(CARD);
    expect(src).toContain("talk={cancelled ? undefined : <OrderTalkButton orderId={order.orderId} side={order.side} trade={trade} free={isFreeClaim(order)} quiet />}");
    expect(src).toContain('!(view && !cancelled) && <div data-order-talk-row="">');
  });

  it("FTU-1165: the Details link says Pickup details on a pickup and Order details otherwise; a booked door pickup shows where to go under the next step", () => {
    const addr = <p>Pick it up at: 12 Oak St</p>;
    render(<BuyerOrderHead view={view({ facts: { ...facts, booked: false } })} open={false} onOpen={() => {}} onClose={() => {}} place={addr} />);
    expect(screen.queryByText("Pick it up at: 12 Oak St")).toBeNull(); // not booked yet: no address line
    expect(screen.getByRole("button", { name: "Pickup details" })).toHaveAttribute("data-order-details");
    cleanup();
    const booked = view({ facts: { ...facts, booked: true }, action: "I got it" });
    render(<BuyerOrderHead view={booked} open={false} onOpen={() => {}} onClose={() => {}} place={addr} />);
    const line = screen.getByText("Pick it up at: 12 Oak St");
    expect(line.closest("[data-order-head-place]")).not.toBeNull();
    // Under the next-step line, above the money and the buttons.
    const head = document.querySelector("[data-buyer-order]") as HTMLElement;
    const order = [...head.querySelectorAll("p,button")].map((e) => e.textContent);
    expect(order.indexOf("Pick it up at: 12 Oak St")).toBeLessThan(order.indexOf("You paid $12.00."));
    cleanup();
    // Done (picked up), no longer where to go.
    render(<BuyerOrderHead view={view({ facts: { ...facts, booked: true, done: true }, action: null, bucket: "done" })} open={false} onOpen={() => {}} onClose={() => {}} place={addr} />);
    expect(screen.queryByText("Pick it up at: 12 Oak St")).toBeNull();
    cleanup();
    // Open, the address is in Details already: said once.
    render(<BuyerOrderHead view={booked} open onOpen={() => {}} onClose={() => {}} place={addr} />);
    expect(screen.queryByText("Pick it up at: 12 Oak St")).toBeNull();
    cleanup();
    for (const handover of ["porch", "meetup"] as const) {
      render(<BuyerOrderHead view={view({ facts: { ...facts, handover, booked: true } })} open={false} onOpen={() => {}} onClose={() => {}} place={addr} />);
      expect(screen.getByRole("button", { name: "Pickup details" })).toBeTruthy();
      // SELL-09 (12-26): a booked meetup's place shows here too; a porch pickup's stays with its photo and day.
      expect(screen.queryByText("Pick it up at: 12 Oak St") !== null).toBe(handover === "meetup");
      cleanup();
    }
    for (const handover of ["delivery", "seller_delivery", "ship"] as const) {
      render(<BuyerOrderHead view={view({ facts: { ...facts, handover } })} open={false} onOpen={() => {}} onClose={() => {}} place={addr} />);
      expect(screen.getByRole("button", { name: "Order details" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Pickup details" })).toBeNull();
      cleanup();
    }
    expect(enDeclBuy["dbuy.order.pickupDetails"]).toBe("Pickup details");
    expect(enDeclBuy["dbuy.order.orderDetails"]).toBe("Order details");
    expect(esDeclPanels["dbuy.order.pickupDetails"]).toBe("Detalles de la recogida");
    expect(esDeclPanels["dbuy.order.orderDetails"]).toBe("Detalles del pedido");
    // Q2425: a meetup's line is the public spot, never the seller's home address.
    expect(code(CARD)).toContain(' place={order.handover === "meetup" ? <MeetupPlace orderId={order.orderId} /> : <PickupAddresses lines={order.lines} />}');
  });

  it("FTU-0803: in the 24-hour check window the card line and its button use the refund words, outside Details", () => {
    expect(enDeclBuy["dbuy.nx.checkIt"]).toBe("You have it. Something wrong? Ask for a refund by {when}. After that the sale is final.");
    const done = view({ facts: { ...facts, done: true, checkOpen: true }, action: null, bucket: "done" });
    render(<BuyerOrderHead view={done} open={false} onOpen={() => {}} onClose={() => {}} onProblem={() => {}} />);
    expect(screen.getByRole("button", { name: "Something wrong?" })).toHaveAttribute("data-order-something-wrong");
    expect(screen.getByRole("button", { name: "Pickup details" })).toHaveAttribute("aria-expanded", "false");
    expect(code(CARD)).toContain("onProblem={refundRequests && items > 0 ? () => { setOpen(true); goToRefund(); } : items === 0 && otherId ?");
  });

  it("FTU-1148: the I got it sheet's other button says what it is, and the line under the note names that button", () => {
    show(<GotItSheet open onOpenChange={() => {}} orderId="o1" porch={false} who="Dana" pending={false} onConfirm={() => {}} onProblem={() => {}} />);
    expect(screen.getByRole("button", { name: "Something's wrong with it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Something's not right" })).toBeNull();
    const we = screen.getByText("Tap Something's wrong with it and we'll look before anyone is paid.");
    expect(we).toHaveAttribute("data-got-it-we-look");
    // The line names the button it explains, word for word, so "it" never points at the refund note above it.
    expect(we.textContent).toContain(screen.getByRole("button", { name: "Something's wrong with it" }).textContent ?? "\u0000");
    expect(screen.queryByText("We'll look at it before anyone is paid.")).toBeNull();
    cleanup();
    show(<GotItSheet open onOpenChange={() => {}} orderId="o1" porch={false} free who="Dana" pending={false} onConfirm={() => {}} onProblem={() => {}} />);
    expect(document.querySelector("[data-got-it-we-look]")).toBeNull();
    expect(screen.getByText(enDeclBuy["dhs.gotItFree2"])).toBeInTheDocument();
    expect(esDeclPanels["dhs.weLookTap"]).toBe("Toque Algo está mal con el artículo y lo revisaremos antes de que se le pague a nadie.");
    expect(esDeclPanels["dhs.weLookTap"]).toContain(esDeclPanels["dhs.wrongWithIt"]);
    for (const k of ["dhs.wrongWithIt", "dhs.weLookTap", "dhs.gotItFree2"] as const) { plain(enDeclBuy[k]); expect(esDeclPanels[k]).toBeTruthy(); }
  });
});

const porchOrder: PaidOrder = { orderId: "o9", side: "buyer", handover: "porch", status: "paid", lines: [{ price_cents: 2000 } as PaidOrder["lines"][number]], deliveryTaskId: null };
const longAgo = new Date(Date.now() - 3 * 3600_000).toISOString();

describe("Q3-18 the porch pickup moment", () => {
  it("FTU-1146: once the porch photo is up, no They didn't show; before it the porch buyer's button reads It wasn't put out", async () => {
    hand.setOutAt = longAgo;
    show(<NoShowButton order={porchOrder} slotStart={longAgo} who="Dana" />);
    // Wait for the handover read to answer (the first paint, before it, draws no button either), then check the absence.
    await waitFor(() => expect(lastClient?.getQueryState(["declutter", "handover", porchOrder.orderId])?.status).toBe("success"));
    expect(document.querySelector("[data-no-show-button]")).toBeNull();
    // And it stays gone, never appearing late.
    await new Promise((r) => setTimeout(r, 30));
    expect(document.querySelector("[data-no-show-button]")).toBeNull();
    cleanup();
    hand.setOutAt = null;
    show(<NoShowButton order={porchOrder} slotStart={longAgo} who="Dana" />);
    const btn = await screen.findByRole("button", { name: "It wasn't put out" });
    expect(btn).toHaveAttribute("data-no-show-button");
    // The sheet it opens asks the same thing: nothing on the porch, never "didn't show".
    fireEvent.click(btn);
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Nothing on the porch?")).toBeInTheDocument();
    expect(within(sheet).queryByText(/didn't show/)).toBeNull();
    expect(enDeclBuy["dhs.nothingOnPorch"]).toBe("Nothing on the porch?");
    expect(esDeclPanels["dhs.nothingOnPorch"]).toBe("¿No hay nada en el porche?");
    cleanup();
    // A door pickup's buyer keeps "They didn't show" and its sheet's title.
    show(<NoShowButton order={{ ...porchOrder, handover: "pickup_home" }} slotStart={longAgo} who="Dana" />);
    fireEvent.click(await screen.findByRole("button", { name: enDeclBuy["dns.theyDidntShow"] }));
    expect(within(await screen.findByRole("dialog")).getByText("Dana didn't show?")).toBeInTheDocument();
    expect(enDeclBuy["dns.notPutOut"]).toBe("It wasn't put out");
    expect(esDeclPanels["dns.notPutOut"]).toBeTruthy();
  });

  it("FTU-1146: one Report a problem, I got it first and full width; the card has no pickup photo of its own", () => {
    const src = code(CARD);
    expect(src).toContain('const porchOutBuyer = order.handover === "porch" && order.side === "buyer" && !!handoverRow.data?.set_out_at;');
    expect(src).toContain("trigger={!porchOutBuyer && pickupTimeOver(booking, Date.now(), porchSeller, porchBuyerCard)}");
    expect(src).toContain('size="md" className="w-full"');
    // The porch panel on the card is the seller's only: no buyer PorchPanel, and it has no pickup photo button.
    // OWN-3 (FTU-0850): the seller's porch panel waits for the confirmed pickup spot (AfterSpotConfirmed).
    expect(src).toContain('{booking?.slot_start && order.handover === "porch" && order.side === "seller" && <AfterSpotConfirmed orderId={order.orderId}><PorchPanel');
    expect(src).not.toMatch(/order\.side === "buyer" && <PorchPanel/);
    expect(src).not.toContain("data-pickup-photo-button");
    expect(src).not.toContain("dho.addPickupPhoto");
    // The paid porch buyer's photo goes inside the "I got it" sheet.
    // FTU-1146 review: a free claim's porch buyer keeps the optional photo too (free words, no pay).
    expect(src).toContain("photo={porchBuyer ? <GotItPickupPhoto orderId={order.orderId} userId={userId} who={who} held={anyProblem} free={free} onDone={() => setAsking(false)} /> : undefined}");
    expect(enDeclSell["dho.addPickupPhoto"]).toBe("Add a pickup photo (optional)");
    expect(esDeclSell["dho.addPickupPhoto"]).toBeTruthy();
  });

  it("FTU-1146: the pickup photo link sits inside the I got it sheet with its hint, and sending it finishes the sale in place of the confirm", async () => {
    hand.setOutAt = new Date().toISOString();
    const done = vi.fn();
    const confirm = vi.fn();
    show(<GotItSheet open onOpenChange={() => {}} orderId="o1" porch who="Dana" pending={false} onConfirm={confirm} onProblem={() => {}}
      photo={<GotItPickupPhoto orderId="o1" userId="u1" who="Dana" held={false} onDone={done} />} />);
    const sheet = document.querySelector("[data-got-it-sheet]") as HTMLElement;
    const link = within(sheet).getByRole("button", { name: "Add a pickup photo (optional)" });
    expect(link).toHaveAttribute("data-pickup-photo-button", "");
    expect(sheet.querySelector("[data-pickup-photo-button]")).toBe(link);
    expect(within(sheet).getByText(enDeclSell["dho.hint.buyerPay"])).toBeInTheDocument();
    const input = within(sheet).getByLabelText(enDeclSell["dho.sr.buyerPay"]) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "pick.jpg", { type: "image/jpeg" })] } });
    const preview = await waitFor(() => { const el = document.querySelector("[data-picked-up-photo]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    expect(hand.calls).toEqual([]);
    fireEvent.click(within(preview).getByRole("button", { name: "Send photo · I have it" }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(hand.calls).toEqual(["upload", "porch_photo"]);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("FTU-1146: a held order's photo hint never says it pays the seller", () => {
    hand.setOutAt = new Date().toISOString();
    show(<GotItSheet open onOpenChange={() => {}} orderId="o1" porch who="Dana" pending={false} onConfirm={() => {}} onProblem={() => {}}
      photo={<GotItPickupPhoto orderId="o1" userId="u1" who="Dana" held onDone={() => {}} />} />);
    const sheet = document.querySelector("[data-got-it-sheet]") as HTMLElement;
    expect(within(sheet).getByText(enDeclSell["dho.hint.buyer"])).toBeInTheDocument();
    expect(sheet.textContent).not.toContain(enDeclSell["dho.hint.buyerPay"]);
  });
  it("FTU-1146 review: a free porch claim keeps its optional pickup photo: no pay words, and it says Enjoy it", async () => {
    hand.setOutAt = new Date().toISOString();
    const done = vi.fn();
    show(<GotItSheet open onOpenChange={() => {}} orderId="o1" porch free who="Dana" pending={false} onConfirm={() => {}} onProblem={() => {}}
      photo={<GotItPickupPhoto orderId="o1" userId="u1" who="Dana" held={false} free onDone={done} />} />);
    const sheet = document.querySelector("[data-got-it-sheet]") as HTMLElement;
    expect(within(sheet).getByRole("button", { name: "Add a pickup photo (optional)" })).toBeInTheDocument();
    expect(within(sheet).getByText(enDeclSell["dho.hint.buyer"])).toBeInTheDocument();
    expect(sheet.textContent).not.toContain(enDeclSell["dho.hint.buyerPay"]);
    const input = within(sheet).getByLabelText(enDeclSell["dho.sr.buyer"]) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(["x"], "pick.jpg", { type: "image/jpeg" })] } });
    const preview = await waitFor(() => { const el = document.querySelector("[data-picked-up-photo]"); expect(el).not.toBeNull(); return el as HTMLElement; });
    // The free sheet's words: nobody is paid.
    expect(preview.textContent).not.toMatch(/paid/i);
    fireEvent.click(within(preview).getByRole("button", { name: "Send photo · I have it" }));
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(hand.calls).toEqual(["upload", "porch_photo"]);
    const { toast } = await import("sonner");
    expect(toast).toHaveBeenCalledWith(enDeclSell["dho.pickedFree"]);
  });
});

describe("Q3-18 the item page", () => {
  it("V-211 review: the pickup-total note shows only when the item offers a pickup way", async () => {
    expect(offersPickup(undefined)).toBe(false);
    expect(offersPickup(null)).toBe(true);
    expect(offersPickup([])).toBe(false);
    expect(offersPickup(["delivery"])).toBe(false);
    expect(offersPickup(["seller_delivery", "delivery"])).toBe(false);
    expect(offersPickup(["porch"])).toBe(true);
    expect(offersPickup(["meetup", "delivery"])).toBe(true);
    for (const [ways, shows] of [[["porch"], true], [["meetup"], true], [null, true], [[], false], [["delivery"], false], [["seller_delivery"], false]] as const) {
      hand.ways = ways === null ? null : [...ways];
      const v = show(<ItemTotalPickupNote itemId="i1" />);
      if (shows) expect(await screen.findByText("That's the total if you pick it up. Delivery costs extra.")).toHaveAttribute("data-item-total-note", "");
      else {
        // The ways were read and the render settled; still no note.
        await waitFor(() => expect(hand.calls).toContain("ways"));
        await new Promise((r) => setTimeout(r, 0));
        expect(document.querySelector("[data-item-total-note]"), JSON.stringify(ways)).toBeNull();
      }
      v.unmount();
      hand.calls = [];
    }
  });

  it("V-211: the buyer's price says it is the pickup total", () => {
    expect(enItemPage["ip.totalPickup"]).toBe("That's the total if you pick it up. Delivery costs extra.");
    expect(esItemPage["ip.totalPickup"]).toBeTruthy();
    plain(enItemPage["ip.totalPickup"]);
    const item = [code("src/components/declutter/DeclutterItemView.tsx"), code("src/components/declutter/declutterItemLazy.tsx"), code("src/components/declutter/useItemSellerReads.ts")].join("\n");
    expect(item).toContain("{it.current_price_cents > 0 && !isSeller && !boughtByMe && forSale && soldCents === null && <ItemTotalPickupNote itemId={itemId} />}");
  });

  it("V-212 stays credited to FTU-0777: the porch row explains porch pickup once, with its hours", async () => {
    hand.places = [{ label: null, area: "Mid City", weekdays: [1], windows: [{ weekday: 1, starts: "09:00", ends: "17:00" }] }];
    show(<ItemPickupBlock itemId="i1" sellerId="s1" guest={false} porchOk areaLabel="Mid City" free={false} isSeller={false} showAddressNote readTimes />);
    await waitFor(() => expect(document.querySelector('[data-item-pickup-hours="porch"]')).not.toBeNull());
    const row = document.querySelector('[data-item-pickup-words="porch"]')?.closest("li") as HTMLElement;
    expect(row.querySelector('[data-item-pickup-words="porch"]')?.textContent).toBe(enDeclPanels["pb.words.porch"]);
    expect(row.textContent?.match(/No need to meet/g)?.length).toBe(1);
    expect(row.querySelector("[data-item-porch-how]")).toBeNull();
  });

  it("the no-Helpr card's words live only in the delivery dictionary, never on the Buying tab's first load", () => {
    expect(Object.keys(enDeclBuy).filter((k) => k.startsWith("dnh."))).toEqual([]);
    expect(Object.keys(enDeclBuy).length).toBeGreaterThan(20);
  });
});

describe("Q3-18 review follow-ups", () => {
  it("FTU-1146: the buyer's porch-photo caption points at I got it, the card's one way to finish, in both languages", async () => {
    expect(enDeclSell["dho.porchOutBuyerCap"]).toBe("This photo shows where it is. Something wrong? Report it before you tap I got it.");
    expect(esDeclSell["dho.porchOutBuyerCap"]).toBe("Esta foto muestra dónde está. ¿Algo está mal? Repórtelo antes de tocar Lo recibí.");
    plain(enDeclSell["dho.porchOutBuyerCap"]);
    hand.setOutAt = "2026-12-01T15:00:00Z";
    show(<PorchOutPhoto orderId="o1" side="buyer" onProblem={() => {}} />);
    const cap = await waitFor(() => { const c = document.querySelector("[data-porch-photo] figcaption"); expect(c).not.toBeNull(); return c as HTMLElement; });
    expect(cap.textContent).toBe(enDeclSell["dho.porchOutBuyerCap"]);
    expect(document.body.textContent).not.toMatch(/pickup photo\./);
  });

  it("FTU-1266: a signed-out visitor gets the platform's setup fee, like a new member, once it has loaded", () => {
    guest.on = true;
    guest.fee = { data: 250, isSuccess: true };
    const wrap = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
    expect(renderHook(() => useDeliverFirstPayFee(), { wrapper: wrap }).result.current).toEqual({ feeCents: 250, feeKnown: true });
    guest.fee = { data: undefined, isSuccess: false };
    expect(renderHook(() => useDeliverFirstPayFee(), { wrapper: wrap }).result.current.feeKnown).toBe(false);
    // A member still reads their own profile's answer (mocked here as nothing owed).
    guest.on = false;
    guest.fee = { data: 250, isSuccess: true };
    expect(renderHook(() => useDeliverFirstPayFee(), { wrapper: wrap }).result.current).toEqual({ feeCents: 0, feeKnown: true });
  });

  it("FTU-1266: the guest Deliver explainer shows the first-payout fee line a new member sees", () => {
    guest.on = true;
    guest.fee = { data: 250, isSuccess: true };
    show(<DeliverExplainer />);
    expect(document.querySelector("[data-deliver-pay-fee]")?.textContent).toBe("Your first delivery pays $2.50 less, for the one-time account setup fee.");
  });
});
