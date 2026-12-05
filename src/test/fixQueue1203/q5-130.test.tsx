/**
 * Fix queue 2026-12-03, Q5-130 (gift guides: finder, menu tip, My Wish List, share menu, shared list, guide rows, phone
 * menu). One test per finding, named with its id; the copy-only findings share one test each. The /sponsor page
 * (Q5-125) has its own proof in q5-125.test.tsx on its own branch.
 *
 * @mutate src/pages/info/giftGuides/GiftGuideFinder.tsx |       <Step n={1} question={W.finderWho}> |       <Step n={1} of={3} question={W.finderWho}>
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | guide.slug !== SPONSORS_PAGE && <GuidesMenuHint />} | guide.slug !== SPONSORS_PAGE && guide.slug !== "monster-jam" && <GuidesMenuHint />}
 * @mutate src/pages/info/giftGuides/GiftGuideSharedList.tsx |       {list && <p className="gg-wish-lead" | {<p className="gg-wish-lead"
 * @mutate src/pages/info/giftGuides/GiftGuideMyList.tsx |       {deletedNote && <p | {false && <p
 * @mutate src/pages/info/giftGuides/GiftGuideShare.tsx |     if (!navigator.clipboard) return setManual(true); |     if (!navigator.clipboard) return;
 * @mutate src/pages/info/giftGuides/DupeLink.tsx |           setFailed(true); |           setFailed(false);
 * @mutate src/pages/info/giftGuides/GiftGuidesPhoneSheet.tsx | to={`/signup?redirect=${encodeURIComponent(location.pathname + location.search)}`} | to="/signup"
 * @mutate src/pages/info/giftGuides/amazonCartHint.ts |   if (seen(AMAZON_CART_HINT)) return;\n |
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | className="gg-cart" title={G.amazonCartTitle} onOpen={amazonCartTapped} | className="gg-cart"
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |           {notMonsterJam(guide, pick.name) && | {false &&
 * @mutate src/pages/info/giftGuides/notMonsterJam.ts | !/monster jam/i.test(name) | /^Hot Wheels /.test(name)
 * @mutate src/lib/guideQa.mjs | `Tap any card. It opens that sponsor's own website | `Of the ${rows.length} gifts, ${own} open the sponsor's own website
 * @mutate src/pages/info/giftGuides/GiftGuidesPhoneNav.tsx |           setFailed(true); |           setFailed(false);
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock("@/lib/sbsFeaturedApi", () => ({ listFeaturedLocal: async () => [], sbsLogoUrl: () => "" }));
vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));

import { EXTRAS_WORDS as W } from "@/content/giftGuideExtras1120";
import { giftGuides as G } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { WISH } from "@/content/giftWishList";
import { KIDS_THEME_GUIDES_1124 } from "@/content/giftGuideLive.mjs";
import GiftGuides from "@/pages/info/GiftGuides";
import { loadAllGuidePicks } from "@/content/giftGuideCatalog";
import { resetHintsForTests } from "@/pages/info/giftGuides/GiftHint";
import { GiftGuideSharedList } from "@/pages/info/giftGuides/GiftGuideSharedList";
import { notMonsterJam } from "@/pages/info/giftGuides/notMonsterJam";
import { blankComments } from "../helpers/blankNonCode";
import { catalogGuideQa, toQaPick } from "@/lib/guideQa.mjs";
import sponsorsGuide from "@/content/giftGuidePicks/25-days-sponsors.json";

const ROOT = path.resolve(__dirname, "../../..");
const read = (f: string) => blankComments(fs.readFileSync(path.join(ROOT, f), "utf8"));

afterEach(cleanup);

describe("Q5-130: gift guides", () => {
  it("FTU-1038: the finder's first step prints no total (Kids has 4 steps, the rest 3)", () => {
    const src = read("src/pages/info/giftGuides/GiftGuideFinder.tsx");
    expect(src).toMatch(/<Step n=\{1\} question=\{W\.finderWho\}>/);
    expect(src).not.toMatch(/<Step n=\{1\} of=/);
    expect(src).toContain("of === undefined ? W.quizStep(n) : W.quizStepOf(n, of)");
    expect(W.quizStep(1)).toBe("Step 1");
  });

  // Fixed on the train by V-505 (GiftGuideView draws the tip on every guide but Kids and the sponsors page); this pins it
  // on the rendered theme guide pages, Monster Jam (the top Facebook landing) first.
  it("FTU-1511: every kids theme guide (Monster Jam first) opens with the menu tip", async () => {
    await loadAllGuidePicks();
    expect(KIDS_THEME_GUIDES_1124.length).toBeGreaterThan(5);
    expect(KIDS_THEME_GUIDES_1124[0]).toBe("monster-jam");
    for (const slug of KIDS_THEME_GUIDES_1124) {
      window.localStorage.clear();
      resetHintsForTests();
      const { container, unmount } = render(
        <MemoryRouter initialEntries={[`/gift-guides/${slug}`]}>
          <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
        </MemoryRouter>,
      );
      const article = container.querySelector(`article[data-gift-guide="${slug}"]`);
      expect(article, slug).not.toBeNull();
      expect(article!.querySelector("[data-gift-menu-hint]"), slug).not.toBeNull();
      unmount();
    }
  });

  it("V-488: the band after the stocking stuffers says $10–$25, not Under $25", () => {
    expect(G.priceSection["under-25"]).toBe("$10–$25");
    expect(giftGuidesEs.priceSection?.["under-25"]).toBe("$10–$25");
  });

  it("FTU-1036: Delete my list sits at the end, and its done line lives on the list screen", () => {
    const src = read("src/pages/info/giftGuides/GiftGuideMyList.tsx");
    const del = src.indexOf("<DeleteMyList");
    expect(del).toBeGreaterThan(src.indexOf("<GiftWishShare"));
    expect(del).toBeGreaterThan(src.indexOf("WISH.guidesTitle"));
    expect(src).toContain("<DeleteMyList onDone={setDeletedNote} />");
    expect(src).toMatch(/\{deletedNote && <p [^>]*role="status"/);
    expect(read("src/pages/info/giftGuides/DeleteMyList.tsx")).toContain("if (onDone) onDone(LISTS.deleteMyListDone);");
  });

  it("FTU-0917: Copy link with no clipboard (or a refused write) shows the link to copy by hand; Facebook and Pinterest say new tab", () => {
    const src = read("src/pages/info/giftGuides/GiftGuideShare.tsx");
    expect(src).toContain("if (!navigator.clipboard) return setManual(true);");
    expect(src).toMatch(/setCopied\(false\);\s*setManual\(true\);/);
    expect(src).toMatch(/\{manual && \([\s\S]*<Input readOnly value=\{url\}[\s\S]*\{G\.pressToCopy\}/);
    expect(src).toContain('>Facebook<span className="sr-only"> ({G.newTab})</span></a>');
    expect(src).toContain('>Pinterest<span className="sr-only"> ({G.newTab})</span></a>');
    expect(G.pressToCopy).toBe("Press and hold to copy");
    expect(giftGuidesEs.pressToCopy).toBeTruthy();
  });

  it("FTU-1033, FTU-1034: a gift with no link says to find it anywhere; a bad code shows no 'shared with you' lead", async () => {
    expect(WISH.sharedAnySoon).toBe("No shop link yet. Find it at any store.");
    expect(WISH.sharedMissing).toMatch(/deleted or expired.*Ask for a new link\.$/);
    expect(WISH.sharedLoading).toBe("Loading the list…");
    const view = render(<MemoryRouter><GiftGuideSharedList code="badcode00000" read={async () => null} /></MemoryRouter>);
    await waitFor(() => expect(view.container.querySelector("[data-gift-shared-missing]")).not.toBeNull());
    expect(view.container.querySelector("[data-gift-shared-title]")?.textContent).toBe(WISH.sharedMissingTitle);
    expect(view.container.querySelector("[data-gift-shared-lead]")).toBeNull();
    expect(read("src/pages/info/GiftGuides.tsx")).toContain('role="status">{WISH.sharedLoading}</p>');
  });

  it("FTU-1034: while a shared list loads it says 'Loading the list', never 'your list'", () => {
    const view = render(<MemoryRouter><GiftGuideSharedList code="slowcode0000" read={() => new Promise(() => undefined)} /></MemoryRouter>);
    expect(view.container.textContent).toContain("Loading the list…");
    expect(view.container.textContent).not.toContain("Loading your list");
    expect(view.container.querySelector("[data-gift-shared-lead]")).toBeNull();
  });

  it("FTU-1519: the Amazon cart icon has a title and says once that it opens Amazon's cart", () => {
    const src = read("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(src).toContain('<GiftOut href={cart} className="gg-cart" title={G.amazonCartTitle} onOpen={amazonCartTapped}>');
    expect(src).toContain('import { amazonCartTapped } from "./amazonCartHint";');
    const hint = read("src/pages/info/giftGuides/amazonCartHint.ts");
    expect(hint).toMatch(/if \(seen\(AMAZON_CART_HINT\)\) return;\s*dismissHint\(AMAZON_CART_HINT\);/);
    expect(hint).toContain('loadModule(() => import("@/lib/toast"))');
    expect(read("src/pages/info/giftGuides/GiftOut.tsx")).toMatch(/title=\{title\}/);
    expect(G.amazonCartTitle).toBe("Add to your Amazon cart");
    expect(G.amazonCartHint).toBe("Opens your Amazon cart in a new tab.");
  });

  it("V-515: every Monster Jam guide pick that isn't Monster Jam brand says so, and none that is", async () => {
    const mj = (await import("@/content/giftGuidePicks/monster-jam.json")).default as { picks: { name: string }[] };
    const flagged = mj.picks.filter((p) => notMonsterJam("monster-jam", p.name)).map((p) => p.name);
    expect(flagged.some((n) => /monster jam/i.test(n))).toBe(false);
    expect(mj.picks.filter((p) => !/monster jam/i.test(p.name)).every((p) => flagged.includes(p.name))).toBe(true);
    for (const n of [
      "GOOSH 7.2 ft Santa Monster Truck Christmas Inflatable",
      "Licensed BIGFOOT 24V 2-Seater Ride-On Monster Truck",
      "Hot Wheels City Ultimate Dual Dragon Transporter + 2 Cars",
      "Baby Carter's 2-Piece Monster Truck Hoodie and Pant Set",
      "Grayson Threads Raw Power Monster Trucks Tee (Boys 4-8)",
      "Sweet Home Collection Kids' Monster Truck Comforter Set with Sheets",
      "Monster Truck Glow-in-the-Dark Throw Blanket",
      "Green Monster Truck Christmas Gift Bag, 13 in",
      "Boys Monster Santa Truck Plush Sleep Pants (Happy Trends)",
    ]) expect(flagged).toContain(n);
    expect(mj.picks.some((p) => /monster jam/i.test(p.name))).toBe(true);
    expect(notMonsterJam("kids", "Green Monster Truck Christmas Gift Bag, 13 in")).toBe(false);
    expect(notMonsterJam(undefined, "Monster Truck Glow-in-the-Dark Throw Blanket")).toBe(false);
    const src = read("src/pages/info/giftGuides/GiftGuideView.tsx");
    expect(src).toContain('{notMonsterJam(guide, pick.name) && <small className="gg-nm-meta gg-nm-note" data-gift-not-brand="">{G.notMonsterJam}</small>}');
    expect(G.notMonsterJam).toBe("Not Monster Jam brand");
    expect(giftGuidesEs.notMonsterJam).toBe("No es de la marca Monster Jam");
    expect(`${G.notMonsterJam} ${giftGuidesEs.notMonsterJam}`).not.toMatch(/Monster-truck style|Estilo monster truck/);
  });

  it("FTU-1520: a 'shop similar' panel that fails to load says so under the words", () => {
    const src = read("src/pages/info/giftGuides/DupeLink.tsx");
    expect(src).toMatch(/setOpen\(false\);\s*setFailed\(true\);/);
    expect(src).toContain('{failed && <small className="gg-price-note gg-dupe-failed" role="alert" data-gift-dupe-failed="">{G.dupeFailed}</small>}');
    expect(G.dupeFailed).toBe("Couldn't load. Tap to try again.");
    expect(giftGuidesEs.dupeFailed).toBeTruthy();
    // The phone's three-line menu: a failed load closes it again and shows a "didn't load" line (FTU-0911 on the train).
    const nav = read("src/pages/info/giftGuides/GiftGuidesPhoneNav.tsx");
    expect(nav).toMatch(/setSheet\(false\);\s*setFailed\(true\);/);
    expect(nav).toContain('{failed && typeof document !== "undefined" && createPortal(');
    expect(G.menuFailed).toBeTruthy();
  });

  it("V-550: 'Where can I shop the sponsors?' says what a tap does, with no link counts that don't add up", () => {
    const picks = (sponsorsGuide as { picks: { name: string; href: string; brand?: string }[] }).picks;
    expect(picks.length).toBeGreaterThan(50);
    const qa = catalogGuideQa("25-days-sponsors", picks.map((p) => toQaPick(p)), "2026-12-05");
    const a = qa.find((x) => x.q === "Where can I shop the sponsors?")!.a;
    expect(a).toMatch(/^Tap any card\. It opens that sponsor's own website or its Facebook or Instagram page, where you can shop or get in touch\./);
    expect(a).not.toMatch(/\b\d+ (link|sponsor gift)/);
    expect(a).toContain("A few with no page of their own yet open our 25 Days of Louisiana Giveaways page.");
    expect(a).not.toMatch(/—/);
  });

  it("FTU-0913: Join / Log in in the guides menu comes back to the guide", () => {
    const src = read("src/pages/info/giftGuides/GiftGuidesPhoneSheet.tsx");
    expect(src).toContain("to={`/signup?redirect=${encodeURIComponent(location.pathname + location.search)}`}");
    expect(src).toContain("const location = useLocation();");
  });
});
