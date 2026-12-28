/**
 * Fix queue 12-03, unit Q3-11 (gift guides, 25 Days, Holiday: GiftGuideView, GiftGuidesPhoneSheet, GiftGuideMyList).
 * One test per finding (or merged repeat), named with its id.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideLanding.tsx | <Link to="/" className="gg-greet-about" data-gift-greet-about="">{G.greetAbout} <span aria-hidden="true">›</span></Link> | {null}
 * @mutate src/pages/info/giftGuides/GiftGuidesPhoneSheet.tsx |                 <li><Link to="/declutter" data-gift-menu-about-link="/declutter">{G.sheetAbout.declutter}</Link></li> | {null}
 * @mutate src/pages/info/giftGuides/GuidesHeadRow.tsx | {...(backTo === "/" ? { label: G.headBackHome } : {})} | {...{}}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       {guide.slug === SPONSORS_PAGE && <GiveawayCard day={giveawayDayLine(louisianaToday(new Date()), Date.now())} sponsorsPage />} | {null}
 * @mutate src/pages/info/giftGuides/guideItemCount.ts | (slug === "25-days-sponsors" ? G.sponsorCount(n) : G.itemCount(n)) | G.itemCount(n)
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | <small className="gg-nm-meta" data-gift-prize="">{giveawayOver() ? G.sponsorPrizeLeadOver : G.sponsorPrizeLead}<span | <small className="gg-nm-meta" data-gift-prize=""><span
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | data-gift-type="">{G.sponsorPrizeNamed[pick.name] ?? G.sponsorPrizeType[giftType] ?? giftType}</span> | data-gift-type="">{giftType}</span>
 * @mutate src/content/giftGuideSponsorGiftTypes.ts |   "GoodWolf Power Yoga": "Classes", |   "GoodWolf Power Yoga": "Gift card",
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |           {toOurPage && <small className="gg-nm-meta gg-nm-note" data-gift-no-site="">{G.sponsorNoSite}</small>} | {null}
 * @mutate src/pages/info/giftGuides/GiftGuideHelpr.tsx |         <Link to="/holidays/hire-a-helpr" className="gg-helpr-link gg-helpr-sub" data-gift-helpr-jobs="">{G.helprJobs} ›</Link> | {null}
 * @mutate src/pages/info/giftGuides/GiftGuideSharedList.tsx |       {list && many && <p className="gg-wish-lead" | {list && <p className="gg-wish-lead"
 * @mutate src/pages/info/giftGuides/GiftGuideSharedList.tsx |       <Link to="/gift-guides/her" className="gg-link gg-wish-own" | <Link to="/gift-guides" className="gg-link gg-wish-own"
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx | {others.length > 0 ? G.emptyMineOthers : WISH.empty} | {WISH.empty}
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |   const n = mine + forOthers; |   const n = mine;
 * @mutate src/pages/info/giftGuides/fun/GiftPlanner.tsx |     if (budget !== undefined) A.setBudget(id, budget); | {}
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       <GuideIconsKey picks={picks.slice(0, upTo)} /> | {null}
 * @mutate src/components/giftGuides/GuideIconsKey.tsx |   const cart = picks.some((p) => amazonCartUrl([p.href]) !== null); |   const cart = false;
 */
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { giveawayOver } from "@/lib/giveawayOver.mjs";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { loadGuidePicks } from "@/content/giftGuideCatalog";
import { SPONSOR_GIFT_TYPES, SPONSOR_GIFT_TYPE_LABELS } from "@/content/giftGuideSponsorGiftTypes";
import GiftGuides from "@/pages/info/GiftGuides";
import { GiftGuideLanding } from "@/pages/info/giftGuides/GiftGuideLanding";
import { GiftGuidesPhoneSheet } from "@/pages/info/giftGuides/GiftGuidesPhoneSheet";
import { GuidesHeadRow } from "@/pages/info/giftGuides/GuidesHeadRow";
import { GiftGuideHelpr } from "@/pages/info/giftGuides/GiftGuideHelpr";
import { GiftGuideSharedList } from "@/pages/info/giftGuides/GiftGuideSharedList";
import { GiftGuideMyList } from "@/pages/info/giftGuides/GiftGuideMyList";
import { MyListIcon } from "@/pages/info/giftGuides/GiftGuideShare";
import GiftPlanner from "@/pages/info/giftGuides/fun/GiftPlanner";
import { planActions, resetPlanStoreForTests, setPlanViewer } from "@/pages/info/giftGuides/fun/plannerStore";
import { resetGiftListForTests } from "@/pages/info/giftGuides/giftList";
import { GuideIconsKey } from "@/components/giftGuides/GuideIconsKey";

const HERO_SUBHEAD = "Hire help, find work, or buy and sell. One account, real neighbors.";
const SPONSORS = JSON.parse(readFileSync("src/content/giftGuidePicks/25-days-sponsors.json", "utf8")) as { picks: { name: string; href: string; price?: number | null }[] };

beforeEach(() => {
  window.localStorage.clear();
  resetPlanStoreForTests();
  setPlanViewer(null);
});
afterEach(() => {
  cleanup();
  resetGiftListForTests();
  resetPlanStoreForTests();
});

const addPersonWithGifts = (name: string, n: number) => {
  const id = planActions.addPerson(name)!;
  for (let i = 0; i < n; i++) planActions.addIdea(id, { name: `Gift ${i}`, href: `https://www.amazon.com/dp/B0000000${i}` });
  return id;
};

describe("Q3-11: gift guides, 25 Days and Holiday", () => {
  it("FTU-0904 FTU-1497: the landing, the phone menu and the landing's back arrow say what Louisiana Helpr is", () => {
    // (1) The greeting card's third line: the locked landing subhead word for word, linking home.
    const landing = render(<MemoryRouter initialEntries={["/gift-guides"]}><GiftGuideLanding /></MemoryRouter>).container;
    const about = landing.querySelector<HTMLAnchorElement>("[data-gift-greet-about]");
    expect(about?.getAttribute("href")).toBe("/");
    expect(about?.textContent).toContain(`From Louisiana Helpr: ${HERO_SUBHEAD}`);
    cleanup();
    // (2) The guest's phone menu: "Join free / Log in" with what joining is for, then the Louisiana Helpr block.
    render(<MemoryRouter initialEntries={["/gift-guides/her"]}><GiftGuidesPhoneSheet open onClose={() => {}} active={null} myList={false} idPrefix="t" join="Join / Log in" /></MemoryRouter>);
    const join = document.body.querySelector<HTMLAnchorElement>("[data-gift-menu-join]");
    expect(join?.textContent).toBe("Join free / Log inKeep your wish lists on every device");
    const block = document.body.querySelector<HTMLElement>("[data-gift-menu-about]")!;
    expect(block).not.toBeNull();
    expect(block.textContent).toContain(HERO_SUBHEAD);
    expect([...block.querySelectorAll("a")].map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
      ["/", "Home"], ["/post-job", "Hire help"], ["/browse", "Find work"], ["/declutter", "Buy & sell on Declutter"],
    ]);
    cleanup();
    // A signed-in member's sheet has neither.
    render(<MemoryRouter><GiftGuidesPhoneSheet open onClose={() => {}} active={null} myList={false} idPrefix="t" /></MemoryRouter>);
    expect(document.body.querySelector("[data-gift-menu-about]")).toBeNull();
    cleanup();
    // (3) The landing's back arrow (to "/") says where it goes; a guide's (to /gift-guides) keeps "Go back".
    const home = render(<MemoryRouter><GuidesHeadRow backTo="/" titleIsH1 /></MemoryRouter>).container;
    expect(home.querySelector("[aria-label='Louisiana Helpr home']")).not.toBeNull();
    cleanup();
    const guide = render(<MemoryRouter><GuidesHeadRow backTo="/gift-guides" /></MemoryRouter>).container;
    expect(guide.querySelector("[aria-label='Louisiana Helpr home']")).toBeNull();
    // Spanish twins exist for every new word.
    expect(giftGuidesEs.greetAbout).toContain("Contrate ayuda, encuentre trabajo o compre y venda. Una cuenta, vecinos de verdad.");
    expect(giftGuidesEs.sheetAbout?.declutter).toBeTruthy();
    expect(giftGuidesEs.headBackHome).toBeTruthy();
  });

  it("V-543 FTU-1504 FTU-0908 V-544: the sponsors page opens with the 25 Days card, counts sponsors, and labels the prize as a prize", async () => {
    await loadGuidePicks("25-days-sponsors");
    const c = render(
      <MemoryRouter initialEntries={["/gift-guides/25-days-sponsors"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    ).container;
    // The card sits above the first sponsor row and says who these businesses are.
    const card = c.querySelector<HTMLElement>("[data-gift-sponsors-intro]")!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain(giveawayOver() ? G.sponsorsIntroOver : G.sponsorsIntro);
    expect(card.textContent).toContain("25 Days of Louisiana Giveaways");
    expect(card.querySelector("[data-gift-giveaway-sponsors]")).toBeNull();
    const firstRow = c.querySelector("[data-gift-pick]")!;
    expect(card.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // FTU-0908 (2): the count says sponsors, not gifts.
    const count = c.querySelector("[data-gift-item-count]")!.textContent!;
    expect(count).toBe(`${SPONSORS.picks.length} sponsors`);
    // FTU-0908 (3) / V-544: every prize type reads "Giving away: <type>", never a bare word in the price slot.
    const prizes = [...c.querySelectorAll<HTMLElement>("[data-gift-prize]")];
    expect(prizes.length).toBe(Object.keys(SPONSOR_GIFT_TYPES).length);
    // Q4-13 (V-548): the one sponsor shown by a person's name says the prize itself.
    // Audit 12-27 PUB-09: "Gave: " once the giveaway is over (audit1227/pubSponsors.test.tsx sets both days).
    const lead = giveawayOver() ? G.sponsorPrizeLeadOver : G.sponsorPrizeLead;
    for (const p of prizes) {
      expect(p.textContent!.startsWith(lead), p.textContent!).toBe(true);
      const said = p.textContent!.slice(lead.length);
      const row = p.closest("[data-gift-pick]")!.textContent!;
      if (row.includes("Tevin Lewis, District 2 Alderman")) expect(said).toBe("A gift card to Shucks");
      else if (row.includes("Haylie Rudisill")) expect(said).toBe("A Santa wreath sash");
      else expect(said).toMatch(/^(Gift card|Experience|Photo session|Classes|Wellness sessions|Gift set|One of their products)$/);
    }
    expect(giftGuidesEs.sponsorPrizeLead).toBe("Regala: ");
    expect(giftGuidesEs.sponsorCount?.(2)).toBe("2 patrocinadores");
  });

  it("V-544: no sponsor row reads a vague 'Product' or a bare 'Session'; the words say what the prize is, in both languages", async () => {
    await loadGuidePicks("25-days-sponsors");
    const c = render(
      <MemoryRouter initialEntries={["/gift-guides/25-days-sponsors"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    ).container;
    const shown = [...c.querySelectorAll<HTMLElement>("[data-gift-type]")].map((t) => t.textContent ?? "");
    // 10 rows read "Session" and 19 "Product" on the branch before this fix (counted 2026-12-07 in giftGuideSponsorGiftTypes.ts).
    expect(shown.length).toBeGreaterThan(60);
    for (const t of shown) {
      expect(t).not.toMatch(/^\s*(Product|Session|Sessions)\s*$/i);
      expect(t).not.toBe("");
    }
    // A photo shoot, a class pass and wellness sessions each say which they are.
    const rowType = (name: string) => [...c.querySelectorAll<HTMLElement>("[data-gift-pick]")].find((li) => li.querySelector(".gg-nm-name")?.textContent === name)?.querySelector("[data-gift-type]")?.textContent;
    expect(rowType("Olivia Grace Photography")).toBe("Photo session");
    expect(rowType("GoodWolf Power Yoga")).toBe("Classes");
    expect(rowType("Restore Hyper Wellness Mandeville")).toBe("Wellness sessions");
    expect(rowType("The Fois")).toBe("One of their products");
    // Every type has English and Spanish words, and none is the bare vague word.
    for (const label of SPONSOR_GIFT_TYPE_LABELS) {
      expect(G.sponsorPrizeType[label], label).toBeTruthy();
      expect(giftGuidesEs.sponsorPrizeType?.[label], label).toBeTruthy();
      expect(G.sponsorPrizeType[label]).not.toMatch(/^(Product|Session)$/);
    }
    expect(SPONSOR_GIFT_TYPE_LABELS).not.toContain("Session");
    expect(giftGuidesEs.sponsorPrizeType?.Product).toBe("Uno de sus productos");
  });

  it("FTU-0908: a sponsor row with no page of its own says 'No website yet' instead of looking broken", async () => {
    await loadGuidePicks("25-days-sponsors");
    const ours = SPONSORS.picks.filter((p) => p.href === "https://www.louisianahelpr.com/25days");
    expect(ours.length).toBeGreaterThan(3);
    const c = render(
      <MemoryRouter initialEntries={["/gift-guides/25-days-sponsors"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    ).container;
    const flagged = [...c.querySelectorAll<HTMLElement>("[data-gift-no-site]")];
    expect(flagged.length).toBe(ours.length);
    for (const f of flagged) expect(f.textContent).toBe("No website yet");
  });

  it("FTU-1505: the 'No time to wrap?' card says what a Helpr is and what posting costs, with a link to holiday jobs", () => {
    const c = render(<MemoryRouter><GiftGuideHelpr /></MemoryRouter>).container;
    expect(c.textContent).toContain("Hire a local neighbor (a Helpr) to wrap your gifts. Posting is free and you name your price.");
    const jobs = c.querySelector<HTMLAnchorElement>("[data-gift-helpr-jobs]");
    expect(jobs?.getAttribute("href")).toBe("/holidays/hire-a-helpr");
    expect(jobs?.textContent).toBe("See holiday jobs ›");
    expect(giftGuidesEs.helpr?.body).toContain("Publicar es gratis y usted pone el precio.");
  });

  it("FTU-1508: a shared list drops the repeated lead, says how to make your own, and starts at For Her", async () => {
    const read = vi.fn(async () => ({ name: "Sarah's Christmas list", items: [] }));
    const c = render(<MemoryRouter><GiftGuideSharedList code="abcde1234567" read={read} /></MemoryRouter>).container;
    await waitFor(() => expect(c.querySelector("[data-gift-shared-title]")?.textContent).toBe("Sarah's Christmas list"));
    expect(c.querySelector("[data-gift-shared-lead]")).toBeNull();
    expect(c.querySelector("[data-gift-shared-own-how]")?.textContent).toBe("Make your own: tap ♥ on any gift in our guides, then Share.");
    const own = c.querySelector<HTMLAnchorElement>("[data-gift-shared-own]");
    expect(own?.getAttribute("href")).toBe("/gift-guides/her");
    expect(own?.textContent).toBe("Start with gifts for Her ›");
    const about = c.querySelector<HTMLAnchorElement>("[data-gift-shared-about]");
    expect(about?.getAttribute("href")).toBe("/");
    expect(about?.textContent).toContain(HERO_SUBHEAD);
  });

  it("FTU-1012: gifts saved for someone else show on My Wish List and on the heart's count", async () => {
    addPersonWithGifts("Mom", 3);
    const c = render(<MemoryRouter><GiftGuideMyList /></MemoryRouter>).container;
    await waitFor(() => expect(c.querySelector("[data-gift-wish-others-section]")).not.toBeNull());
    // (2) The empty line no longer says the list is empty as if the saves were lost.
    expect(c.querySelector("[data-gift-my-list-empty-line]")?.textContent).toBe("Nothing saved for you yet. Your gifts for other people are below.");
    // (1) One row per person with gifts, and the planner link.
    const section = c.querySelector<HTMLElement>("[data-gift-wish-others-section]")!;
    expect(within(section).getByText("Saved for other people")).toBeTruthy();
    expect(section.querySelector("[data-gift-wish-other='Mom']")?.textContent).toContain("Mom · 3 gifts");
    expect(section.querySelector("[data-gift-wish-open-planner]")?.getAttribute("href")).toBe("/gift-guides/planner");
    cleanup();
    // (3) The heart counts every list and says "My lists".
    const icon = render(<MemoryRouter><MyListIcon current /></MemoryRouter>).container;
    expect(icon.querySelector("[data-gift-my-list-count]")?.textContent).toBe("3");
    expect(icon.querySelector("[data-gift-my-list-link]")?.getAttribute("aria-label")).toBe("My lists, 3 saved");
    expect(giftGuidesEs.myListsCount?.(3)).toBe("Mis listas, 3 guardados");
  });

  it("V-526: the empty planner shows the three steps, an example, and takes a budget with the name", async () => {
    const c = render(<MemoryRouter><GiftPlanner /></MemoryRouter>).container;
    await waitFor(() => expect(c.querySelector("[data-plan-steps]")).not.toBeNull());
    expect([...c.querySelectorAll("[data-plan-steps] li")].map((li) => li.textContent)).toEqual(["Add a person", "Set a budget", "Save gifts from the guides and check them off"]);
    expect(c.querySelector("[data-plan-example]")?.textContent).toBe("Example Mia · budget $50 · 1 of 3 gifts bought");
    fireEvent.change(c.querySelector("[data-plan-new-name]")!, { target: { value: "Mia" } });
    fireEvent.change(c.querySelector("[data-plan-new-budget]")!, { target: { value: "50" } });
    fireEvent.submit(c.querySelector("form.gg-plan-add")!);
    await waitFor(() => expect(c.querySelector<HTMLInputElement>("[data-plan-budget]")?.value).toBe("50"));
    expect(c.querySelector("[data-plan-steps]")).toBeNull();
    expect(giftGuidesEs.plannerSteps?.length).toBe(3);
  });
  it("V-025: a guide's list opens with one line that says what the heart, the cart and 'shop similar' do", async () => {
    await loadGuidePicks("her");
    const c = render(
      <MemoryRouter initialEntries={["/gift-guides/her"]}>
        <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
      </MemoryRouter>,
    ).container;
    const key = await waitFor(() => {
      const el = c.querySelector<HTMLElement>("[data-gift-icons-about]");
      expect(el).not.toBeNull();
      return el!;
    });
    const rows = [...c.querySelectorAll("[data-gift-pick]")];
    expect(rows.length).toBeGreaterThan(5);
    // It sits above the first gift, and says each button's job only when a card on the list has that button.
    expect(key.compareDocumentPosition(rows[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(key.textContent!.startsWith(G.guideIconsHeart)).toBe(true);
    expect(c.querySelector("[data-gift-cart]")).not.toBeNull();
    expect(key.querySelector("[data-gift-icons-cart]")?.textContent).toBe(G.guideIconsCart);
    expect(!!key.querySelector("[data-gift-icons-similar]")).toBe(!!c.querySelector("[data-gift-dupe]"));
    // A list with no Amazon gift says nothing about a cart.
    cleanup();
    const walmart = render(<GuideIconsKey picks={[{ name: "Cozy throw", href: "https://walmrt.us/abc", store: "store-walmart", line: "" }]} />).container;
    expect(walmart.textContent).toBe(G.guideIconsHeart);
    expect(render(<GuideIconsKey picks={[]} />).container.innerHTML).toBe("");
    for (const w of [G.guideIconsHeart, G.guideIconsCart, G.guideIconsSimilar, giftGuidesEs.guideIconsHeart, giftGuidesEs.guideIconsCart, giftGuidesEs.guideIconsSimilar]) {
      expect(w).toBeTruthy();
      expect(w).not.toMatch(/\u2014|!/);
    }
    expect(giftGuidesEs.guideIconsHeart).not.toBe(G.guideIconsHeart);
  });
});
