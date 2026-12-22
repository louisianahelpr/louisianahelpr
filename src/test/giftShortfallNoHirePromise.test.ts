/**
 * JOB-099 (audit 12-03, owner 2026-12-22): a gift card smaller than the job. With the card hold on, the rest is held
 * and charged at the hire (create-payment, src/test/edge/giftShortfallHold.test.ts), and Review and the price step say
 * so. With it off, the rest is charged at posting, and neither screen may promise "only charged when you hire".
 *
 * @mutate src/lib/postPromiseInLang.ts |   if (!held) return wordInLang("postJob.m.giftRest", CARD_HOLD_COPY.giftRest); |
 * @mutate src/lib/postPromiseInLang.ts |   if (bank) return wordInLang("postJob.m.giftRestHeldBank", CARD_HOLD_COPY.giftRestHeldBank); |
 * @mutate src/pages/post-job/CheckoutStepView.tsx |             ? form.hasGift\n | ? false\n
 * @mutate src/components/postjob/CheckoutStep.tsx |   const holdSave = cardHoldOn && !isRecurring && !hasGift; |   const holdSave = cardHoldOn && !isRecurring;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { CARD_HOLD_COPY } from "../../supabase/functions/_shared/cardHoldCopy";
import { giftRestInLang } from "@/lib/postPromiseInLang";
import { enPostJob } from "@/lib/i18n/enPostJob";

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

describe("a gift that covers part of a job says when the rest is charged (JOB-099)", () => {
  it("hold off: charged when it posts, never 'when you hire'", () => {
    expect(giftRestInLang(false, true)).toBe(CARD_HOLD_COPY.giftRest);
    expect(CARD_HOLD_COPY.giftRest).toMatch(/charged when you post/);
    expect(CARD_HOLD_COPY.giftRest).not.toMatch(/when you hire/);
  });
  it("hold on: charged at the hire; a bank payment, only when offered, is charged at posting less the processing cost", () => {
    expect(giftRestInLang(true)).toBe(CARD_HOLD_COPY.giftRestHeld);
    expect(CARD_HOLD_COPY.giftRestHeld).toMatch(/only charged for the rest when you hire/);
    expect(CARD_HOLD_COPY.giftRestHeld).not.toMatch(/bank|when you post/);
    expect(giftRestInLang(true, true)).toBe(CARD_HOLD_COPY.giftRestHeldBank);
    expect(CARD_HOLD_COPY.giftRestHeldBank).toMatch(/by bank and it's charged when you post, and a refund is less the processing cost/);
  });
  it("the dictionary says the same words", () => {
    expect(enPostJob["postJob.m.giftRest"]).toBe(CARD_HOLD_COPY.giftRest);
    expect(enPostJob["postJob.m.giftRestHeld"]).toBe(CARD_HOLD_COPY.giftRestHeld);
    expect(enPostJob["postJob.m.giftRestHeldBank"]).toBe(CARD_HOLD_COPY.giftRestHeldBank);
  });
  it("Review picks the gift line before the plain hold promise", () => {
    expect(code("src/pages/post-job/CheckoutStepView.tsx")).toMatch(
      /: form\.totalCharge > 0\s+\? form\.hasGift\s+\? tr\("postJob\.m\.checkJob", \{ rest: giftRestInLang\(cardHoldOn, bankPayAllowed\(form\.dateNeeded, form\.startTime\)\) \}\)\s+: cardHoldOn/,
    );
  });
  it("the price step and the save-card line follow the gift", () => {
    expect(code("src/pages/post-job/FormStep.tsx")).toContain("form.hasGift ? giftRestInLang(form.cardHoldOn === true, bankPayAllowed(form.dateNeeded, form.startTime)) :");
    expect(code("src/components/postjob/CheckoutStep.tsx")).toContain("const holdSave = cardHoldOn && !isRecurring && !hasGift;");
  });
});
