// @mutate src/content/giftGuides.ts | get sidebarLabel(): string { return guideSeasonOver() ? "Gift guides" : "Holiday gift guides"; } | get sidebarLabel(): string { return "Gift guides"; }
// @mutate src/lib/giftGuidePageMeta.mjs | title: everydayWords(`Holiday gift guides${GUIDE_TITLE_SUFFIX}`) | title: everydayWords(`Gift guides${GUIDE_TITLE_SUFFIX}`)
// @mutate src/pages/info/giftGuides/GiftGuideSharedList.tsx | \| Louisiana Helpr`; | — Helpr`;
// @mutate src/components/DesktopSidebarNav.tsx | label: "Holiday gift guides" | label: "Holiday Gift Guides"
// @mutate src/components/Navbar.tsx | : wordInLang("landing.giftGuides.title", "Holiday gift guides")} | : wordInLang("landing.giftGuides.title", "Holiday Gift Guides")}
// @mutate src/lib/i18n/enPublic.ts | "footer.contact": "Contact support" | "footer.contact": "Contact us"
/**
 * Guides polish audit 1122 #25: one feature, one name. The side menu's name ("Holiday gift guides") is the menu
 * sheet's title and the sidebar's label, every gift-guide tab ends with the guides' GUIDE_TITLE_SUFFIX
 * (" | Louisiana Helpr"; FTU-1523: the wish lists and fun pages said a bare "— Helpr"), and the footer's "Contact us"
 * is named for the page it opens ("Contact support").
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { giftGuides } from "@/content/giftGuides";
import { publicOrGiftGuidePageMetaFor } from "@/lib/giftGuidePageMeta.mjs";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { GUIDE_TITLE_SUFFIX } from "@/content/guideSearch.mjs";

const read = (p: string) => readFileSync(p, "utf8");

describe("one feature name and one tab ending (audit 1122 #25)", () => {
  it("the sidebar uses the side menu's name; the phone menu sheet the phone header's (audit 1122 #19)", () => {
    expect(giftGuides.sidebarLabel).toBe("Holiday gift guides");
    // Guide consistency audit 1122 #19: the sheet opens from the phone header that reads "Gift guides".
    expect(giftGuides.menuSheetTitle).toBe("Gift guides");
    expect(read("src/pages/info/giftGuides/GiftGuidesPhoneSheet.tsx")).toContain("<SheetHero title={G.menuSheetTitle} />");
  });
  it("an unknown guide's tab, the wish-list tabs and the fun pages end ' | Louisiana Helpr' (FTU-1523)", () => {
    expect(GUIDE_TITLE_SUFFIX).toBe(" | Louisiana Helpr");
    expect(publicOrGiftGuidePageMetaFor("/gift-guides/nope", null)?.title).toBe("Holiday gift guides | Louisiana Helpr");
    for (const f of ["src/pages/info/giftGuides/GiftGuideSharedList.tsx", "src/pages/info/GiftGuides.tsx", "src/pages/info/giftGuides/fun/FunPage.tsx"]) {
      expect(read(f), f).not.toMatch(/— (Louisiana )?Helpr`/);
      expect(read(f), f).toContain(" | Louisiana Helpr`");
    }
    expect(read("api/share.ts")).toContain('title: "A wish list | Louisiana Helpr",');
    expect(PUBLIC_PAGE_META["/gift-guides"].title).toMatch(/ \| Louisiana Helpr$/);
  });
  it("every surface writes the name in the owner's sentence case (nav, menus, promo, landing, page and share titles)", () => {
    expect(giftGuides.title).toBe("Holiday gift guides");
    for (const f of ["src/components/Navbar.tsx", "src/components/DesktopSidebarNav.tsx", "src/components/DesktopTopNav.tsx", "src/components/GiftGuidesPromo.tsx", "src/components/profile/profileLanding/YouMenu.tsx", "src/lib/i18n/enLanding.ts", "src/content/sponsorPage.ts", "src/lib/seoBodies.mjs", "api/share.ts"]) {
      expect(read(f), f).not.toContain("Holiday Gift Guides");
    }
    expect(read("src/components/Navbar.tsx")).toContain("Holiday gift guides");
  });
  it("the footer link says what its page is called", () => {
    expect(read("src/lib/i18n/enPublic.ts")).toContain('"footer.contact": "Contact support"');
    expect(PUBLIC_PAGE_META["/support"].title).toBe("Contact support — Helpr");
  });
});
