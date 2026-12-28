/**
 * Fix queue 1203, packets Q5-141 (Declutter: settings, order card, route stop, AI draft) and Q5-138 (Search and Find a
 * Helpr). Low findings; behaviour where it is cheap to render, the words and classes otherwise.
 *
 * @mutate src/components/landing/HeroSection.tsx |     if (!query.trim()) { |     if (false) {
 * @mutate src/components/declutter/OrderSteps.tsx | : checking ? [...words.slice(0, last), "Checking it"] : words; | : words;
 * @mutate src/components/declutter/OrderCardHead.tsx | "ho.title.sellerHomeYou" : "ho.title.pickup_home" | "ho.title.sellerHomeYou" : "dbuy.how.home"
 * @mutate src/components/declutter/OrderCardHead.tsx | ${order.status === "refunded" ? "text-muted-foreground line-through" : | ${false ? "text-muted-foreground line-through" :
 * @mutate src/components/declutter/CancelledOrderNote.tsx | data-cancelled-order="">{t("dbuy.cancelled.nothing")}</p>; | data-cancelled-order="">This order was cancelled and refunded to your card, so there's nothing to pick up.</p>;
 * @mutate src/components/declutter/ListedWhatNext.tsx |       secondary={{ label: t("decl.lwn.another"), onClick: () => navigate(SELL_START_PATH) }} |       secondary={undefined}
 * @mutate src/components/declutter/SellAiDraft.tsx | {!oneScreen && <p className="text-ds-13 | {true && <p className="text-ds-13
 * @mutate src/components/declutter/DeliveryRouteMap.tsx |     if (isNativePlatform) { |     if (false) {
 * @mutate src/components/sections/ExploreSearchEntry.tsx |   const label = t("srch.fieldJI"); |   const label = "Search all sections";
 * @mutate src/components/declutter/GoOnlineCard.tsx |   const pickHours = (h: number) => { setHours(h); if (online) flip.mutate({ on: true, h, r: radius }); }; |   const pickHours = (h: number) => { setHours(h); };
 * @mutate src/components/declutter/GoOnlineCard.tsx | { action: { label: tl("ddv.online.addZip"), onClick: openProfile } } | {}
 * @mutate src/lib/declutter/autoFree.ts |   if (days === null) return ""; |   if (days === null) return t("lp.afNever");
 * @mutate src/lib/i18n/enListingParts.ts |   "lp.ld.tradesOff": "Let buyers offer one of their listings as a swap instead of cash. Pickup only, and if you accept, your item is held for them.", |   "lp.ld.tradesOff": "Buyers can't offer a trade.",
 * @mutate src/pages/helprs/FindHelprs.tsx |         {q.data && q.data.full && shownHelprs >= q.data.helprs.length && ( |         {false && (
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "@/test/helpers/blankNonCode";

const goSignedInOr = vi.hoisted(() => vi.fn());
vi.mock("@/components/landing/goSignedInOr", () => ({ goSignedInOr }));
vi.mock("@/components/landing/LandingProof", () => ({ LandingProof: () => null }));

import HeroSection from "@/components/landing/HeroSection";
import { OrderSteps } from "@/components/declutter/OrderSteps";
import { OrderCardHead } from "@/components/declutter/OrderCardHead";
import { CancelledOrderNote } from "@/components/declutter/CancelledOrderNote";
import type { PaidOrder } from "@/components/declutter/paidOrders";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const code = (p: string) => blankComments(readFileSync(join(process.cwd(), p), "utf8"));
const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{ui}</MemoryRouter>
  </QueryClientProvider>
);
const order = (patch: Partial<PaidOrder>): PaidOrder => ({
  orderId: "o1", side: "buyer", handover: "pickup_home", status: "paid", deliveryTaskId: null,
  lines: [{ item_id: "i1", item_title: "Blue lamp", price_cents: 3500, photo_path: null } as PaidOrder["lines"][number]],
  ...patch,
});

describe("Q5-138 Search and Find a Helpr", () => {
  it("FTU-0058: an empty hero search stays on the page and focuses the box; words still search", () => {
    const { container } = render(<MemoryRouter><HeroSection /></MemoryRouter>);
    const form = container.querySelector("[data-testid='landing-search']") as HTMLFormElement;
    const input = form.querySelector("input[type='search']") as HTMLInputElement;
    fireEvent.submit(form);
    expect(goSignedInOr).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "couch" } });
    fireEvent.submit(form);
    expect(goSignedInOr).toHaveBeenCalledTimes(1);
    expect(goSignedInOr.mock.calls[0][1]).toBe("/search?q=couch");
  });

  it("FTU-0190 FTU-0216: no 'sections' jargon in the search icon or the search start line", () => {
    const entry = code("src/components/sections/ExploreSearchEntry.tsx");
    expect(entry).not.toContain("Search all sections");
    expect(entry).toContain('const label = t("srch.fieldJI");');
    expect(en["srch.fieldJI"]).toBe("Search jobs and items");
    expect(en["srch.everySection"]).toBe("Find jobs and items for sale across Louisiana.");
    expect(es["srch.everySection"]).not.toMatch(/secci/);
  });

  it("FTU-0229: past 30 Helprs the list says so instead of just stopping", () => {
    const s = code("src/pages/helprs/FindHelprs.tsx");
    expect(s).toContain("const HELPRS_MAX = 30;");
    expect(s).toContain("p_limit: HELPRS_MAX");
    // GRO-14: "full" is what the server sent, counted before nameless members are left out.
    expect(s).toContain("full: (res.data ?? []).length >= HELPRS_MAX");
    expect(s).toMatch(/q\.data\.full && shownHelprs >= q\.data\.helprs\.length[\s\S]{0,200}pub\.helprs\.capped/);
    expect(en["pub.helprs.capped"]).toBe("Showing 30. Add your town or a skill to narrow it down.");
    expect(es["pub.helprs.capped"]).toBeTruthy();
  });

  it("V-169 V-170 V-171: More skills is a chip in the row, the phone row fades at the edge, the label asks in plain words", () => {
    const s = code("src/pages/helprs/FindHelprs.tsx");
    const more = s.slice(s.lastIndexOf("<Button", s.indexOf('data-more-skills=""')), s.indexOf('data-more-skills=""'));
    expect(more).toContain("rounded-full border-[1.5px] border-foreground/70");
    // 44px tall like the chips beside it: the shared Button's sm rung (h-11), never a hand-set height.
    expect(more).toContain('size="sm"');
    expect(more).not.toMatch(/\b(?:min-)?h-(?:\d|\[)/);
    expect(s).toContain("[mask-image:linear-gradient(to_right,#000_85%,transparent)] lg:[mask-image:none]");
    expect(en["pub.helprs.skill"]).toBe("What do you need help with?");
    expect(es["pub.helprs.skill"]).toBe("¿Con qué necesita ayuda?");
  });

  it("FTU-0093: Helprs near you says who they are, links to the full list, and speaks Spanish", () => {
    const s = code("src/pages/home/homeDashboard/HelprsNearYou.tsx");
    expect(s).toContain('<Link to="/helprs"');
    expect(s).toContain('{t("home.near.sub")}');
    expect(s).not.toMatch(/"A neighbor"|`\$\{name\}, active now`|>\s*Helprs near you\s*</);
    expect(en["home.near.sub"]).toBe("Neighbors who do jobs. Tap one to see their profile and offer a job.");
    for (const k of ["home.near.title", "home.near.sub", "home.near.seeAll", "home.near.neighbor", "home.near.activeNow"] as const) expect(es[k], k).toBeTruthy();
  });
});

describe("Q5-141 Declutter", () => {
  it("FTU-0837: the bar says Checking it while the buyer's 24 hours run, Done after", () => {
    const facts = { handover: "pickup_home" as const, side: "buyer" as const, booked: true, pickedUp: true, done: true };
    const { container, rerender } = render(<OrderSteps facts={{ ...facts, checkOpen: true }} />);
    expect(container.textContent).toContain("Checking it");
    expect(container.textContent).not.toContain("Done");
    rerender(<OrderSteps facts={{ ...facts, checkOpen: false }} />);
    expect(container.textContent).toContain("Done");
    expect(es["dbuy.step.Checking it"]).toBeTruthy();
  });

  it("FTU-0829 FTU-1170: the order card names the pickup the way checkout did", () => {
    const { container, unmount } = render(wrap(<OrderCardHead order={order({})} userId="me" />));
    expect(container.textContent).toContain(en["ho.title.pickup_home"]);
    unmount();
    const meet = render(wrap(<OrderCardHead order={order({ handover: "meetup" })} userId="me" />));
    expect(meet.container.textContent).toContain(en["ho.title.meetup"]);
    // The door tips heading no longer gives the same way a third name.
    expect(en["dbk.door"]).toBe("Before you meet");
  });

  it("FTU-0833: a refunded order's price is muted and struck through; the buyer note no longer repeats the refund", () => {
    const { container, unmount } = render(wrap(<OrderCardHead order={order({ status: "refunded" })} userId="me" paidCents={3745} />));
    const price = container.querySelector("[data-order-head-price]")!;
    expect(price.className).toContain("line-through");
    expect(price.className).not.toContain("accent-ink");
    unmount();
    const live = render(wrap(<OrderCardHead order={order({})} userId="me" paidCents={3745} />));
    expect(live.container.querySelector("[data-order-head-price]")!.className).toContain("accent-ink");
    live.unmount();
    render(wrap(<CancelledOrderNote side="buyer" />));
    expect(screen.getByText("Nothing to pick up.")).toBeTruthy();
    expect(screen.queryByText(/refunded/)).toBeNull();
  });

  it("FTU-1257: the 'listing is live' sheet offers a way back into Sell (FTU-0851's List another item)", () => {
    expect(code("src/components/declutter/ListedWhatNext.tsx")).toContain('secondary={{ label: t("decl.lwn.another"), onClick: () => navigate(SELL_START_PATH) }}');
    expect(en["decl.lwn.another"]).toBe("List another item");
    expect(en["decl.lwn.sellAnother"]).toBe("Sell another");
    expect(es["decl.lwn.sellAnother"]).toBe("Vender otro");
  });

  it("FTU-1250: the one-screen AI result does not say check it a third time", () => {
    const s = code("src/components/declutter/SellAiDraft.tsx");
    expect(s).toContain('{!oneScreen && <p className="text-ds-13 text-muted-foreground" data-ai-change-hint="">{t("aid.hintSteps")}</p>}');
    expect(s).not.toContain('t("aid.hintOne")');
    expect(en["sell.wrote"]).toBe("Tap Edit on any line to change it.");
  });

  it("FTU-1011: the route map reads location through the Capacitor plugin in the app and clears the watch", () => {
    const s = code("src/components/declutter/DeliveryRouteMap.tsx");
    const native = s.slice(s.indexOf("if (isNativePlatform) {"), s.indexOf('if (!("geolocation" in navigator))'));
    expect(native).toContain('await import("@capacitor/geolocation")');
    expect(native).toContain("Geolocation.watchPosition(");
    expect(native).toContain("Geolocation.clearWatch({ id: watchId })");
    expect(native).not.toContain("navigator.geolocation");
  });

  it("FTU-0836: the route stop's words are in the dictionary (English and Spanish) and times use the Central clock", () => {
    const s = code("src/components/declutter/StopActions.tsx");
    for (const english of ["Picked up: a photo of the item", "You can mark it picked up", "The seller wasn't there", "Left at the door", "Pick this item up first.", "Photo at the drop-off address", "Report that the seller"]) {
      expect(s, english).not.toContain(english);
    }
    expect(s).toContain("orderWhen(opensAt)");
    expect(s).not.toContain("toLocaleTimeString");
    const keys = Object.keys(en).filter((k) => k.startsWith("ddv.stop."));
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) expect(es[k as keyof typeof es], k).toBeTruthy();
  });

  it("V-249: police spots explain themselves and each row ends in an Add chip", () => {
    const s = code("src/components/declutter/SellMeetupSpots.tsx");
    expect(s).toContain('{t("lp.ms.policeWhy")}');
    expect(s).toContain('data-meetup-add-chip=""');
    expect(s).not.toContain("+ {s.name}");
    expect(en["lp.ms.policeWhy"]).toBe("Many police stations have a camera-watched spot set up for meeting online buyers.");
    expect(es["lp.ms.addSpot"]).toBe("Agregar {name}");
  });

  it("V-251 V-252 V-253: jump links read as links, the defaults intro is short, the notifications row is readable", () => {
    const s = code("src/pages/declutter/DeclutterSettingsPage.tsx");
    const nav = s.slice(s.indexOf('data-settings-index=""') - 200, s.indexOf("</nav>"));
    expect(nav).toContain('{t("dset.jumpTo")}');
    expect(nav).toContain('variant="link"');
    expect(nav).not.toContain("border border-border bg-card");
    // FTUD-340: the row wraps (it ran off a phone's edge with no hint), so it never scrolls sideways.
    expect(nav).toContain("flex flex-wrap");
    expect(nav).not.toContain("overflow-x-auto");
    expect(en["dset.jumpTo"]).toBe("Jump to:");
    expect(en["lp.ld.intro"]).toBe("These are filled in for you on each new item. Items already posted keep what they have, unless a choice below says it changes all your listings.");
    expect(s).toContain('<span className="block text-ds-15 font-semibold">{t("dset.notifRow")}</span>');
    expect(s).toContain('<span className="block text-ds-13 text-muted-foreground">{t("dset.notifHint")}</span>');
  });

  it("FTU-1284: the For and Within choices sit above the switch, stay up while online, and a tap re-sends them; the ZIP toast opens the profile", () => {
    const src = code("src/components/declutter/GoOnlineCard.tsx");
    expect(src).not.toMatch(/!online\s*&&\s*\(/);
    const choices = src.indexOf("data-go-online-choices");
    const sw = src.indexOf("<Switch");
    expect(choices).toBeGreaterThan(0);
    expect(sw).toBeGreaterThan(choices);
    expect(src).toContain("if (online) flip.mutate({ on: true, h, r: radius })");
    expect(src).toContain("if (online) flip.mutate({ on: true, h: hours, r: m })");
    expect(src).toContain('const PROFILE_AREA = "/profile?tab=profile";');
    expect(src).toContain('onClick: openProfile }');
    expect(en["ddv.online.addZip"]).toBe("Add ZIP code");
    expect(es["ddv.online.addZip"]).toBe("Agregar código postal");
  });

  it("V-250: each Declutter setting reads the same on or off, the keep-up line says who does the work, no repeat under Never", async () => {
    const { autoFreeExplainer } = await import("@/lib/declutter/autoFree");
    expect(en["lp.ld.tradesOff"]).toBe(en["lp.ld.tradesOn"]);
    expect(es["lp.ld.tradesOff"]).toBe(es["lp.ld.tradesOn"]);
    expect(en["lp.ld.tradesOn"]).toBe("Let buyers offer one of their listings as a swap instead of cash. Pickup only, and if you accept, your item is held for them.");
    for (const k of ["lp.keepUpOn", "lp.lifeKeepUp"] as const) {
      expect(en[k]).not.toMatch(/no reminders/);
      expect(en[k]).toMatch(/We put it back up every 30 days/);
      expect(es[k]).not.toMatch(/sin recordatorios/);
    }
    expect(autoFreeExplainer(null)).toBe("");
    expect(code("src/components/declutter/AutoFreeRow.tsx")).toContain("{days === null ? null : <p");
  });
});
