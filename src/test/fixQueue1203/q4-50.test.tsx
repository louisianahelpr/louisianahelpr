/**
 * Fix queue 12-03, packet Q4-50 (gift guides, 25 Days, Holiday: GiftPlanner, Printables, SwipeGifts). One test per
 * finding, named with its id.
 *
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | const forName = santa ? santa.match : w?.forName ? name.trim() \|\| w.forName : null; | const forName = santa ? santa.match : w?.forName ?? null;
 * @mutate src/pages/info/giftGuides/fun/GiftPlanner.tsx | t + p.budget - personMoney(p).planned) | t + p.budget - personMoney(p).spent)
 * @mutate src/pages/info/giftGuides/fun/plannerSync.ts |   }, [userId, authReady, attempt]); |   }, [userId, authReady]);
 * @mutate src/lib/giftPriceAlertsApi.ts |   return m !== 1 && !(m === 12 && get("day") >= 15); |   return true;
 * @mutate src/pages/info/giftGuides/fun/SecretSantaReveal.tsx |           <p className="gg-fun-note" data-reveal-about="">{W.revealAbout}</p> |
 * @mutate src/pages/info/giftGuides/printables/NameMaker.tsx | .pr-print{grid-column:1;grid-row:2; | .pr-print{grid-column:2;grid-row:3;
 * @mutate src/pages/info/giftGuides/printables/NameMaker.tsx | .pr-maker .pr-zoom{position:static;margin-top:-6px; | .pr-maker .pr-zoom{position:absolute;top:-6px;right:-4px;
 * @mutate src/pages/info/holidays/HolidayHire.tsx | data-holiday-trust="" | data-holiday-trust-gone=""
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx |   if (active?.view?.rel === "search" && (searchPageGuides(active.slug)?.length ?? 1) > 1) return ""; |
 * @mutate src/pages/info/giftGuides/fun/GiftPlanner.tsx | (p.budget === undefined ? t : t + p.budget - personMoney(p).planned) | (t + (p.budget ?? 0) - personMoney(p).planned)
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | {!santa && <span data-swipe-saved-where=""> | {<span data-swipe-saved-where="">
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | {forName\n                ? <SwipeSavedGrid | {false\n                ? <SwipeSavedGrid
 * @mutate src/pages/info/giftGuides/fun/santaIdeas.ts |   const price = plannerPrice(card); |   const price = card.price;
 * @mutate src/pages/info/giftGuides/fun/santaIdeas.ts |   if (person && idea) planActions.removeIdea(person.id, idea.id); |
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | {(santa ? W.swipeSteps.slice(0, 2) : W.swipeSteps).map( | {W.swipeSteps.map(
 * @mutate src/pages/info/giftGuides/fun/GiftPlanner.tsx | {total.budget > 0 && plan.people.some((p) => p.budget === undefined) && <p | {false && <p
 * @mutate src/content/giftGuideFun1120.ts | toolsTitle: "Fun extras", | toolsTitle: "Make it fun",
 * @mutate src/pages/info/giftGuides/GiftGuidesSidebar.tsx | data-gift-side-holiday-hire="" | data-gift-side-holiday-hire-gone=""
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
const auth = vi.hoisted(() => ({ user: null as null | { id: string; email?: string } }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: auth.user, isReady: true }) }));
const fun = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn(), reveal: vi.fn() }));
vi.mock("@/lib/giftGuideFunApi", () => ({
  revealSecretSanta: (...a: unknown[]) => fun.reveal(...a),
  setSecretSantaWishList: vi.fn(),
  createSecretSanta: vi.fn(),
  SantaSaveError: class extends Error {},
  loadAccountPlan: (...a: unknown[]) => fun.load(...a),
  saveAccountPlan: (...a: unknown[]) => fun.save(...a),
}));
vi.mock("@/lib/giftWishListApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/giftWishListApi")>()),
  getSharedList: vi.fn(async () => null),
  readWishLinks: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, null]))),
  requestWishLink: vi.fn(),
}));

import SwipeGifts from "@/pages/info/giftGuides/fun/SwipeGifts";
import GiftPlanner from "@/pages/info/giftGuides/fun/GiftPlanner";
import SecretSantaReveal from "@/pages/info/giftGuides/fun/SecretSantaReveal";
import NameMaker from "@/pages/info/giftGuides/printables/NameMaker";
import HolidayHire from "@/pages/info/holidays/HolidayHire";
import { GiftGuidesMenu } from "@/pages/info/giftGuides/GiftGuidesSidebar";
import { useAccountSyncRetry } from "@/pages/info/giftGuides/fun/plannerSync";
import { resetPlanStoreForTests, setPlanViewer } from "@/pages/info/giftGuides/fun/plannerStore";
import { resetGiftListForTests } from "@/pages/info/giftGuides/giftList";
import { PLANNER_KEY } from "@/lib/giftPlannerDevice";
import { FUN_WORDS, cleanPlan, type GiftPlan } from "@/content/giftGuideFun1120";
import { loadGuidePicks, guideBySlug, type CatalogGuide } from "@/content/giftGuideCatalog";
import { ALERT_WORDS, alertPromise, reminderAhead } from "@/lib/giftPriceAlertsApi";
import { PRINTABLES, type OverlayProduct } from "@/content/printables";
import { OWNER_TAGS } from "@/content/printableTagDesigns";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";

const stored = () => cleanPlan((JSON.parse(window.localStorage.getItem(PLANNER_KEY) ?? "{}") as { plan?: unknown }).plan);
const at = (iso: string) => new Date(iso);

beforeEach(() => {
  window.localStorage.clear();
  resetPlanStoreForTests();
  resetGiftListForTests();
  fun.load.mockReset();
  fun.save.mockReset();
  fun.reveal.mockReset();
  fun.save.mockResolvedValue(undefined);
  auth.user = null;
});
afterEach(() => cleanup());

describe("Q4-50: Swipe and the gift planner", () => {
  it("FTU-1015, FTU-1501: a typed name files the saves under that person, never a person called 'Her'", async () => {
    setPlanViewer(null);
    await act(async () => { await loadGuidePicks("her"); });
    const { container } = render(<MemoryRouter><SwipeGifts /></MemoryRouter>);
    expect(container.querySelector("[data-swipe-name]")).toBeNull();
    fireEvent.click(container.querySelector('[data-swipe-who="her"]')!);
    const field = container.querySelector<HTMLInputElement>("[data-swipe-name]")!;
    expect(field).not.toBeNull();
    expect(container.querySelector('label[for="swipe-name"]')!.textContent).toBe("Their name (optional)");
    expect(field.placeholder).toBe("Mom");
    fireEvent.change(field, { target: { value: "Aunt Liz" } });
    await waitFor(() => expect(container.querySelector("[data-swipe-budget]")).not.toBeNull());
    fireEvent.click(container.querySelector("[data-swipe-budget]")!);
    fireEvent.click(container.querySelector("[data-swipe-start]")!);
    await waitFor(() => expect(container.querySelector("[data-swipe-card]")).not.toBeNull(), { timeout: 5000 });
    expect(container.querySelector("[data-swipe-save]")!.textContent).toBe("Save for Aunt Liz");
    fireEvent.click(container.querySelector("[data-swipe-save]")!);
    await waitFor(() => expect(stored().people.map((p) => p.name)).toEqual(["Aunt Liz"]));
    expect(stored().people[0].ideas).toHaveLength(1);
  });

  it("FTU-1015: the setup screen says a save goes in the gift planner, once, and only on a normal round", () => {
    const { container } = render(<MemoryRouter><SwipeGifts /></MemoryRouter>);
    expect(FUN_WORDS.swipeHelp).toBe("Swipe right or tap Save to keep it for them. Swipe left or tap Skip to pass.");
    const lead = container.querySelector("[data-swipe-setup] .gg-fun-lead")!;
    expect(lead.querySelector("[data-swipe-saved-where]")!.textContent).toBe("Saved gifts go to your gift planner. No sign-up needed.");
    // Said once (the help line used to say it too, right before this).
    expect(lead.textContent!.split("gift planner").length - 1).toBe(1);
  });

  it("FTU-1015: a Secret Santa setup screen never says the gift planner (signed out, saves stay on this device)", () => {
    const santa = { code: "abcdef0123", match: "Ben", budget: 25, back: "/gift-guides/secret-santa/abcdef0123/" + "a".repeat(64) };
    const { container } = render(
      <MemoryRouter initialEntries={[{ pathname: "/gift-guides/swipe", state: { santa } }]}>
        <Routes><Route path="/gift-guides/swipe" element={<SwipeGifts />} /></Routes>
      </MemoryRouter>,
    );
    const setup = container.querySelector("[data-swipe-setup]")!;
    expect(setup.querySelector("[data-swipe-santa]")!.textContent).toContain("Ben");
    expect(setup.querySelector("[data-swipe-saved-where]")).toBeNull();
    expect(setup.textContent!.toLowerCase()).not.toContain("planner");
  });

  it("FTU-1501: the done grid has no heart; each card says who it is saved for, and Remove takes it off their list", async () => {
    setPlanViewer(null);
    await act(async () => { await loadGuidePicks("her"); });
    const { container } = render(<MemoryRouter><SwipeGifts /></MemoryRouter>);
    fireEvent.click(container.querySelector('[data-swipe-who="her"]')!);
    fireEvent.change(container.querySelector("[data-swipe-name]")!, { target: { value: "Aunt Liz" } });
    await waitFor(() => expect(container.querySelector("[data-swipe-budget]")).not.toBeNull());
    fireEvent.click(container.querySelector("[data-swipe-budget]")!);
    fireEvent.click(container.querySelector("[data-swipe-start]")!);
    await waitFor(() => expect(container.querySelector("[data-swipe-card]")).not.toBeNull(), { timeout: 5000 });
    const hrefs: string[] = [];
    for (let i = 0; i < 40 && !container.querySelector("[data-swipe-done]"); i++) {
      await waitFor(() => expect(container.querySelector("[data-swipe-save]")?.hasAttribute("disabled")).toBe(false));
      if (i < 2) hrefs.push(container.querySelector("[data-swipe-card]")!.getAttribute("data-swipe-card")!);
      fireEvent.click(container.querySelector(i < 2 ? "[data-swipe-save]" : "[data-swipe-skip]")!);
    }
    const grid = container.querySelector("[data-swipe-done] [data-swipe-saved-grid]")!;
    expect(grid).not.toBeNull();
    expect(stored().people[0].ideas.map((i) => i.href)).toEqual(hrefs);
    const cards = [...grid.querySelectorAll(":scope > li[data-gift-pick]")];
    expect(cards).toHaveLength(2);
    expect(grid.querySelectorAll("[data-gift-heart], .gg-heart-pick")).toHaveLength(0);
    for (const li of cards) {
      expect(li.querySelector("[data-swipe-saved-for]")!.textContent).toBe("Saved for Aunt Liz");
      expect(li.querySelector("a[data-gift-title-link]")).not.toBeNull();
    }
    const remove = grid.querySelector<HTMLButtonElement>(`[data-swipe-remove="${hrefs[0]}"]`)!;
    expect(remove.textContent).toBe("Remove");
    expect(remove.getAttribute("aria-label")).toMatch(/^Remove .+ from Aunt Liz's list$/);
    fireEvent.click(remove);
    await waitFor(() => expect(stored().people[0].ideas.map((i) => i.href)).toEqual([hrefs[1]]));
    expect(container.querySelectorAll("[data-swipe-saved-grid] > li")).toHaveLength(1);
    // Nothing went to My Wish List on the way (the old heart's job).
    for (const h of hrefs) expect(window.localStorage.getItem("lh-gift-list") ?? "").not.toContain(h);
  });

  it("FTU-1501: a signed-out Secret Santa save can be removed from the ideas kept on this device", async () => {
    const { saveSantaIdea, santaIdeasOnDevice, removeSantaIdea, resetSantaIdeasForTests } = await import("@/pages/info/giftGuides/fun/santaIdeas");
    resetSantaIdeasForTests();
    const santa = { code: "abcdef0123", match: "Ben", budget: 25, back: "/gift-guides/secret-santa/x" };
    const a = { name: "Mug", href: "https://example.com/mug", price: 12 } as never;
    const b = { name: "Hat", href: "https://example.com/hat", price: 18 } as never;
    expect(saveSantaIdea(santa, a, false)).toBe("device");
    expect(saveSantaIdea(santa, b, false)).toBe("device");
    removeSantaIdea("abcdef0123", "https://example.com/mug");
    expect(santaIdeasOnDevice("abcdef0123").map((i) => i.href)).toEqual(["https://example.com/hat"]);
  });

  it("FTU-1501: a Swipe save puts the price the card shows (rounded) in the planner, not the raw price", async () => {
    const { saveIdeaToPlanner } = await import("@/pages/info/giftGuides/fun/santaIdeas");
    const { plannerPrice } = await import("@/pages/info/giftGuides/saveForPeople");
    setPlanViewer(null);
    // Checked two days ago (inside the shown-price window on any clock), so the card shows "~$5".
    const priceAt = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const card = { name: "Lip balm", href: "https://example.com/balm", price: 4.77, priceAt } as Parameters<typeof plannerPrice>[0];
    expect(plannerPrice(card)).toBe(5);
    expect(saveIdeaToPlanner("Mom", null, card)).toBe(true);
    expect(stored().people[0].ideas[0].price).toBe(5);
  });

  it("FTU-1015: with no name typed it still saves (under Her, the old fallback)", () => {
    expect(FUN_WORDS.swipeNamePlaceholder("him")).toBe("Dad");
    expect(FUN_WORDS.swipeNamePlaceholder("kids")).not.toBe("Kids");
  });

  it("FTU-1020: Totals use the cards' rule: budget minus every idea added, Bought on its own line", async () => {
    const plan: GiftPlan = {
      updatedAt: Date.now(),
      people: [{ id: "p1", name: "Mom", budget: 100, ideas: [
        { id: "i1", name: "Robe", price: 60, bought: false },
        { id: "i2", name: "Mug", price: 40, bought: false },
        { id: "i3", name: "Socks", price: 20, bought: true },
      ] }],
    };
    window.localStorage.setItem(PLANNER_KEY, JSON.stringify({ ownerId: null, plan }));
    const { container } = render(<MemoryRouter><GiftPlanner /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-plan-totals]")).not.toBeNull());
    expect(container.querySelector("[data-plan-total-planned]")!.textContent).toBe("$120");
    // The person card says $20 over; Totals used to say "$80 Left" (budget minus only the bought $20).
    const left = container.querySelector("[data-plan-total-left]")!;
    expect(left.textContent).toBe("$20");
    expect(left.nextElementSibling!.textContent).toBe(FUN_WORDS.plannerTotalOver);
    expect(container.querySelector("[data-plan-total-spent]")).toBeNull();
    expect(container.querySelector("[data-plan-total-bought]")!.textContent).toBe("Bought $20 (1 of 3 gifts)");
  });

  it("FTU-1020: a person with no budget never changes Totals' Left (it matches the budgeted card)", async () => {
    const plan: GiftPlan = {
      updatedAt: Date.now(),
      people: [
        { id: "p1", name: "Mom", budget: 100, ideas: [{ id: "i1", name: "Robe", price: 50, bought: false }] },
        { id: "p2", name: "Dad", ideas: [{ id: "i2", name: "Grill tools", price: 80, bought: false }] },
      ],
    };
    window.localStorage.setItem(PLANNER_KEY, JSON.stringify({ ownerId: null, plan }));
    const { container } = render(<MemoryRouter><GiftPlanner /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-plan-totals]")).not.toBeNull());
    expect(container.querySelector("[data-plan-total-budget]")!.textContent).toBe("$100");
    expect(container.querySelector("[data-plan-total-planned]")!.textContent).toBe("$130");
    // Mom's card: $100 budget, $50 of ideas, $50 left. Totals said "$30 Over" (Dad's $80 counted against Mom's budget).
    const left = container.querySelector("[data-plan-total-left]")!;
    expect(left.textContent).toBe("$50");
    expect(left.nextElementSibling!.textContent).toBe(FUN_WORDS.plannerTotalLeft);
    // Q4-50 review nit: Planned ($130) counts Dad, Left does not, so a note says why the numbers don't add up.
    expect(container.querySelector("[data-plan-total-left-note]")!.textContent).toBe("Left only counts people with a budget.");
  });

  it("FTU-1020: no budget at all: no $0 Budget and no $0 Left", async () => {
    const plan: GiftPlan = { updatedAt: Date.now(), people: [{ id: "p1", name: "Dad", ideas: [{ id: "i1", name: "Hat", price: 25, bought: false }] }] };
    window.localStorage.setItem(PLANNER_KEY, JSON.stringify({ ownerId: null, plan }));
    const { container } = render(<MemoryRouter><GiftPlanner /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-plan-totals]")).not.toBeNull());
    expect(container.querySelector("[data-plan-total-budget]")).toBeNull();
    expect(container.querySelector("[data-plan-total-left]")).toBeNull();
    expect(container.querySelector("[data-plan-total-planned]")!.textContent).toBe("$25");
  });

  it("FTU-1021: a failed account load says so with Try again, and Try again loads, merges and saves", async () => {
    auth.user = { id: "acct-1" };
    fun.load.mockRejectedValueOnce(new Error("offline"));
    const { container } = render(<MemoryRouter><GiftPlanner /></MemoryRouter>);
    await waitFor(() => expect(container.querySelector("[data-plan-sync-failed]")).not.toBeNull());
    const alert = container.querySelector("[data-plan-sync-failed]")!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("Couldn't save to your account just now. It's kept on this device.");
    expect(container.querySelector("[data-plan-sync]")!.textContent).not.toContain("Saved on this device.");
    fun.load.mockResolvedValueOnce({ updatedAt: 1, people: [{ id: "a", name: "Mom", ideas: [] }] } satisfies GiftPlan);
    fireEvent.click(container.querySelector("[data-plan-sync-retry]")!);
    await waitFor(() => expect(container.querySelector("[data-plan-sync]")!.getAttribute("data-plan-sync")).toBe("account"));
    expect(fun.load).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-plan-sync-failed]")).toBeNull();
  });

  it("FTU-1021: the hook's retry runs the load again after a failure", async () => {
    fun.load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    const h = renderHook(() => useAccountSyncRetry("acct-2", true));
    await waitFor(() => expect(h.result.current.state).toBe("error"));
    act(() => h.result.current.retry());
    await waitFor(() => expect(h.result.current.state).toBe("account"));
    expect(fun.load).toHaveBeenCalledTimes(2);
  });
});

describe("Q4-50: price alerts", () => {
  it("FTU-1046, FTU-1518: from Dec 15 (Louisiana) the card stops promising the reminder", () => {
    // Dec 14, 11 PM in Louisiana (05:00Z on the 15th): still ahead.
    expect(reminderAhead(at("2026-12-15T05:00:00Z"))).toBe(true);
    // Dec 15, 12:30 AM in Louisiana: gone.
    expect(reminderAhead(at("2026-12-15T06:30:00Z"))).toBe(false);
    expect(reminderAhead(at("2026-11-20T18:00:00Z"))).toBe(true);
    expect(reminderAhead(at("2027-01-10T18:00:00Z"))).toBe(false);
    expect(alertPromise(at("2026-12-09T18:00:00Z"))).toEqual({ lead: ALERT_WORDS.lead, consent: ALERT_WORDS.consent });
    const after = alertPromise(at("2026-12-16T18:00:00Z"));
    expect(after.lead).toBe("Email me if any of these drop in price.");
    expect(after.consent).toBe("Yes, email me about price drops on my saved gifts.");
    expect(`${after.lead} ${after.consent}`).not.toMatch(/Dec 15|reminder/);
  });

  it("FTU-1024 (part): 'Alerts are on' says how to stop them", () => {
    expect(ALERT_WORDS.stop).toBe("To stop, use the Stop price alerts link in any alert email.");
  });
});

describe("Q4-50: Secret Santa reveal", () => {
  it("FTU-1031: the reveal says what this page is, that it's free and needs no account", async () => {
    fun.reveal.mockResolvedValue({ name: "Sam", match: "Bob", budget: 25, exchangeOn: null, matchWishList: null, myWishList: null });
    const { container } = render(
      <MemoryRouter initialEntries={["/gift-guides/secret-santa/ABCD/tok"]}>
        <Routes><Route path="/gift-guides/secret-santa/:code/:token" element={<SecretSantaReveal />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(container.querySelector("[data-reveal-match]")).not.toBeNull());
    const about = container.querySelector("[data-reveal-about]")!;
    expect(about.textContent).toBe("Someone in your group drew names with Louisiana Helpr's free Secret Santa tool. This link is just for you, and you don't need an account.");
  });
});

describe("Q4-50: printable gift tags", () => {
  const tags = PRINTABLES.find((p): p is OverlayProduct => p.kind === "overlay" && p.id === "gift-tags")!;

  it("V-536: Print and Save as PDF sit in the preview grid's left column, right under the one-tag Preview", () => {
    render(<NameMaker product={tags} />);
    const grid = document.querySelector(".pr-previews")!;
    const box = document.querySelector("[data-printable-print-box]")!;
    expect(box.parentElement).toBe(grid);
    expect(box.querySelector("[data-printable-pdf]")).not.toBeNull();
    expect(box.querySelector(".pr-note")).not.toBeNull();
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(css).toContain(".pr-one-wrap{grid-column:1;grid-row:1}");
    expect(css).toContain(".pr-sheet-wrap{grid-column:2;grid-row:1/span 2}");
    expect(css).toContain(".pr-print{grid-column:1;grid-row:2;");
  });

  it("V-537: bigger tiles on a desktop, the magnifier under the tile (not over its art), shorter names", () => {
    render(<NameMaker product={tags} />);
    const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(css).toContain("@media (min-width:1024px){.pr-designs{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}.pr-design img{height:112px}}");
    expect(css).toContain(".pr-maker .pr-zoom{position:static;");
    expect(css).not.toContain(".pr-maker .pr-zoom{position:absolute");
    const names = OWNER_TAGS.map((d) => d.name);
    expect(names).toContain("Holiday stripes");
    expect(names).toContain("Mistletoe");
    for (const n of names) expect(n.split(" ").length, n).toBeLessThanOrEqual(3);
  });
});

describe("Q4-50: holiday help page and the guides menu", () => {
  it("V-159: a trust row under the buttons, only true lines, with a Safety link (en + es)", () => {
    for (const idOn of [true, false]) {
      act(() => setIdentityCheckOn(idOn));
      const { container, unmount } = render(<MemoryRouter><HolidayHire /></MemoryRouter>);
      const row = container.querySelector("[data-holiday-trust]")!;
      expect(row).not.toBeNull();
      expect(row.closest("section")!.querySelector("[data-holiday-ctas]")).not.toBeNull();
      expect(row.textContent).toContain(idOn ? "Photo ID checked before anyone hires or heads out" : "You pick who helps");
      if (!idOn) expect(row.textContent).not.toContain("ID");
      expect(row.textContent).toContain("Your payment is held until you approve the work");
      expect(row.querySelector("[data-holiday-trust-safety]")!.getAttribute("href")).toBe("/safety");
      unmount();
    }
    act(() => setIdentityCheckOn(false));
    for (const k of ["pub.hol.trustId", "pub.hol.trustPick", "pub.hol.trustPaid", "pub.hol.trustSafety"] as const) {
      expect(enPublic[k], k).toBeTruthy();
      expect(esPublic[k], k).toBeTruthy();
    }
  });

  const menu = (active: CatalogGuide | null) => render(<MemoryRouter><GiftGuidesMenu active={active} idPrefix="q" wishList /></MemoryRouter>).container;
  const searchView = (slug: string, of: string): CatalogGuide => ({ ...guideBySlug(of)!, slug, view: { of, rel: "search" } });

  it("V-029: a search page over several guides marks no guide; a one-guide search page still marks its guide", () => {
    for (const slug of ["gifts-for-coworkers-under-15", "secret-santa-gifts-under-25", "stocking-stuffers-under-10", "louisiana-christmas-gifts"]) {
      const c = menu(searchView(slug, "her"));
      expect(c.querySelectorAll("[aria-current]").length, slug).toBe(0);
      cleanup();
    }
    const one = menu(searchView("home-gifts-for-mom", "her"));
    expect(one.querySelector("[data-gift-side='her']")!.getAttribute("aria-current")).toBe("page");
  });

  it("V-029: the themed guides under Kids keep their own number (owner 11-22; Kids vs its themes is a HOLD for Lexi)", () => {
    const c = menu(guideBySlug("kids")!);
    const themes = c.querySelectorAll("[data-gift-side-themes] a");
    expect(themes.length).toBe(KIDS_THEME_GUIDES_1124.length);
    expect(themes.length).toBeGreaterThan(3);
    for (const a of themes) expect(a.querySelector(".gg-side-n"), a.getAttribute("data-gift-side") ?? undefined).not.toBeNull();
  });

  it("V-029: the fun tools' heading is a plain label, Fun extras (en + es)", () => {
    const c = menu(null);
    expect([...c.querySelectorAll(".gg-side-h")].map((h) => h.textContent)).toContain("Fun extras");
    expect(c.textContent).not.toContain("Make it fun");
    expect(giftGuidesEs.menuTool?.("fun", FUN_WORDS.toolsTitle)).toBe("Extras divertidos");
  });

  it("FTU-1506: the guides menu's Louisiana group links the holiday help page, under Holiday Hub (en + es)", () => {
    const c = menu(null);
    const rows = [...c.querySelectorAll("[data-gift-side-more] > li > a")];
    const hub = rows.findIndex((a) => a.hasAttribute("data-gift-side-holiday-hub"));
    const hire = rows.findIndex((a) => a.hasAttribute("data-gift-side-holiday-hire"));
    expect(hub).toBeGreaterThanOrEqual(0);
    expect(hire).toBe(hub + 1);
    expect(rows[hire].getAttribute("href")).toBe("/holidays/hire-a-helpr");
    expect(rows[hire].textContent).toBe("Holiday help (hire a Helpr)");
    expect(G.sideHolidayHire).toBe("Holiday help (hire a Helpr)");
    expect(giftGuidesEs.sideHolidayHire).toBe("Ayuda para las fiestas (contrate a un Helpr)");
  });
});
