/**
 * JOB-099 (audit 12-03): a gift card smaller than the job charges the rest at posting (create-payment's gift-shortfall
 * session has no manual capture), but Review said "you're only charged when you hire a Helpr". Review, the price step
 * and the save-card line now say the true thing over a gift (CARD_HOLD_COPY.giftRest).
 *
 * @mutate src/pages/post-job/CheckoutStepView.tsx |             ? form.hasGift\n | ? false\n
 * @mutate src/components/postjob/CheckoutStep.tsx |   const holdSave = cardHoldOn && !isRecurring && !hasGift; |   const holdSave = cardHoldOn && !isRecurring;
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { CARD_HOLD_COPY } from "../../supabase/functions/_shared/cardHoldCopy";

const code = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

describe("a gift that covers part of a job never promises 'only charged when you hire' (JOB-099)", () => {
  it("the gift line says the rest is charged when it posts", () => {
    expect(CARD_HOLD_COPY.giftRest).toMatch(/charged when you post/);
    expect(CARD_HOLD_COPY.giftRest).not.toMatch(/when you hire/);
  });
  it("Review picks the gift line before the hold promise", () => {
    const src = code("src/pages/post-job/CheckoutStepView.tsx");
    expect(src).toMatch(/: form\.totalCharge > 0\s+\? form\.hasGift\s+\? tr\("postJob\.m\.checkJob", \{ rest: CARD_HOLD_COPY\.giftRest \}\)\s+: cardHoldOn/);
  });
  it("the price step and the save-card line follow the gift", () => {
    expect(code("src/pages/post-job/FormStep.tsx")).toContain("form.hasGift ? CARD_HOLD_COPY.giftRest :");
    expect(code("src/components/postjob/CheckoutStep.tsx")).toContain("const holdSave = cardHoldOn && !isRecurring && !hasGift;");
  });
});
