/**
 * Fix queue 2026-12-03, Q4-13 (gift guides, 25 Days sponsors, wish lists). One test per finding, named with its id.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx | save={saveWishList} signedIn={!!user} snapshot={!user} /> | save={saveWishList} signedIn={!!user} />
 * @mutate src/pages/info/giftGuides/KeepItLinks.tsx |       <Link to={`/login?redirect=${r}`} |       <Link to="/login"
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx | <>{G.keep.deviceSaved} <KeepItLinks back="/gift-guides/my-list" tail={G.keep.allDevices} /></> | WISH.deviceNote
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx |       {others.length > 0 && ( |       {false && (
 * @mutate src/pages/info/giftGuides/ManageList.tsx |   if (!href \|\| isOur25DaysPage(href)) return <>{children}</>; |   return <>{children}</>;
 * @mutate src/pages/info/giftGuides/GiftGuidesPhoneNav.tsx |           setSheet(false);\n |           \n
 * @mutate src/pages/info/giftGuides/DupeLink.tsx |           if (!live) return;\n          setOpen(false); |           void live;
 * @mutate src/pages/info/GiftGuides.tsx |   if (mod === "failed") { |   if (mod === "never") {
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | {ini && <span className="gg-letter-ini" | {false && <span className="gg-letter-ini"
 * @mutate src/pages/info/giftGuides/saveForPeople.ts |   tapped(toggleMe(), false, item); |   const r = toggleMe();\n  tapped(r, r === "added" && hosts > 0, item);\n  if (r === "added") requestSaveFor(item);
 * @mutate src/pages/info/giftGuides/GiftGuideHints.tsx |       {forOther && ( |       {false && forOther && (
 * @mutate src/pages/info/giftGuides/GiftGuideHints.tsx |     requestSaveFor(gift);\n  }; |     void gift;\n  };
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       {!isThemeGuide(guide.slug) && isOwnerList(guide.slug) && <LazyGuideBackToTop />} |       {null}
 * @mutate src/pages/info/giftGuides/GuideJumpNav.tsx |   if (sections.length < 2) return null; |   return null;
 * @mutate src/pages/info/giftGuides/GuideJumpNav.tsx | className="gg-secnav gg-secnav-stick" data-gift-price-jump="" | className="gg-secnav" data-gift-price-jump=""
 * @mutate src/pages/info/giftGuides/GiftGuideHints.tsx |           <span className="gg-toast-short">{G.saveForOtherShort} ›</span> |           <span className="gg-toast-short" aria-hidden="true">{G.saveForOtherShort} ›</span>
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | {G.sponsorPrizeNamed[pick.name] ?? G.sponsorPrizeType[giftType] ?? giftType} | {G.sponsorPrizeType[giftType] ?? giftType}
 * @mutate src/pages/info/giftGuides/GiftGuideHints.tsx |         <span className="gg-toast-short">{HINTS.seeListShort} ›</span> |         <span className="gg-toast-short" aria-hidden="true">{HINTS.seeListShort} ›</span>
 */
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The page now loads a signed-in person's gift planner (FTU-1500): no unit test reaches Supabase for it.
vi.mock("@/lib/giftGuideFunApi", async (orig) => ({ ...(await orig<typeof import("@/lib/giftGuideFunApi")>()), loadAccountPlan: vi.fn(async () => null), saveAccountPlan: vi.fn(async () => undefined) }));
vi.mock("@/lib/giftWishListOwnApi", async (orig) => ({ ...(await orig<typeof import("@/lib/giftWishListOwnApi")>()), claimShare: vi.fn(async () => undefined) }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
vi.mock("@/lib/giftWishListApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/giftWishListApi")>()),
  saveWishList: vi.fn(async () => "abc123defghi"),
  getMyWishList: vi.fn(async () => null),
}));
// A chunk whose import names `fail.match` fails `fail.n` times (a flaky connection), then loads for real.
const fail = vi.hoisted(() => ({ match: "", n: 0, calls: 0 }));
vi.mock("@/lib/loadModule", async (orig) => {
  const real = await orig<typeof import("@/lib/loadModule")>();
  return {
    ...real,
    loadModule: <T,>(load: () => Promise<T>): Promise<T | null> => {
      if (fail.match && String(load).includes(fail.match)) {
        fail.calls += 1;
        if (fail.n > 0) {
          fail.n -= 1;
          return Promise.reject(new Error("chunk failed"));
        }
      }
      return real.loadModule(load);
    },
  };
});

import { GiftGuideMyList } from "@/pages/info/giftGuides/GiftGuideMyList";
import { MyWishList, PersonList } from "@/pages/info/giftGuides/ManageList";
import { GuidesMenuButton, openGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesPhoneNav";
import { DupeLink } from "@/pages/info/giftGuides/DupeLink";
import { PickRow, PickThumb, letterInitials } from "@/pages/info/giftGuides/GiftGuideView";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { GIFT_WISH_CSS } from "@/pages/info/giftGuides/giftWishStyles";
import { HINTS } from "@/content/giftWishListCore";
import { addToWishList, giftListNow, resetGiftListForTests, togglePick } from "@/pages/info/giftGuides/giftList";
import { closeSaveFor, heartTap, useSaveForHost, useSaveForRequest } from "@/pages/info/giftGuides/saveForPeople";
import { renderHook, within } from "@testing-library/react";
import { resetHintsForTests } from "@/pages/info/giftGuides/GiftHint";
import { FirstHeartHint, heartTapped, resetFirstHeartForTests } from "@/pages/info/giftGuides/GiftGuideHints";
import { planActions, resetPlanStoreForTests, setPlanViewer } from "@/pages/info/giftGuides/fun/plannerStore";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { guideBySlug, loadAllGuidePicks, type CatalogPick } from "@/content/giftGuideCatalog";
import GiftGuides from "@/pages/info/GiftGuides";
import { blankComments } from "../helpers/blankNonCode";
import { PLANNER_KEY } from "@/lib/giftPlannerDevice";

const ROOT = resolve(__dirname, "../../..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const AMAZON = "https://www.amazon.com/dp/B000000009?tag=louisianahelpr-20";

beforeEach(() => {
  // The prices were read in late November and go stale after 30 days (PRICE_MAX_AGE_DAYS): read them on a day they are fresh.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
  window.localStorage.clear();
  resetGiftListForTests();
  resetHintsForTests();
  resetPlanStoreForTests();
  setPlanViewer(null);
  auth.user = null;
  fail.match = "";
  fail.n = 0;
  fail.calls = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mine = () => render(<MemoryRouter><GiftGuideMyList /></MemoryRouter>);

describe("Q4-13: wish lists say where they are kept, with a way to sign up or sign in", () => {
  it("FTU-1018 FTU-1502: signed out, a shared link says it is today's list and lasts 90 days, with sign-up and sign-in links back to the list", async () => {
    await loadAllGuidePicks();
    const her = guideBySlug("her")!.picks[0];
    addToWishList({ href: her.href, name: her.name, guide: "her" });
    const view = mine();
    fireEvent.click(view.container.querySelector("[data-gift-wish-share-btn]")!);
    const note = await waitFor(() => {
      const n = view.container.querySelector<HTMLElement>("[data-gift-wish-snapshot-note]");
      expect(n).not.toBeNull();
      return n!;
    });
    expect(note.textContent).toBe("This link shows your list as it is now and works for 90 days. Added more gifts? Share again for a new link. Create a free account or sign in to keep one link that updates.");
    expect(note.querySelector("[data-gift-keep-signup]")!.getAttribute("href")).toBe("/signup?redirect=%2Fgift-guides%2Fmy-list");
    expect(note.querySelector("[data-gift-keep-login]")!.getAttribute("href")).toBe("/login?redirect=%2Fgift-guides%2Fmy-list");
    cleanup();
    // Signed in, the list keeps one link that updates: no such note.
    auth.user = { id: "u1" };
    const signedIn = mine();
    fireEvent.click(signedIn.container.querySelector("[data-gift-wish-share-btn]")!);
    await waitFor(() => expect(signedIn.container.querySelector("[data-gift-wish-share-menu]")).not.toBeNull());
    expect(signedIn.container.querySelector("[data-gift-wish-snapshot-note]")).toBeNull();
  });

  it("FTU-1019: My Wish List's device note and the planner's line link to sign-up and sign-in, and both come back to the page", () => {
    addToWishList({ href: AMAZON, name: "Cozy Throw" });
    const where = mine().container.querySelector<HTMLElement>("[data-gift-wish-where]")!;
    expect(where.textContent).toBe("Saved on this device. Create a free account or sign in to keep it on all your devices.");
    expect(where.querySelector("[data-gift-keep-signup]")!.getAttribute("href")).toBe("/signup?redirect=%2Fgift-guides%2Fmy-list");
    expect(where.querySelector("[data-gift-keep-login]")!.getAttribute("href")).toBe("/login?redirect=%2Fgift-guides%2Fmy-list");
    // The planner draws the same words, coming back to the planner (rendered in src/test/plannerPolish1122.test.tsx).
    const planner = blankComments(read("src/pages/info/giftGuides/fun/GiftPlanner.tsx"));
    expect(planner).toContain('<KeepItLinks back="/gift-guides/planner" tail={G.keep.allDevices} />');
    expect(planner).not.toMatch(/<Link to="\/login"/);
    // Spanish twins.
    expect(giftGuidesEs.keep?.account).toBe("Cree una cuenta gratis");
    expect(giftGuidesEs.keep?.shareSnapshot).toMatch(/90 días/);
  });

  it("FTU-1500: opened straight, with no guide page first, My Wish List reads the saved person lists and shows the line", async () => {
    // A fresh store (no setPlanViewer call): only the page itself can tell the planner who is looking.
    resetPlanStoreForTests();
    const idea = { id: "i1", name: "Robe", price: 30, bought: false };
    window.localStorage.setItem(PLANNER_KEY, JSON.stringify({ ownerId: null, plan: { people: [{ id: "p1", name: "Mom", ideas: [idea] }], updatedAt: 1 } }));
    const view = mine();
    const line = await waitFor(() => {
      const l = view.container.querySelector<HTMLElement>("[data-gift-wish-others]");
      expect(l).not.toBeNull();
      return l!;
    });
    expect(line.textContent).toBe("You also saved gifts for Mom. See all my lists ›");
  });

  it("FTU-1500: My Wish List says when gifts are saved for other people, and links to those lists", () => {
    const mom = planActions.addPerson("Mom")!;
    planActions.addIdea(mom, { name: "Robe", price: 30 });
    const dad = planActions.addPerson("Dad")!;
    planActions.addIdea(dad, { name: "Cap", price: 20 });
    planActions.addPerson("Nobody yet");
    const line = mine().container.querySelector<HTMLElement>("[data-gift-wish-others]")!;
    expect(line.textContent).toBe("You also saved gifts for Mom, Dad. See all my lists ›");
    expect(line.querySelector("a")!.getAttribute("href")).toBe("/gift-guides/planner");
    expect(G.alsoSaved("Mom")).toBe("You also saved gifts for Mom.");
  });

  it("FTU-1500: no person list with gifts, no line", () => {
    planActions.addPerson("Mom");
    expect(mine().container.querySelector("[data-gift-wish-others]")).toBeNull();
  });
});

describe("Q4-13: the My lists sheet", () => {
  it("FTU-1029: a gift's photo and name open its store in a new tab; remove stays outside the link; a typed idea stays plain", () => {
    addToWishList({ href: AMAZON, name: "Cozy Throw" });
    const me = render(<MemoryRouter><MyWishList onLeave={() => undefined} /></MemoryRouter>).container;
    const row = me.querySelector<HTMLElement>("[data-mylists-me-item]")!;
    const out = row.querySelector<HTMLAnchorElement>("a[data-mylists-out]")!;
    expect(out.getAttribute("href")).toBe(AMAZON);
    expect(out.getAttribute("target")).toBe("_blank");
    expect(out.textContent).toContain("Cozy Throw");
    expect(out.querySelector("[data-mylists-me-remove]")).toBeNull();
    expect(row.querySelector("[data-mylists-me-remove]")).not.toBeNull();
    cleanup();
    const p = { id: "p1", name: "Mom", ideas: [
      { id: "a", name: "Robe", bought: false, price: 30, href: AMAZON },
      { id: "b", name: "Something she said", bought: false },
    ] };
    const list = render(<MemoryRouter><PersonList p={p} ready /></MemoryRouter>).container;
    const linked = list.querySelector<HTMLElement>('[data-mylists-item="a"]')!;
    expect(linked.querySelector("a[data-mylists-out]")!.getAttribute("href")).toBe(AMAZON);
    expect(linked.querySelector("a[data-mylists-out] [data-mylists-remove]")).toBeNull();
    expect(list.querySelector('[data-mylists-item="b"] a[data-mylists-out]')).toBeNull();
  });
});

describe("Q4-13: a failed load never leaves a control dead", () => {
  it("FTU-0911: the phone menu says it didn't load, and the next tap loads it again", async () => {
    fail.match = "GiftGuidesPhoneSheet";
    fail.n = 1;
    const view = render(<MemoryRouter><GuidesMenuButton active={null} /></MemoryRouter>);
    const btn = view.container.querySelector<HTMLElement>("[data-gift-head-menu]")!;
    fireEvent.click(btn);
    const alert = await waitFor(() => {
      const a = document.querySelector<HTMLElement>("[data-gift-menu-failed]");
      expect(a).not.toBeNull();
      return a!;
    });
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toBe("The menu didn't load. Check your connection and tap the menu again.");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(document.querySelector("[data-gift-menu-failed]")).toBeNull();
    await waitFor(() => expect(fail.calls).toBe(2));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull(), { timeout: 5000 });
  });

  it("FTU-0911: the menu tip clears the 'menu didn't load' notice at once, as a tap does", async () => {
    fail.match = "GiftGuidesPhoneSheet";
    fail.n = 1;
    const view = render(<MemoryRouter><GuidesMenuButton active={null} /></MemoryRouter>);
    fireEvent.click(view.container.querySelector<HTMLElement>("[data-gift-head-menu]")!);
    await waitFor(() => expect(document.querySelector("[data-gift-menu-failed]")).not.toBeNull());
    act(() => { openGuidesMenu(); });
    expect(document.querySelector("[data-gift-menu-failed]")).toBeNull();
  });

  it("FTU-0911: 'shop similar' closes again after a failed load, so the next tap tries again", async () => {
    fail.match = "DupePanel";
    fail.n = 1;
    const view = render(<MemoryRouter><DupeLink dupes={[{ name: "Twin", href: AMAZON }] as never} of="Cozy Throw" /></MemoryRouter>);
    const word = view.container.querySelector<HTMLElement>("[data-gift-dupe]")!;
    fireEvent.click(word);
    await waitFor(() => expect(word.getAttribute("aria-expanded")).toBe("false"));
    expect(fail.calls).toBe(1);
    fireEvent.click(word);
    expect(word.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(fail.calls).toBe(2));
  });

  it("FTU-0911: the Kids theme covers that fail to load leave a line that opens the menu, not an invisible gap", async () => {
    await loadAllGuidePicks();
    fail.match = "GiftGuideThemeRow";
    fail.n = 5;
    const opened = vi.fn();
    window.addEventListener("lh-gg-open-menu", opened);
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/kids"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    const line = await waitFor(() => {
      const l = view.container.querySelector<HTMLElement>("[data-gift-theme-row-failed]");
      expect(l).not.toBeNull();
      return l!;
    }, { timeout: 4000 });
    expect(view.container.querySelector("[data-gift-theme-row-wait]")).toBeNull();
    expect(line.textContent).toBe("See the themed kids guides ›");
    act(() => { fireEvent.click(line.querySelector("[data-gift-theme-row-menu]")!); });
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener("lh-gg-open-menu", opened);
  });
});

describe("Q4-13: 25 Days sponsors page", () => {
  const sponsor = (brand: string): CatalogPick => ({ name: brand, brand, href: "https://example.com/", store: "sponsor" });

  it("V-546: a shop with no photo shows its initials on a phone, never a name broken mid-word", () => {
    const tile = render(<PickThumb pick={sponsor("Summar T. Photography")} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(tile.querySelector("[data-gift-letter-ini]")!.getAttribute("data-ini")).toBe("ST");
    expect(tile.querySelector(".gg-letter-full")!.textContent).toBe("Summar T. Photography");
    // Review V-546: the tile's text stays the shop's full name (the guide tests read it); CSS draws the initials.
    expect(tile.textContent).toBe("Summar T. Photography");
    expect(letterInitials("Victoria Nicole Fine Art Portraits")).toBe("VN");
    expect(letterInitials("Bake & Brush")).toBe("BB");
    expect(letterInitials("TABASCO")).toBe("");
    cleanup();
    // A one-word shop and a big store keep their plain name tile.
    const plain = render(<PickThumb pick={sponsor("TABASCO")} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(plain.textContent).toBe("TABASCO");
    expect(plain.querySelector("[data-gift-letter-ini]")).toBeNull();
    const css = blankComments(GIFT_GUIDES_CSS);
    expect(css).toContain(".gg-letter-ini{display:none}");
    expect(css).toContain(".gg-letter-ini::before{content:attr(data-ini)}");
    expect(css).toContain("@media (max-width:767px){.gg-letter .gg-letter-full{display:none}.gg-letter .gg-letter-ini{display:block;");
  });

  it("V-547: Proof & Pour Wax Co. (poured in Berea, KY) sits under National Brands, not Louisiana Shops & Makers", () => {
    const page = JSON.parse(read("src/content/giftGuidePicks/25-days-sponsors.json")) as { picks: { name: string; section?: string; sectionId?: string }[] };
    const pp = page.picks.find((p) => p.name === "Proof & Pour Wax Co.")!;
    expect(pp).toMatchObject({ section: "National Brands", sectionId: "national-brands" });
    // It sits inside the National Brands run (the page draws a section per run of picks).
    const i = page.picks.indexOf(pp);
    expect(page.picks[i - 1].sectionId).toBe("national-brands");
    const logos = JSON.parse(read("src/content/giftGuideSponsorLogos.json")) as { name: string; group: string }[];
    expect(logos.find((l) => l.name === "Proof & Pour Wax Co.")!.group).toBe("us");
    // The source lists that rebuild those files say the same.
    const spec = JSON.parse(read("scripts/gift-guide-holiday-b-1120.json")) as { sponsorGroups: Record<string, { brands: string[] }> };
    expect(spec.sponsorGroups["National Brands"].brands).toContain("Proof & Pour");
    const order = JSON.parse(read("scripts/gift-guide-sponsor-order-1121.json")) as { national: string[] };
    expect(order.national).toContain("Proof & Pour Wax Co.");
  });

  it("V-548: the alderman's row says the prize itself (a gift card to Shucks), not a bare 'Gift card'; other rows keep the type", () => {
    const tevin = "Tevin Lewis, District 2 Alderman";
    const row = (name: string) => render(<MemoryRouter><ul><PickRow pick={{ ...sponsor(name), giftType: "Gift card" }} guide="25-days-sponsors" /></ul></MemoryRouter>).container.querySelector<HTMLElement>("[data-gift-type]")!.textContent;
    expect(row(tevin)).toBe("A gift card to Shucks");
    cleanup();
    expect(row("Bake & Brush")).toBe("Gift card");
    // The words match his row's gift in the sponsors file (no made-up prize), in English and Spanish.
    const page = JSON.parse(read("src/content/giftGuidePicks/25-days-sponsors.json")) as { picks: { name: string; gift?: string }[] };
    expect(page.picks.find((p) => p.name === tevin)!.gift).toBe("Shucks gift card");
    expect(giftGuidesEs.sponsorPrizeNamed?.[tevin]).toBe("Una tarjeta de regalo de Shucks");
  });
});

describe("Q4-13: one heart, one job", () => {
  const must = <T,>(x: T | null): T => { if (x === null) throw new Error("not there yet"); return x; };
  const GIFT = { href: AMAZON, name: "Test mug", guide: "her" };
  const tap = (filled: boolean, tapped = vi.fn()) => { heartTap(GIFT, filled, () => togglePick({ href: GIFT.href, name: GIFT.name, guide: GIFT.guide }), tapped); return tapped; };

  it("FTU-0906 FTU-1499: with no picker on the page, a tap saves to My Wish List and a second takes it off", () => {
    const t = tap(false);
    expect(giftListNow().picks.map((p) => p.href)).toEqual([AMAZON]);
    expect(t).toHaveBeenCalledWith("added", false, GIFT);
    tap(true);
    expect(giftListNow().picks).toHaveLength(0);
  });

  it("FTU-0906 FTU-1499: with the picker loaded, a tap still only saves and shows the note; no sheet opens by itself", () => {
    resetFirstHeartForTests();
    const host = renderHook(() => { useSaveForHost(); return useSaveForRequest(); });
    const note = render(<MemoryRouter><FirstHeartHint /></MemoryRouter>);
    act(() => { tap(false, vi.fn(heartTapped)); });
    expect(giftListNow().picks.map((p) => p.href)).toEqual([AMAZON]);
    expect(host.result.current).toBeNull();
    expect(document.body.querySelector("[data-gift-hint='first-heart']")!.textContent).toContain("Saved to your wish list");
    // The note's "Save for someone else" is the only way the sheet opens after a save, for the gift just saved.
    const other = document.body.querySelector<HTMLButtonElement>("[data-gift-hint-save-for]")!;
    expect(other.textContent).toContain(G.saveForOther);
    act(() => { fireEvent.click(other); });
    expect(host.result.current).toMatchObject({ href: AMAZON, name: "Test mug" });
    expect(document.body.querySelector("[data-gift-hint='first-heart']")).toBeNull();
    act(() => closeSaveFor());
    expect(giftListNow().picks.map((p) => p.href)).toEqual([AMAZON]);
    // A filled heart opens the sheet to change who has it, and takes nothing off by itself.
    act(() => { tap(true); });
    expect(host.result.current).toMatchObject({ href: AMAZON });
    expect(giftListNow().picks).toHaveLength(1);
    act(() => closeSaveFor());
    // Every save while the picker is on the page shows the note again (not once ever), with the same link.
    const second = { href: `${AMAZON}&x=2`, name: "Second mug", guide: "her" };
    act(() => { heartTap(second, false, () => togglePick({ href: second.href, name: second.name, guide: second.guide }), heartTapped); });
    expect(host.result.current).toBeNull();
    act(() => { fireEvent.click(document.body.querySelector<HTMLButtonElement>("[data-gift-hint-save-for]")!); });
    expect(host.result.current).toMatchObject({ href: second.href });
    act(() => closeSaveFor());
    note.unmount();
    host.unmount();
  });

  it("FTU-0906 FTU-1499: with no picker on the page the note has no 'Save for someone else'", () => {
    resetFirstHeartForTests();
    render(<MemoryRouter><FirstHeartHint /></MemoryRouter>);
    act(() => { tap(false, vi.fn(heartTapped)); });
    expect(document.body.querySelector("[data-gift-hint='first-heart']")).not.toBeNull();
    expect(document.body.querySelector("[data-gift-hint-save-for]")).toBeNull();
  });

  it("FTU-0906 FTU-1499: on a guide, after the picker loads a heart saves and the note opens the sheet with Me ticked", async () => {
    resetFirstHeartForTests();
    await loadAllGuidePicks();
    const her = guideBySlug("her")!.picks;
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(document.querySelector("[data-savefor-ready]")).not.toBeNull(), { timeout: 10_000 }); // the picker loads once the page settles (1 s quiet)
    const heart = view.container.querySelector<HTMLButtonElement>("[data-gift-pick] [data-gift-heart]")!;
    fireEvent.click(heart);
    expect(heart.getAttribute("aria-pressed")).toBe("true");
    expect(giftListNow().picks.map((p) => p.href)).toEqual([her[0].href]);
    expect(document.querySelector("[data-savefor-picker]")).toBeNull();
    fireEvent.click(await waitFor(() => must(document.body.querySelector<HTMLButtonElement>("[data-gift-hint-save-for]"))));
    const me = await waitFor(() => must(document.querySelector<HTMLButtonElement>("[data-savefor-picker] [data-savefor-me]")));
    expect(me.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("[data-savefor-gift]")!.textContent).toBe(her[0].name);
  });

  it("FTU-0906: the new words are in English and Spanish", () => {
    expect(G.saveForOther).toBe("Save for someone else");
    expect(giftGuidesEs.saveForOther).toBe("Guardar para otra persona");
    // Q4-13 review: the phone's short word says what it does ("Someone else" alone did not).
    expect(G.saveForOtherShort).toBe("For someone else");
    expect(giftGuidesEs.saveForOtherShort).toBe("Para otra persona");
  });

  it("FTU-0906 FTU-1499: on a phone (short words only) the note, its link and its button all have names", () => {
    resetFirstHeartForTests();
    renderHook(() => useSaveForHost());
    render(<MemoryRouter><FirstHeartHint /></MemoryRouter>);
    act(() => { tap(false, vi.fn(heartTapped)); });
    const toast = document.body.querySelector<HTMLElement>("[data-gift-hint='first-heart']")!;
    expect(toast.classList.contains("gg-toast-3")).toBe(true);
    // Under 520px the stylesheet hides every long span in this note; do the same here, as a phone would.
    expect(GIFT_WISH_CSS).toContain("@media (max-width:520px){.gg-toast-3 .gg-toast-long{display:none}.gg-toast-3 .gg-toast-short{display:inline}");
    toast.querySelectorAll<HTMLElement>(".gg-toast-long").forEach((el) => { el.style.display = "none"; });
    expect(toast.querySelector(".gg-toast-short[aria-hidden]")).toBeNull();
    const view = within(toast);
    expect(view.getByRole("button", { name: /someone else/i }).textContent).toContain("For someone else");
    expect(view.getByRole("link", { name: /view list/i })).toBeTruthy();
    expect(view.getByText(HINTS.firstHeartShort)).toBeTruthy();
  });

  it("FTU-1499: a guide card's heart says it saves to My Wish List, and a tap fills it at once", async () => {
    await loadAllGuidePicks();
    const her = guideBySlug("her")!.picks;
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    const heart = await waitFor(() => view.container.querySelector<HTMLButtonElement>("[data-gift-pick] [data-gift-heart]")!);
    const name = heart.getAttribute("aria-label")!.replace(/^Save (.*) to My Wish List$/, "$1");
    expect(her.some((p) => p.name === name)).toBe(true);
    fireEvent.click(heart);
    expect(heart.getAttribute("aria-pressed")).toBe("true");
    expect(giftListNow().picks).toHaveLength(1);
  });
});

describe("Q4-13: long guides", () => {
  it("V-030: a price-sorted guide lists its price sections at the top, each a tap away, and ends with Back to top", async () => {
    await loadAllGuidePicks();
    const view = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    );
    const nav = await waitFor(() => view.container.querySelector<HTMLElement>("[data-gift-price-jump]")!);
    const links = [...nav.querySelectorAll<HTMLAnchorElement>("[data-gift-price-jump-link]")];
    // Inventory floor: For Her has at least four price sections today.
    expect(links.length).toBeGreaterThan(3);
    expect(links[0].textContent).toBe(G.priceSection["stocking-stuffers"]);
    // Q4-13 review: the row stays pinned under the top bar all the way down the list (sticky, one sideways line).
    expect(nav.classList.contains("gg-secnav-stick")).toBe(true);
    const rule = GIFT_GUIDES_CSS.match(/\.gg-secnav\.gg-secnav-stick\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("position:sticky");
    expect(rule).toContain("top:var(--gg-stick-top)");
    expect(rule).toContain("--gg-stick-top:calc(max(var(--safe-area-top,0px),.25rem) + var(--public-nav-h,3.5rem))");
    expect(rule).toContain("flex-wrap:nowrap;overflow-x:auto");
    expect(GIFT_GUIDES_CSS).toContain(".gg-secnav .gg-chip{display:inline-flex;align-items:center;min-height:44px");
    // A price section scrolls in below the pinned row, not under it.
    expect(GIFT_GUIDES_CSS).toMatch(/\.gg-secnav-stick~\.gg-sec\{scroll-margin-top:calc\([^}]*\+ 72px\)\}/);
    // Every chip points at a section that is on the page.
    for (const a of links) expect(view.container.querySelector(`#gg-sec-${a.getAttribute("data-gift-price-jump-link")}`)).not.toBeNull();
    // Back to top: the themed guides' lazy button (V-493, shows after about two screens) is on Her, Him and Kids too.
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    Object.defineProperty(window, "scrollY", { configurable: true, value: window.innerHeight * 3 });
    act(() => { document.dispatchEvent(new Event("scroll")); });
    const top = await waitFor(() => { act(() => { document.dispatchEvent(new Event("scroll")); }); const b = document.body.querySelector<HTMLElement>("[data-gift-back-to-top]"); expect(b).not.toBeNull(); return b!; }, { timeout: 4000 });
    fireEvent.click(top);
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    scroll.mockRestore();
    Object.defineProperty(window, "scrollY", { configurable: true, value: 0 });
    expect(G.backToTop).toBe("Back to top");
    expect(giftGuidesEs.backToTop).toBe("Volver arriba");
  });
});
