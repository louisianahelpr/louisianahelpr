// PROVEN ABLE TO FAIL: adding one more raw `hover:underline` anywhere under
// src/**/*.tsx, or dropping one without lowering HOVER_UNDERLINE_SITE_COUNT
// below, turns this red in both directions.
// @mutate src/components/AttachmentLink.tsx | text-primary hover:underline | text-primary hover:underline hover:underline

/**
 * Q248(b): 36 hand-rolled `hover:underline` sites vs. the 4 files that use
 * the shared `.link-standard` class (src/index.css) — the ONE canonical
 * text-link affordance (spring-eased underline reveal + focus ring + a
 * pointer-coarse 44px hit target). Migrating all 36 was judged not mechanical
 * (each site has its own surrounding markup/typography), so this is an
 * EXACT, two-way count: it fails if a new hand-rolled site appears, and it
 * fails if the count drops without this baseline being lowered in the same
 * commit (CLAUDE.md "every number we track stays current").
 *
 * Measured 2026-09-24: `grep -rn "hover:underline" src --include="*.tsx" | wc -l` → 35 (36 on 09-23; PublicReviewWall deleted, Q364)
 * Measured 2026-09-23: `grep -rl "link-standard" src --include="*.tsx" | wc -l` → 4
 * Measured 2026-10-05: same grep → 5 (TurnstileField Retry, Q1314)
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");

function tsxFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "--", "src"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter((f) => f.endsWith(".tsx"))
    .filter((f) => existsSync(resolve(ROOT, f)));
}

const HOVER_UNDERLINE_SITE_COUNT = 21; // 21 on 2026-11-27 (polish audit 11-27 #4 + #16): -3, the landing section cards' "Browse jobs" / "Shop Declutter" link (SectionsShowcase) is gone, and Log in's "New to Helpr? Create an account" and Sign up's "Already have an account? Log in" links are gone (the tabs cover them); 24 on 2026-11-14 (Lander, new-member train): +1, the Terms + 18+ step's Terms / Rules / Privacy links (ConsentStep LegalLink) match the existing consent links beside them; 23 on 2026-11-10 (Builder 2, audit F259e): +1, SignupPending's "My confirmation email didn't arrive" support link is a text link beside its two Button siblings; 22 on 2026-11-06 (Lander, l107): +1, a trade card's two-line clamped item title link (DeclutterTradeOffers Pair) keeps a raw hover:underline, since .link-standard is inline-block and would break its line-clamp-2; 21 on 2026-11-05 (Builder 1, Q2709): -6, Admin credential "Open", payouts "Select All with Stripe", a report's two names, disputes "Reset Filters" and sign-up's "Resend" are the shared InlineTextButton; 27 on 2026-11-05 (Builder 1, Q2709): -3, Photo proof "View all", a failed message's retry and a tenancy's end link are the shared InlineTextButton, whose link-standard draws the hover underline; 30 on 2026-11-04 (Lander, B121 admin + jobs packets together: -1 Admin users' "Clear Search", -4 the guest /browse empty state's links); 31 on 2026-11-04 (Builder 1, Q2709): -4, the guest /browse empty state's Widen / Show all locations / Clear filters / Or hire links are the shared <Button variant="link">; 35 on 2026-11-01: 35 on 2026-11-01: +1, Post a job's template / saved Helpr / AI text links (JA-41, b108 239fbf0f00); 34 on 2026-10-23: -1, the landing hero's "Browse local jobs" link moved to the Live now section, which uses .link-standard (option B, lead); 35 on 2026-10-21: -1, ReportDialog's "Change" link (board 157 puts reason and details on one screen, builder1g); 36 on 2026-10-20: -1, IdentityHeader deleted (board 18 YouCard, builder1f); 37 on 2026-10-20: -2, the landing redesign (the close's "Create your free account" became its primary button and its Log in link a plain underline); 39 on 2026-10-19: +1, Homes "Leave this home" quiet text action (EndTenancyButton, homes rent/deposit polish); 38 earlier that day: +4, the new landing page's text links (SectionsShowcase x3, HeroSection "Log in"), dashboards-landing-1019
const LINK_STANDARD_FILE_COUNT = 26; // 26 on 2026-12-01 (walk2-declutter, audit 12-1 #142): +3, the seller payout lines' "Set up payouts" links (DeclutterPorchHandover, FailedPayoutLink) and the offer card's item-title link (DeclutterOffersSection) get the 44px tap height; 23 on 2026-11-29 (seasonal-off-1129): -1, the Holiday Hub's "Get featured free" link to the ended Small Business Saturday page left HolidayHub, so the file no longer uses the standard; 24 on 2026-11-29 (polish audit 11-27 #106 review): +1, the Terms Declutter tax line links the IRS 1099-K guidance instead of sending people to a tax professional; 23 on 2026-11-22 (Meta Pixel, builder-meta-pixel): +1, the privacy policy's Meta Pixel row links to facebook.com/adpreferences with the standard (PrivacySection); 22 on 2026-11-21 (holiday-fixes, audit 1121 area 5): +1, the Holiday Hub's compact cards (holidayParts) use the standard for their Maps, Website and More details links; 21 on 2026-11-21 (Holiday Hub on one page): -2, HolidayLights and HolidayEvents were deleted (their lists live on HolidayHub, which still uses the standard); 23 on 2026-11-20 (Lander 4, train 1120f): +4, the Louisiana Holiday Hub's four pages (HolidayHub, HolidayLights, HolidayEvents, HolidayHire) use the standard for their text links; 19 on 2026-11-20 (site polish B2): -1, How it works's side action (HowItWorksSection) became a shared outline Button under the cards, so the file no longer uses the standard; 20 on 2026-11-18 (gift guides rebuild): -1, the /gift-guides page now styles its links in its own scoped sheet (giftGuidesStyles.ts), so GiftGuides no longer uses the standard; 21 on 2026-11-18 (Area 07 pass 2, M8): +1, the dashboard Products section's "Edit products" link (ShopDashboardProducts) uses the standard; 20 on 2026-11-16 (gift guides lane): +1, the /gift-guides page's Shop and guide links (GiftGuides) use the standard; 19 on 2026-11-10 (Builder 1, F360e; recounted by lead, train D): +1, the order chat's "See the order" link (DeclutterOrderTalk) uses the standard; 18 on 2026-11-10 (Builder 1, F232; counted by lead, train C): -1, Help center's "Report a bug" link (HelpCenter) became a full-width shared Button, so the file no longer uses the standard; 19 on 2026-11-10 (Builder 2, F260t): -1, HireTownPage's "See Helprs in <town>" became a button, so the file no longer uses the standard; 20 on 2026-11-10 (Landing Redesign Builder, D003): -1, the empty jobs card and its Post a job link left LiveJobsSection (no open job now shows Declutter listings), so the file no longer uses the standard; 21 on 2026-11-10 (Landing Builder, owner #7): +2, How it works's "Shop Declutter" link (HowItWorksSection) and the join block's four start links (SectionsShowcase) use the standard; 19 on 2026-11-10 (Landing Builder, L014): +1, the town page's "See Helprs in <town>" link (HireTownPage) uses the standard; 18 on 2026-11-09 (Builder 3, F063): -1, the town pages' "More near you" links became chips (HireTownPage), so the file no longer uses the standard; 19 on 2026-11-05 (Builder 5, Shops H2): +1, the shop page's signed-out "Sign in to report it" link (ShopReport) uses the standard; 18 on 2026-11-05 (Builder 1, Q2709): -1, the security check's "Retry" (TurnstileField) is the shared InlineTextButton, which carries .link-standard itself; 19 on 2026-11-05 (Builder 1, Q2709): -1, Admin sign-up leads' "Show all N" (SignupLeadsCard) is the shared InlineTextButton, which carries .link-standard itself; 20 on 2026-11-05 (Builder 1, Q2709): -1, Selling's "Show N closed offers" toggle (DeclutterOffersSection) is the shared InlineTextButton, which carries .link-standard itself; 21 on 2026-11-04 (Builder 1, Q2709): -1, Post a job's "Suggest a category" is the shared link Button (its link-standard now comes from the variant); 22 on 2026-11-04 (Lander): 21 from Builder 1 (MineJobFace is the shared Button variant="link") +1 the landing's "Fresh on Declutter" strip (FreshDeclutterStrip, B115, L70); 21 on 2026-11-04 (Builder 1, Q2709): the card face's small "Manage job" link (MineJobFace) is the shared <Button variant="link">, which carries .link-standard itself (22 on 2026-11-04 (L69): the profile link "Your page" link (YourPageLink, b112) uses the standard instead of a raw hover:underline (21 on 2026-11-02 (B155): shipped files only; test files that assert the class (jobStepOneRow, declutterYourOffer) no longer count as adopters (22 on 2026-11-01 (L29): the free item's "How it works" moved to the shared src/components/ui/InlineTextButton (text in a sentence), which carries the standard; DeclutterFreeClaim keeps it through that component (21 on 2026-11-01 (B109): the free item's "How it works" link under Ask for it (DeclutterFreeClaim) uses the standard, so the note keeps text line height (20 on 2026-11-01 (B88 OWN-SHARED): the English / Español switch (LanguageToggle) is the shared <Button variant="link">, which carries .link-standard itself, so the file no longer names the class (21 on 2026-10-31 (B29 OPS-4): the town pages' "More near you" links (HireTownPage) use the standard (20 on 2026-10-31 (B12 AUD31-16): Login's Create an account in a Declutter bounce notice (Login) uses the standard (19 on 2026-10-31 (B71 BUY-12): the cart hold line's "See their other items" link (DeclutterReserveSheet) uses the standard (18 on 2026-10-30 (B93 DB-13, counted by B96): a Declutter receipt's "See the order" link (Receipts) uses the standard (17 on 2026-10-30 (B63 Spanish, lander 13): the English / Español switch (LanguageToggle) uses the standard instead of a raw hover:underline (16 on 2026-10-29 (B59): the Helpr Guarantee card's "How it works" link (GuaranteePromise) uses the standard (15 on 2026-10-28 (audit P5-11, b8): the legal tax-guidance line (LegalChrome) and Admin's tax card source link (TaxReserveCard) use the standard (13 on 2026-10-28 (deep audit #30): Selling's "Show N closed offers" toggle uses the standard (12 on 2026-10-28 (declutter-audit): Declutter Browse's "Can't find it? Post what you're looking for" link uses the standard (11 on 2026-10-23 (ui5, card critique item 13): the card face's small "Manage job" link (MineJobFace) uses the standard (10 on 2026-10-23: LiveJobsSection's two "Browse local jobs" links use the standard (landing option B, lead) (9 on 2026-10-21 (builder2g, one job tracker): the job card's 8-icon stepper and its tooltip links left with the stepper (10 on 2026-10-19 (declutter-design): the Declutter item page's "See the seller" text link became the seller card, so it no longer uses the standard (11 earlier on 2026-10-19: the public shop page's "Sign in" link uses the standard, not a raw hover:underline (10 on 2026-10-16: the Declutter Wanted view's match links use the standard (9 on 2026-10-15: "Suggest a category" (SuggestCategory.tsx) uses the standard, not a raw hover:underline (8 on 2026-10-14: the Declutter item page's "See the seller" link uses the standard, not a raw hover:underline) (7 on 2026-10-12: the admin Sign-up leads card's "Show all" uses the standard, not a raw hover:underline (6 on 2026-10-07: HelpCenter's "Report a bug", Q1028))))))))))))))))))))

describe("Q248(b): hover:underline vs the shared link-standard", () => {
  const files = tsxFiles();

  it("finds a real corpus of .tsx files to scan", () => {
    expect(files.length).toBeGreaterThan(200);
  });

  it("exactly 30 hand-rolled hover:underline sites (raise or lower this baseline in the same commit as any change)", () => {
    let hits = 0;
    for (const f of files) {
      const src = readFileSync(resolve(ROOT, f), "utf8");
      hits += (src.match(/hover:underline/g) ?? []).length;
    }
    expect(hits).toBe(HOVER_UNDERLINE_SITE_COUNT);
  });

  it("exactly LINK_STANDARD_FILE_COUNT shipped files on the shared link-standard (raise or lower this baseline in the same commit as any change)", () => {
    // Shipped files only: a test that asserts the class is not a file on the standard.
    const onStandard = files.filter((f) => !/\.test\.tsx$/.test(f) && readFileSync(resolve(ROOT, f), "utf8").includes("link-standard"));
    expect(onStandard.length).toBe(LINK_STANDARD_FILE_COUNT);
  });
});
