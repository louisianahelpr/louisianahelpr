/**
 * Polish audit 11-27 #7 (owner phone polish audit): a signed-out phone stacked two header rows on Jobs and Declutter
 * (the site bar, then the title row, then a "Jobs | Declutter" chip row; Declutter also had "+ Sell" on that chip row).
 * On the web the site bar already carries the Jobs, Declutter and Gifts icons, so the chip row is gone there; Declutter's
 * "+ Sell" sits in the title row beside search and Filters. The app's guest screens (no site bar) keep the switch. The
 * back arrows stay: the owner asked for them on 11-21 ("needs a back button to the left of browse jobs").
 * (Guides pages: src/test/guidesPhonePolish1125.test.tsx.)
 * Q2836 (owner 11-29, "One look for both"): guest Jobs wears the app's screen at phone width on the web too (no site
 * bar there), so its switch follows `appLook` (every screen but the wide desktop browser), not isNativePlatform.
 *
 * @mutate src/pages/home/DashboardGuest.tsx |     {appLook && <GuestSectionSwitch at="jobs" end= | {true && <GuestSectionSwitch at="jobs" end=
 * @mutate src/components/declutter/DeclutterGuestHome.tsx |     tabs: siteBar ? undefined : | tabs: false ? undefined :
 * @mutate src/components/declutter/DeclutterGuestHome.tsx | search: siteBar ? <div | search: false ? <div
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
    expect(s).toContain('{appLook && <GuestSectionSwitch at="jobs" end={<SectionAddLink to="/post-job" label={postJobLabel} data-guest-post-job="" />} />}');
  });

  it("guest Declutter on the web: no chip row, '+ Sell' in the title row; the app keeps the switch row", () => {
    const s = src("src/components/declutter/DeclutterGuestHome.tsx");
    expect(s).toContain("const siteBar = useGuestPublicFrame();");
    expect(s).toMatch(/search: siteBar \? <div className="flex min-w-0 items-center justify-end" data-guest-title-row-sell="">\{browse\.search\}<GuestTitleRowSell \/><\/div> : browse\.search,/);
    // FTUD-228: a compact filled "+ Sell" pill inside the 44px link (the full section pill cut the title to "Declu…" at 375).
    expect(s).toMatch(/export function GuestTitleRowSell\(\) \{\s*const \{ t \} = useLanguage\(\);\s*return \(\s*<Link to=\{SELL_START_PATH\} data-guest-sell="" className="inline-flex min-h-11 shrink-0 items-center pl-1 text-ds-15 font-semibold">\s*<span className="inline-flex items-center gap-0\.5 rounded-full bg-primary py-1 pl-2 pr-3 text-primary-foreground" data-guest-sell-pill="">\s*<Plus aria-hidden/);
    expect(s).toMatch(/tabs: siteBar \? undefined : <GuestSectionSwitch at="declutter"/);
  });
});
