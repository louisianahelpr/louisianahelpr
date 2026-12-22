/**
 * Polish audit 11-27 #7 (owner phone polish audit): a signed-out phone stacked two header rows on Jobs and Declutter
 * (the site bar, then the title row, then a "Jobs | Declutter" chip row; Declutter also had "+ Sell" on that chip row).
 * On the web the site bar already carries the Jobs, Declutter and Gifts icons, so the chip row is gone there. Declutter's
 * "+ Sell" sat in the title row beside search and Filters until owner 12-12 (no Post/Sell pill near the top): it is the
 * round floating "+" on every phone now (src/test/homeOpensOnDeclutter1212.test.tsx). The app's guest screens (no site bar) keep the switch. The
 * back arrows stay: the owner asked for them on 11-21 ("needs a back button to the left of browse jobs").
 * (Guides pages: src/test/guidesPhonePolish1125.test.tsx.)
 * Q2836 (owner 11-29, "One look for both"): guest Jobs wears the app's screen at phone width on the web too (no site
 * bar there), so its switch follows `appLook` (every screen but the wide desktop browser), not isNativePlatform.
 *
 * @mutate src/pages/home/DashboardGuest.tsx | {appLook && <GuestSectionSwitch at="jobs" end={ | {<GuestSectionSwitch at="jobs" end={
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |     tabs: <GuestSectionSwitch at="declutter" end={browse.search} />, |     tabs: <GuestSectionSwitch at="declutter" />,
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | const chrome = (browse: DeclutterBrowseHeader): DeclutterChrome => desktop ? { | const chrome = (browse: DeclutterBrowseHeader): DeclutterChrome => false ? {
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { blankComments } from "./helpers/blankNonCode";

const src = (p: string) => blankComments(readFileSync(p, "utf8"));

describe("one header row on a signed-out phone (polish audit 11-27 #7)", () => {
  it("guest Jobs on the desktop web draws no Jobs | Declutter chips (the site bar has both); phone web and the app keep them", () => {
    const s = src("src/pages/home/DashboardGuest.tsx");
    const uses = s.match(/<GuestSectionSwitch\b/g) ?? [];
    expect(uses).toHaveLength(1);
    expect(s).toContain('{appLook && <GuestSectionSwitch at="jobs" end={');
  });

  it("guest Declutter: phones draw the same tab row as Jobs, search and filter at its right end; desktop keeps its count row (owner 12-21)", () => {
    const s = src("src/components/declutter/DeclutterGuestHome.tsx");
    expect(s.match(/<GuestSectionSwitch\b/g) ?? []).toHaveLength(1);
    expect(s).toMatch(/=> desktop \? \{\s*tabs: \([\s\S]*?data-guest-count-row=""[\s\S]*?\} : \{[\s\S]*?tabs: <GuestSectionSwitch at="declutter" end=\{browse\.search\} \/>,/);
  });
});
