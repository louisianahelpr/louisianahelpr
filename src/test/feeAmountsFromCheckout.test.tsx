/**
 * F236 / F258 (whole-app audit 11-10, lead confirmed live: the Help center and the Terms showed no fee amounts).
 * Help and the Terms now name the amounts from ONE source each, never a hand-typed number:
 *  - the one-time account setup fee: RETIRED (owner 2026-12-15 ~7:45 PM, audit V-006: "It's gone, fix the words";
 *    platform_settings.onboarding_fee_cents is 0). Help and the Terms name no setup fee. Help keeps the live fill
 *    (withSetupFeeAmount) so no answer could ever hand-type an amount if the phrase came back;
 *  - the Declutter buyer's fee: DECLUTTER_BUYER_FEE_WORDS, built from the constants checkoutAmounts charges.
 * Owner 10-25 (no Jobs fee words or numbers) still holds: no Helpr fee rate appears.
 *
 * @mutate src/lib/declutter/money.ts | export const DECLUTTER_BUYER_FEE_FIXED_CENTS = BUYER_FEE_FIXED_CENTS; | export const DECLUTTER_BUYER_FEE_FIXED_CENTS = 75;
 * @mutate src/pages/info/HelpCenter.tsx | : withSetupFeeAmount(shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS, setupFeeLabel); | : shippingOn ? withDeclutterShipping(FAQ_SECTIONS) : FAQ_SECTIONS;
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | A job charge is the job price (plus any urgent bonus you added) and Louisiana sales tax | A job charge is the job price (plus any urgent bonus you added), a one-time account setup fee and Louisiana sales tax
 * @mutate src/lib/i18n/enPublic.ts |   "fees.shownFirst": |   "fees.setupFee": "A small one-time setup fee applies to your first paid job.",\n  "fees.shownFirst":
 * @mutate src/pages/info/legal/TermsSection.tsx | `On Declutter, the buyer pays a service fee of | `One-time account setup fee, charged once per account. On Declutter, the buyer pays a service fee of
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { checkoutAmounts, DECLUTTER_BUYER_FEE_FIXED_CENTS, DECLUTTER_BUYER_FEE_PERCENT, DECLUTTER_BUYER_FEE_WORDS } from "@/lib/declutter/money";
import { COMMON_PROBLEMS, FAQ_SECTIONS, SETUP_FEE_PHRASE, withSetupFeeAmount } from "@/pages/info/helpCenter/helpCenterContent";

const ROOT = join(__dirname, "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(ROOT, rel), "utf8"));
const answers = FAQ_SECTIONS.flatMap((s) => s.items);
const feesAnswer = () => answers.find((x) => x.q === "What does Louisiana Helpr charge?")!.a;

describe("fee amounts in Help and the Terms come from the checkout's own numbers (F236, F258)", () => {
  it("the buyer's fee words match what checkoutAmounts charges", () => {
    // A $10 item: checkoutAmounts' fee must equal percent-of-price + fixed cents, the numbers the words quote.
    const { premiumCents } = checkoutAmounts([1000]);
    expect(premiumCents).toBe(Math.round(1000 * DECLUTTER_BUYER_FEE_PERCENT / 100) + DECLUTTER_BUYER_FEE_FIXED_CENTS);
    expect(DECLUTTER_BUYER_FEE_WORDS).toBe(`${DECLUTTER_BUYER_FEE_PERCENT}% of the item price and of any shipping or seller delivery charge, plus ${DECLUTTER_BUYER_FEE_FIXED_CENTS} cents`);
    // Owner 2026-12-11 5:20 PM ("Fix them to match"): the 5% is on the postage of a shipped order too.
    expect(DECLUTTER_BUYER_FEE_WORDS).toBe("5% of the item price and of any shipping or seller delivery charge, plus 70 cents");
  });

  it("Help's fees answer names the buyer's fee, no setup fee (retired 2026-12-15) and no Jobs fee rate", () => {
    const a = feesAnswer();
    expect(a).toContain(`service fee of ${DECLUTTER_BUYER_FEE_WORDS}`);
    expect(a).not.toMatch(/setup fee/i);
    expect(a).not.toMatch(/10%|helpr fee of/i);
  });

  it("no Help answer or common-problem step names the retired setup fee (owner 2026-12-15, audit V-006)", () => {
    const steps = COMMON_PROBLEMS.flatMap((p) => p.steps);
    expect(answers.length + steps.length).toBeGreaterThan(20);
    expect([...answers.map((x) => x.a), ...steps].filter((t) => /setup fee/i.test(t))).toEqual([]);
  });

  it("the support AI's knowledge, /fees' search text and the AI site map name no setup fee (owner 2026-12-15, audit V-006)", () => {
    const sources = {
      helpKnowledge: readFileSync(join(ROOT, "supabase/functions/_shared/helpKnowledge.ts"), "utf8"),
      seoBodies: readFileSync(join(ROOT, "src/lib/seoBodies.mjs"), "utf8"),
      publicPageMeta: readFileSync(join(ROOT, "src/lib/publicPageMeta.mjs"), "utf8"),
      llms: readFileSync(join(ROOT, "public/llms.txt"), "utf8"),
      enPublic: readFileSync(join(ROOT, "src/lib/i18n/enPublic.ts"), "utf8"),
      esPublic: readFileSync(join(ROOT, "src/lib/i18n/esPublic.ts"), "utf8"),
    };
    expect(Object.values(sources).every((t) => t.length > 500)).toBe(true);
    const hits = Object.entries(sources).filter(([, t]) => /setup fee|cargo único de configuración/i.test(t)).map(([k]) => k);
    expect(hits).toEqual([]);
  });

  it("Help's live fill still swaps the phrase for the live amount, and quotes no number without it", () => {
    const sample = [{ topic: "Fees", items: [{ q: "Q", a: `Your first paid job carries ${SETUP_FEE_PHRASE}.` }] }];
    expect(withSetupFeeAmount(sample, "$2")[0].items[0].a).toBe("Your first paid job carries a one-time $2 account setup fee.");
    expect(withSetupFeeAmount(sample, null)).toBe(sample);
    const page = code("src/pages/info/HelpCenter.tsx");
    expect(page).toContain("formatFeeLabel(useOnboardingFeeCents())");
    expect(page).toMatch(/withSetupFeeAmount\([^;]*setupFeeLabel\)/);
  });

  it("no Help answer hand-types a setup fee amount", () => {
    expect(answers.length).toBeGreaterThan(10);
    for (const x of answers) expect(x.a).not.toMatch(/\$\d+(\.\d\d)? (one-time |account )?setup fee/i);
  });

  it("the Terms quote the buyer's fee words and name no setup fee (retired, owner 2026-12-15, audit V-006)", () => {
    const terms = code("src/pages/info/legal/TermsSection.tsx");
    expect(terms).not.toMatch(/setup fee/i);
    expect(terms).toContain("service fee of ${DECLUTTER_BUYER_FEE_WORDS}, once per checkout");
    expect(terms).toContain("service fee of {DECLUTTER_BUYER_FEE_WORDS}, once per checkout");
    expect(terms).not.toMatch(/5% of the item price/);
  });
});
