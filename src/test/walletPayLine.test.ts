// Board 186 (owner 2026-10-21): the pay button's line names only the wallets live on the Stripe account.
// Measured live 2026-10-21 (default payment method configuration): Apple Pay on, Google Pay on (Q2270).
// Changing LIVE_WALLETS needs a fresh live read; this pins today's list so it cannot drift by accident.
// @mutate src/lib/walletsLive.ts | export const LIVE_WALLETS: readonly string[] = ["Apple Pay", "Google Pay"]; | export const LIVE_WALLETS: readonly string[] = ["Apple Pay"];
// @mutate src/pages/post-job/FormStep.tsx | form.hasGift ? | false ?
// @mutate src/pages/post-job/FormStep.tsx | : form.cardHoldOn ? postPromiseInLang( | : false ? postPromiseInLang(
// audit 11-10 F299: one money promise on the price step, the review step and the Stripe page.
// @mutate src/pages/post-job/CheckoutStepView.tsx | ? tr("postJob.m.checkJob", { rest: postPromiseChargeInLang(bankShown) }) | ? tr("postJob.m.checkThenPost")
// @mutate supabase/functions/create-payment/index.ts | ...(holdPlan ? { submit_type: "book" as const } : {}), |
// @mutate supabase/functions/create-payment/index.ts | ...(holdPlan ? { custom_text: { submit: { message: CARD_HOLD_COPY.checkout(threeDSCents, owesOnboardingFee ? onboardingFeeCents : 0, bankOffered) } } } : {}), |
// @mutate src/components/postjob/CheckoutStep.tsx | `${payNext} ${tr("postJob.m.heldDone")}` | tr("postJob.m.heldDone")
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { LIVE_WALLETS, payNextInLang, payNextLine } from "@/lib/walletsLive";
import { enPostJob } from "@/lib/i18n/enPostJob";
import { CARD_HOLD_COPY } from "../../supabase/functions/_shared/cardHoldCopy";
import { blankComments } from "./helpers/blankNonCode";

describe("board 186: the pay line names only live wallets", () => {
  it("today: card, Apple Pay, Google Pay or bank (both wallets measured on, Q2270)", () => {
    expect(LIVE_WALLETS).toEqual(["Apple Pay", "Google Pay"]);
    // JOB-112 (owner 12-22): bank is named only when the payment page offers it (7 or more days out).
    expect(payNextLine()).toBe("Next: pay by card, Apple Pay or Google Pay on a secure page.");
    expect(payNextLine([])).toBe("Next: pay by card on a secure page.");
    expect(payNextLine(undefined, true)).toBe("Next: pay by card, Apple Pay, Google Pay or bank on a secure page.");
    expect(payNextInLang(true)).toBe(payNextLine(undefined, true));
    // Audit 12-1 High #4: the drawn line goes through the dictionary; English is the same words.
    expect(payNextInLang()).toBe(payNextLine());
    // FTU-0286 / JOB-114 (Q4-68): every hold line on Review ends "until you approve the work".
    expect(enPostJob["postJob.m.heldDone"]).toBe("Held safely until you approve the work.");
  });

  it("the Post a Job pay button carries it (not on a gift-covered post, which has no payment page)", () => {
    const src = blankComments(readFileSync("src/components/postjob/CheckoutStep.tsx", "utf8"));
    // F304 (owner 2026-11-11): a plain job's card says "Held safely until you approve the work.", so its line is the pay line alone.
    expect(src).toContain('giftCoversEverything ? tr("postJob.m.heldDone") : plainYouPay ? payNext : `${payNext} ${tr("postJob.m.heldDone")}`');
    // JOB-118: a far-out hold's page offers no bank and saves the card.
    expect(src).toContain("const payNext = savedForLater ? payNextSavedInLang() : payNextInLang(bankShown);");
  });

  it("the charge moment is said early (owner 2026-10-21, friction 2): price screen, review screen, button", () => {
    const form = blankComments(readFileSync("src/pages/post-job/FormStep.tsx", "utf8"));
    expect(form).toContain('t("postJob.m.chargedAtPost")');
    expect(enPostJob["postJob.m.chargedAtPost"]).toBe("You're charged when you post. The money is held until you approve the work.");
    // A gift card can cover all of it (money review 2026-10-21 #1): never promise a charge then.
    // JOB-099: the gift line is one shared helper (giftRestInLang), said on Review too.
    expect(form).toContain("form.hasGift ? giftRestInLang(form.cardHoldOn === true, bankPayAllowed(form.dateNeeded, form.startTime)) :");
    expect(CARD_HOLD_COPY.giftRest).toMatch(/^Your gift card pays first\. Anything left is charged when you post/);
    // A3-3 part 2: the label is the "postJob.reviewThenPay" key, whose English is "Review your post".
    expect(form).toMatch(/submitLabel = t\("postJob\.reviewThenPay"\)/);
    expect(readFileSync("src/lib/i18n/enPostJob.ts", "utf8")).toContain('"postJob.reviewThenPay": "Review your post",');
    // Q2399 card_hold_at_post (audit 2026-10-28 F3): the price screen follows the same flag the review
    // screen does; with it on, the card is charged at the hire, never "when you post".
    expect(form).toContain(': form.cardHoldOn ? postPromiseInLang(bankPayShown({ cardHoldOn: true,');
    const review = blankComments(readFileSync("src/pages/post-job/CheckoutStepView.tsx", "utf8"));
    // FTU-0286 / JOB-114 (Q4-68): Review's header says when; the hold is said once lower down.
    expect(review).toContain('tr("postJob.m.checkChargedAtPostReview")');
    expect(enPostJob["postJob.m.checkChargedAtPostReview"]).toBe("Check your job. You're charged when you post.");
  });

  it("with the card hold on, the price step, the review step and the Stripe page make ONE promise (audit 11-10 F299)", () => {
    expect(CARD_HOLD_COPY.postPromise).toBe("You're only charged when you hire a Helpr. The money is held until you approve the work.");
    expect(CARD_HOLD_COPY.postPromiseBank).toBe("Pay by card and you're only charged when you hire a Helpr. Pay by bank and it's charged when you post, and a refund is less the processing cost. Either way the money is held until you approve the work.");
    expect(CARD_HOLD_COPY.postPromiseBank.startsWith(CARD_HOLD_COPY.postPromiseChargeBank)).toBe(true);
    expect(enPostJob["postJob.m.postPromiseBank"]).toBe(CARD_HOLD_COPY.postPromiseBank);
    expect(enPostJob["postJob.m.postPromiseChargeBank"]).toBe(CARD_HOLD_COPY.postPromiseChargeBank);
    expect(CARD_HOLD_COPY.postPromise.startsWith(CARD_HOLD_COPY.postPromiseCharge)).toBe(true);
    const review = blankComments(readFileSync("src/pages/post-job/CheckoutStepView.tsx", "utf8"));
    expect(review).toContain('? tr("postJob.m.checkJob", { rest: postPromiseChargeInLang(bankShown) })');
    expect(enPostJob["postJob.m.postPromiseCharge"]).toBe(CARD_HOLD_COPY.postPromiseCharge);
    expect(enPostJob["postJob.m.checkJob"]).toBe("Check your job. {rest}");
    // The Spanish twin is a translation; the English is the shared constant itself (postPromiseInLang).
    expect(enPostJob["postJob.m.postPromise"]).toBe(CARD_HOLD_COPY.postPromise);
    expect(review).not.toMatch(/isn't charged until|A bank payment is charged when you post/);
    const form = blankComments(readFileSync("src/pages/post-job/FormStep.tsx", "utf8"));
    expect(form).not.toMatch(/isn't charged until/);
    // The Stripe page: under the Pay button, the real hold, card and bank told apart.
    expect(CARD_HOLD_COPY.checkout(2500)).toBe("Your card is held for $25, not charged. You're only charged when you hire a Helpr. The money is held until you approve the work.");
    expect(CARD_HOLD_COPY.checkout(2500, 0, true)).toBe("Your card is held for $25, not charged. You're only charged when you hire a Helpr. Paying by bank? It's charged now, your job goes live when it arrives, and a refund is less the processing cost. Either way, the money is held until you approve the work.");
    // JOB-113: one plain sentence each, no colons, and the setup fee's "once" is its own sentence.
    expect(CARD_HOLD_COPY.checkout(4200, 200)).not.toContain(":");
    expect(CARD_HOLD_COPY.held(4200, 200)).not.toContain(":");
    expect(CARD_HOLD_COPY.checkout(4200, 200)).toContain("held for $42, including the one-time $2 setup fee, not charged. You're only charged when you hire a Helpr. The $2 setup fee is charged once per account.");
    const edge = blankComments(readFileSync("supabase/functions/create-payment/index.ts", "utf8"));
    expect(edge).toContain("...(holdPlan ? { custom_text: { submit: { message: CARD_HOLD_COPY.checkout(threeDSCents, owesOnboardingFee ? onboardingFeeCents : 0, bankOffered) } } } : {}),");
    expect(edge).toContain('...(holdPlan ? { submit_type: "book" as const } : {}),');
  });
});
