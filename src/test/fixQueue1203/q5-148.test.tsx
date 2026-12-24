/**
 * Fix queue 12-3, packets Q5-148 (SectionScreen, ShortTour, bug report, toasts and neighbours) and Q5-140 (Declutter
 * Selling, porch handover, offer trade). One test per finding, each named with its id; copy-only and style-only
 * findings share a test named with all their ids.
 *
 * @mutate src/components/rentals/rentalsUi.tsx | <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null} showAdd={false}> | <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null}>
 * @mutate src/components/sections/sectionPageTitle.ts | const noun = title ?? "Home"; | const noun = title ?? "Dashboard";
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |   usePageTitle("Declutter: used things for sale near you — Helpr");\n |
 * @mutate src/components/support/BugReportAttachments.tsx | : i.label === "App build" ? plainAppVersion(context.platform, BUILT_AT) : i.value}</dd> | : i.value}</dd>
 * @mutate src/components/tour/ShortTour.tsx |             onDone();\n            el?.click(); |             onDone();
 * @mutate src/components/ui/PhotoPickButton.tsx |       {picked && thumb && ( |       {false && thumb && (
 * @mutate src/components/ui/stickyActionHeight.ts |     heights.set(key, Math.max(0, window.innerHeight - bar.getBoundingClientRect().top)); |     heights.set(key, bar.getBoundingClientRect().height);
 * @mutate src/hooks/useHelprActivity.ts |         if (!auth.session) { |         if (false) {
 * @mutate src/components/declutter/DeclutterMineViews.tsx |       {chipsHoldSomething && <StatusChips |       {true && <StatusChips
 * @mutate src/components/declutter/DeclutterMineViews.tsx | <div className={`grid gap-3 ${pricedLive ? "sm:grid-cols-2" : ""}`} data-shop-tools=""> | <div className="grid gap-3 sm:grid-cols-2" data-shop-tools="">
 * @mutate src/lib/declutter/timeLeft.ts |   return new Date(iso).toLocaleTimeString(locale(), { timeZone: CENTRAL, hour: "numeric", minute: "2-digit" }); |   return new Date(iso).toLocaleTimeString(locale(), { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
 * @mutate src/components/declutter/DeliveryOnlinePill.tsx |     <Link to="/declutter?tab=deliver" className={pill} |     <Link to="/declutter?view=deliver" className={pill}
 * @mutate src/components/declutter/SellMeetupSpots.tsx |   const here = place ? { lat: Number(place.lat), lng: Number(place.lng) } |   const here = false ? { lat: Number(place.lat), lng: Number(place.lng) }
 * @mutate src/components/declutter/DeclutterPriceNudge.tsx |   if (hidden \|\| due.length === 0) return null; |   if (due.length === 0) return null;
 * @mutate src/components/declutter/DeclutterPriceNudge.tsx |     if (firstId) open(firstId); |     if (false) open(firstId);
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";

const rpc = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc, auth: { getSession: () => Promise.resolve({ data: { session: session.current } }) } },
}));
vi.mock("@/components/mobileNav/useSectionTabs", () => ({ useSectionTabs: () => [] }));
vi.mock("@/components/tour/startPicks", () => ({ useStartPicks: () => [] }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null, user: null }) }));

import { enDeclBrowse } from "@/lib/i18n/enDeclBrowse";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enOfferTrade } from "@/lib/i18n/enOfferTrade";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enFrontDoor } from "@/lib/i18n/enFrontDoor";
import { esFrontDoor } from "@/lib/i18n/esFrontDoor";
import { sectionByKey } from "@/components/sections/sectionsConfig";
import { BugReportAttachments, plainAppVersion } from "@/components/support/BugReportAttachments";
import ShortTour, { tourSteps } from "@/components/tour/ShortTour";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { STICKY_ACTION_H_VAR, trackStickyActionTop } from "@/components/ui/stickyActionHeight";
import { useHelprActivity } from "@/hooks/useHelprActivity";
import { acceptPendingCopy, awardBlockCopy } from "@/lib/awardGate";
import { HELPR_TASK_RPC_ERROR_COPY } from "@/lib/helprTasks/errorCopy";
import { orderClock } from "@/lib/declutter/timeLeft";
import { porchDayWords } from "@/components/declutter/DeclutterPorchDay";
import { SellMeetupSpots } from "@/components/declutter/SellMeetupSpots";
import { PriceNudgeSummary, usePriceNudgeFirst } from "@/components/declutter/DeclutterPriceNudge";
import { enDeclTop5 } from "@/lib/i18n/enDeclTop5";
import { esDeclTop5 } from "@/lib/i18n/esDeclTop5";
import type { DeclutterItem } from "@/lib/declutter/api";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";

const src = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

afterEach(() => cleanup());

describe("Q5-148", () => {
  it("FTU-1595: the Homes Coming soon screen has no working-looking Add a property button, like Shops", () => {
    const homes = src("components/rentals/rentalsUi.tsx");
    const soon = homes.slice(homes.indexOf("export function HomesOpensSoon"));
    expect(soon).toMatch(/<SectionScreen section="homes"[^>]*showAdd=\{false\}/);
  });

  it("FTU-0178 + FTU-0737: Home's tab says Home, and Declutter Browse keeps the server head's description", () => {
    // Q3-34 (FTU-0176): the noun is worded in the reader's language by sectionPageTitle.ts; its English stays Home.
    expect(src("components/sections/SectionScreen.tsx")).toContain('usePageTitle(`${pageTitleNoun(title)} — Helpr`);');
    expect(src("components/sections/sectionPageTitle.ts")).toContain('const noun = title ?? "Home";');
    expect(src("components/sections/SectionScreen.tsx")).not.toContain('"Dashboard"');
    expect(src("components/sections/sectionPageTitle.ts")).not.toContain('"Dashboard"');
    const head = readFileSync(resolve(__dirname, "../../lib/publicPageMeta.mjs"), "utf8").match(/"\/declutter": \{\s*title: "([^"]+)"/)?.[1];
    expect(head).toBe("Declutter: used things for sale near you — Helpr");
    expect([src("components/declutter/DeclutterBrowseView.tsx"), src("components/declutter/declutterBrowseParts.ts")].join("\n")).toContain(`usePageTitle("${head}");`);
  });

  it("FTU-1082: one full name for Sell, the desktop bar's", () => {
    expect(enDeclBrowse["decl.sellSomething"]).toBe("Sell an item");
    expect(enDeclBrowse["decl.sellSomething"]).toBe(sectionByKey("declutter").add?.label);
    expect(esDeclutter["decl.sellSomething"]).toBe("Vender un artículo");
  });

  it("FTU-1562: App version reads as where it runs and the day it was built, never the commit hash", () => {
    expect(plainAppVersion("web (iPhone, Safari)", "2026-12-02T18:00:00Z")).toBe("Website, Dec 2");
    expect(plainAppVersion("ios app (iPhone)", "2026-12-02T18:00:00Z")).toBe("Phone app, Dec 2");
    expect(plainAppVersion("web (Mac, Chrome)", "")).toBe("Website");
    const { container } = render(
      <BugReportAttachments context={{ screen: "Home", route: "/home", viewport: "375 x 812", platform: "web (iPhone, Safari)", build: "997a484df9", errors: [] }} />,
    );
    expect(container.textContent).not.toContain("997a484df9");
    expect(container.textContent).toMatch(/App version\s*Website/);
    expect(enFrontDoor["fd.bug.website"]).toBe("Website");
    expect(esFrontDoor["fd.bug.website"]).toBe("Sitio web");
    expect(esFrontDoor["fd.bug.phoneApp"]).toBeTruthy();
  });

  it("FTU-0126: the tour names the Inbox's messages and updates, a picture (not a photo), and says anyone can post or apply", () => {
    const phone = tourSteps([], true, false);
    const desktop = tourSteps([], true, true);
    expect(phone.find((s) => s.target === "messages")?.text).toBe("Messages and updates land up here. Money and settings are under You (tap your photo)");
    expect(desktop.find((s) => s.target === "messages")?.text).toBe("Messages and updates land here. Money and settings are under You");
    expect(phone.find((s) => s.target === "jobs")?.text).toMatch(/Anyone can post a job or apply$/);
  });

  it("FTU-0127: a tap on the lit tab ends the tour and opens that tab", () => {
    const onTab = vi.fn();
    const tab = document.createElement("button");
    tab.setAttribute("data-dock-tab", "/home");
    tab.addEventListener("click", onTab);
    tab.getBoundingClientRect = () => ({ top: 760, left: 10, right: 70, bottom: 800, width: 60, height: 40, x: 10, y: 760, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(tab);
    const onDone = vi.fn();
    render(<ShortTour onDone={onDone} />);
    const hit = document.querySelector("[data-coach-hit]") as HTMLElement;
    expect(hit).not.toBeNull();
    fireEvent.click(hit);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onTab).toHaveBeenCalledTimes(1);
    tab.remove();
  });

  describe("FTU-1006 + FTU-1288: a photo step shows the photo taken, not its file name", () => {
    const create = vi.fn(() => "blob:photo-1");
    const revoke = vi.fn();
    beforeEach(() => {
      Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    });
    it("a thumbnail with the name as its alt, revoked when the photo changes", () => {
      const file = new File(["x"], "IMG_4821.jpg", { type: "image/jpeg" });
      const { rerender } = render(<PhotoPickButton id="p1" onPick={() => {}} picked={file} />);
      const img = screen.getByRole("img", { name: "IMG_4821.jpg" });
      expect(img).toHaveAttribute("src", "blob:photo-1");
      expect(screen.queryByText("IMG_4821.jpg")).toBeNull();
      rerender(<PhotoPickButton id="p1" onPick={() => {}} picked={null} />);
      expect(revoke).toHaveBeenCalledWith("blob:photo-1");
      expect(screen.queryByRole("img")).toBeNull();
    });
  });

  it("FTU-1623: a bar floating over the dock publishes its top edge, so a toast clears the whole bar", () => {
    const bar = document.createElement("div");
    bar.getBoundingClientRect = () => ({ top: window.innerHeight - 160, height: 48, left: 0, right: 375, bottom: window.innerHeight - 112, width: 375, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const stop = trackStickyActionTop(bar);
    expect(document.documentElement.style.getPropertyValue(STICKY_ACTION_H_VAR)).toBe("160px");
    stop();
    expect(document.documentElement.style.getPropertyValue(STICKY_ACTION_H_VAR)).toBe("");
    for (const f of ["pages/posts/BulkDismissBar.tsx", "components/declutter/OrdersUpdating.tsx", "components/declutter/DeliveryOnlinePill.tsx"]) {
      expect(src(f), f).toMatch(/useStickyActionTopRef<[A-Za-z]+>\(\)/);
    }
  });

  it("FTU-1698: a guest's Post a job makes no get_parish_activity request; a member's still does", async () => {
    rpc.mockReset();
    session.current = null;
    const guest = renderHook(() => useHelprActivity("Orleans"));
    await waitFor(() => expect(guest.result.current.loading).toBe(false));
    expect(rpc).not.toHaveBeenCalled();
    expect(guest.result.current.activity).toBeNull();
    guest.unmount();
    session.current = { user: { id: "u1" } };
    rpc.mockResolvedValue({ data: [{ parish: "Orleans", helper_count: 5 }], error: null });
    const member = renderHook(() => useHelprActivity("Orleans"));
    await waitFor(() => expect(member.result.current.activity).toEqual({ count: 5, parish: "Orleans" }));
    expect(rpc).toHaveBeenCalledWith("get_parish_activity", { p_limit: 64 });
  });

  it("FTU-0129 + FTU-0345: no false 'Photos stay private' promise, and sentence-case titles", () => {
    const perm = src("hooks/permissionRationaleCopy.ts");
    expect(perm).not.toContain("Photos stay private");
    expect(perm).not.toMatch(/title: "(Camera Access|Photo Library)"/);
    expect(perm).toContain("Listing and profile photos are public.");
    expect(acceptPendingCopy(["stripe_id"]).title).toBe("Thanks for accepting");
    expect(awardBlockCopy("helper_unknown").title).toBe("We couldn't check your account");
  });
});

describe("Q5-140", () => {
  it("FTU-1205 + FTU-1222: no status chips for a seller with nothing listed; Away mode is full width when alone", () => {
    const mine = src("components/declutter/DeclutterMineViews.tsx");
    expect(mine).toMatch(/\{chipsHoldSomething && <StatusChips/);
    expect(mine).toContain("const chipsHoldSomething = hasListings || toAnswer > 0 || history > 0 ||");
    expect(mine).toContain('<div className={`grid gap-3 ${pricedLive ? "sm:grid-cols-2" : ""}`} data-shop-tools="">');
  });

  it("FTU-0800 + FTU-1177 + FTU-0882: Or offer a trade is a text link; pickup links use the shared Button; seller cards wear the sell card tokens", () => {
    const trade = src("components/declutter/DeclutterOfferTrade.tsx");
    expect(trade).toMatch(/variant="link" size="inlineTap"[\s\S]{0,90}\{t\("dp\.orOfferTrade"\)\}/);
    expect(trade).not.toMatch(/variant="outline" className="w-full" onClick=\{\(\) => setOpen\(true\)\}/);
    expect(enOfferTrade["dp.orOfferTrade"]).toBe("Or offer a trade");
    expect(esDeclPanels["dp.orOfferTrade"]).toBeTruthy();
    const day = src("components/declutter/DeclutterPickupDayCard.tsx");
    expect(day.match(/<Button asChild variant="outline" size="sm" className="rounded-full">\s*<a href=/g)?.length).toBe(2);
    expect(day).not.toMatch(/<a [^>]*className="inline-flex min-h-11/);
    for (const f of ["DeclutterPriceHint.tsx", "DeclutterDeliverEntry.tsx", "declutterSellingParts.tsx", "DeclutterBunchSection.tsx", "DeclutterSalesWaiting.tsx"]) {
      const s = src(`components/declutter/${f}`);
      expect(s, f).not.toMatch(/rounded-xl|rounded-2xl/);
      expect(s, f).toContain("rounded-[20px]");
    }
    for (const f of ["DeclutterPriceHint.tsx", "DeclutterDeliverEntry.tsx"]) expect(src(`components/declutter/${f}`), f).not.toMatch(/\btext-(sm|xs)\b/);
    expect(src("components/declutter/DeclutterEditListing.tsx")).toContain('<Button type="submit" variant="primary" className="w-full rounded-full font-semibold"');
  });

  it("FTU-0999: a Helpr's refused pickup time is told in a Helpr's words, not the buyer's deadline", () => {
    expect(HELPR_TASK_RPC_ERROR_COPY.helpr_task_accept.invalid_slot).toBe("That pickup time isn't open any more. Pick another of the seller's pickup times.");
  });

  it("FTU-0832: card clocks are Louisiana's, and a porch day's Today is Louisiana's today", () => {
    expect(orderClock("2026-11-19T21:02:00Z")).toBe("3:02 PM");
    // 9 PM Thursday in Louisiana is already Friday in UTC: the porch day is still Today.
    expect(porchDayWords("2026-11-19", new Date("2026-11-20T03:00:00Z"))).toBe("Today");
    expect(porchDayWords("2026-11-20", new Date("2026-11-20T03:00:00Z"))).toBe("Tomorrow");
    for (const f of ["DeclutterPorchHandover.tsx", "DeclutterRefundReturn.tsx", "DeclutterHandoverSheets.tsx", "SellerHandedOver.tsx", "DeclutterPickupDayCard.tsx"]) {
      expect(src(`components/declutter/${f}`), f).not.toMatch(/toLocale(Time|Date)?String\(\[\]/);
    }
  });

  it("FTU-1172: the seller's porch photo opens full size in the app's viewer", () => {
    const porch = src("components/declutter/DeclutterPorchHandover.tsx");
    expect(porch).toContain('useInAppPhotoViewer([url.data], [t("ho.porchPhotoAlt")])');
    expect(porch).toMatch(/<PhotoOpenButton onClick=\{\(\) => openPhoto\(0\)\}[\s\S]{0,300}<img src=\{url\.data\} alt=\{t\("ho\.porchPhotoAlt"\)\}/);
    expect(enDeclSell["ho.porchPhotoAlt"]).toBe("Where the item was left");
    expect(esDeclSell["ho.porchPhotoAlt"]).toBeTruthy();
  });

  it("FTU-1792 + FTU-1207 + FTU-1002 + FTU-1290: plain words for photo-less relist, the trades prompt, the second person and can't-finish", () => {
    expect(enDeclutter["dsl.hist.takenDown"]).toBe("Taken down. Buyers can't see it, and its photos were removed.");
    expect(enDeclutter["dsl.hist.relist"]).toBe("List again with new photos");
    expect(esDeclutter["dsl.hist.relist"]).toBe("Publicar de nuevo con fotos nuevas");
    expect(enDeclutter["decl.tp.noThanks"]).toBe("No thanks");
    expect(enDeclutter["decl.tp.later"]).toBe("You can turn trades on for any listing in Manage listing.");
    expect(esDeclutter["decl.tp.later"]).toBeTruthy();
    const prompt = src("components/declutter/DeclutterTradesPrompt.tsx");
    expect(prompt).not.toContain(">Not now<");
    expect(prompt).toContain('{t("decl.tp.later")}');
    expect(enDeclSell["ddv.v.second"]).toBe("I can bring a second person for extra large items. That delivery pays {pay}, and you share it with them.");
    expect(enDeclDeliver["ddv.cf.l.cant_finish"]).toBe("My vehicle broke down, or I can't finish it myself");
    expect(esDeclDeliver["ddv.cf.l.cant_finish"]).not.toBe("Mi vehículo, o no puedo terminar");
  });

  it("FTU-1282: the online pill links ?tab=deliver, makes room at the page end, and steps aside on the Deliver tab", () => {
    const pill = src("components/declutter/DeliveryOnlinePill.tsx");
    expect(pill).toContain('<Link to="/declutter?tab=deliver"');
    expect(pill).not.toContain("?view=deliver\"");
    // Q4-02 (DEC-218) adds its own-bottom-bar rules after onDeliverTab in the same condition.
    expect(pill).toMatch(/placement === "dock" && \(isWebDesktop \|\| onDeliverTab\b/);
    expect(pill).toContain('classList.add("has-online-pill")');
    expect(readFileSync(resolve(__dirname, "../../index.css"), "utf8")).toMatch(/html\.has-online-pill \{ --section-fab-clearance: 4\.5rem; \}/);
  });

  it("FTU-1783: police meet-spot suggestions are nearest the seller's pickup place first, three shown", async () => {
    // Lafayette pickup place; Acadia and Baton Rouge come first alphabetically, Lafayette's own spot is nearest.
    const spots = [
      { id: "a", name: "Acadia Parish Sheriff", address: "1 Crowley St, Crowley, LA", area: "Crowley", lat: 30.214, lng: -92.374 },
      { id: "b", name: "Baton Rouge Police", address: "9000 Airline Hwy, Baton Rouge, LA", area: "Baton Rouge", lat: 30.45, lng: -91.1 },
      { id: "n", name: "New Iberia Police", address: "457 E Main St, New Iberia, LA", area: "New Iberia", lat: 30.003, lng: -91.818 },
      { id: "l", name: "Lafayette Parish Sheriff Safe Exchange Zone", address: "316 W Main St, Lafayette, LA", area: "Lafayette", lat: 30.224, lng: -92.02 },
    ];
    rpc.mockImplementation(async (fn: string) => {
      if (fn === "declutter_meetup_spot_suggestions") return { data: spots, error: null };
      if (fn === "declutter_my_porch_places") return { data: [{ id: "pp", position: 0, label: "Home", address: "100 Jefferson St, Lafayette, LA", area: "Lafayette", lat: 30.226, lng: -92.019, weekdays: [6] }], error: null };
      return { data: [], error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(<QueryClientProvider client={qc}><SellMeetupSpots /></QueryClientProvider>);
    await waitFor(() => expect(container.querySelectorAll("[data-meetup-suggestion]").length).toBe(3));
    await waitFor(() => expect(container.querySelector("[data-meetup-suggestion]")?.getAttribute("data-meetup-suggestion")).toBe("l"));
    const shown = [...container.querySelectorAll("[data-meetup-suggestion]")].map((b) => b.getAttribute("data-meetup-suggestion"));
    expect(shown).toEqual(["l", "n", "a"]);
    rpc.mockReset();
  });

  describe("FTU-0867 + FTU-1204: one price nudge on Selling, and the To do row acts", () => {
    const item = (id: string) => ({ id, status: "live" }) as unknown as DeclutterItem;

    it("the line is hidden while the To do card carries it, and its words are keys in both languages", () => {
      const { container, rerender } = render(<PriceNudgeSummary due={[item("i1"), item("i2")]} onOpen={() => {}} hidden />);
      expect(container.textContent).toBe("");
      rerender(<PriceNudgeSummary due={[item("i1"), item("i2")]} onOpen={() => {}} />);
      expect(container.textContent).toBe("2 listings haven't sold in 2 weeks. Drop prices");
      expect(enDeclTop5["dt5.nudge.drop1"]).toBe("Drop the price");
      expect(esDeclTop5["dt5.nudge.many"]).toContain("{n}");
      expect(src("components/declutter/DeclutterPriceNudge.tsx")).not.toMatch(/listings haven't|"Drop prices"/);
      expect([src("components/declutter/DeclutterHomeView.tsx"), src("components/declutter/DeclutterMyListingsView.tsx")].join("\n")).toContain("onOpen={openNudge} hidden={nudge.onWholeTab} />");
    });

    it("the To do drops row opens Change price for the first listing due (manage=first), not the Listings chip", () => {
      expect(src("components/declutter/DeclutterMineViews.tsx")).toContain("onPick={(g) => toggle(g)} onDrops={openFirstNudge} />}");
      expect(src("components/declutter/SellingHome.tsx")).toContain('onClick={() => (r.key === "drops" && onDrops ? onDrops() : onPick(r.group))}');
      const open = vi.fn();
      const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={["/declutter?tab=selling&manage=first&drop=1"]}>{children}</MemoryRouter>;
      renderHook(() => usePriceNudgeFirst([item("i2"), item("i1")], open), { wrapper });
      expect(open).toHaveBeenCalledWith("i2");
    });
  });
});
