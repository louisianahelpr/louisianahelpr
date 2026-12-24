/**
 * V-038 (visual audit 12-03, Low): a computer showed phone words ("Swipe right or tap Save", "Press and hold one",
 * "Press and hold to copy", "Match phone"). The desktop website reads click words; a phone keeps its own.
 * @mutate src/pages/info/giftGuides/fun/SwipeGifts.tsx | webDesktop ? W.swipeHelpDesktop : W.swipeHelp | W.swipeHelp
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FUN_WORDS } from "@/content/giftGuideFun1120";
import { PRINTABLES_WORDS } from "@/content/printablesMaker";
import { giftGuides } from "@/content/giftGuides";
import { giftGuidesEs } from "@/content/giftGuidesEs";
import { enSettings } from "@/lib/i18n/enSettings";

const src = (p: string) => readFileSync(resolve(__dirname, "../../..", p), "utf8");
const phoneWords = /swipe|press and hold|tap\b/i;

describe("V-038: desktop gets desktop words", () => {
  it("the desktop variants say click, never swipe or press and hold", () => {
    for (const w of [FUN_WORDS.swipeHelpDesktop, PRINTABLES_WORDS.designHintDesktop, giftGuides.pressToCopyDesktop]) {
      expect(w).toBeTruthy();
      expect(w).not.toMatch(phoneWords);
    }
    expect(giftGuidesEs.pressToCopyDesktop).toBeTruthy();
    expect(enSettings["settings.matchPhone"]).toBe("Match device");
  });

  it("each screen picks the desktop words on the desktop website", () => {
    expect(src("src/pages/info/giftGuides/fun/SwipeGifts.tsx")).toMatch(/webDesktop \? W\.swipeHelpDesktop : W\.swipeHelp/);
    expect(src("src/pages/info/giftGuides/printables/NameMaker.tsx")).toMatch(/webDesktop \? W\.designHintDesktop : W\.designHint/);
    expect(src("src/pages/info/giftGuides/GiftGuideShare.tsx")).toMatch(/webDesktop \? G\.pressToCopyDesktop : G\.pressToCopy/);
  });
});
