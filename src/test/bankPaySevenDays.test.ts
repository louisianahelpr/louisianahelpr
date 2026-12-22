/**
 * JOB-112 (owner 12-22): "bank payment is offered only when the job is 7 or more days away, and a bank refund is less
 * the processing cost." The shared rule both the payment page (create-payment) and the app's words read.
 *
 * @mutate supabase/functions/_shared/cardHoldPlan.ts | const BANK_PAY_MIN_LEAD_MS = 7 * DAY_MS; | const BANK_PAY_MIN_LEAD_MS = 6 * DAY_MS;
 * @mutate supabase/functions/_shared/cardHoldPlan.ts | const bank = bankPayAllowed(dateNeeded, startTime, nowMs); | const bank = true;
 * @mutate supabase/functions/create-payment/index.ts | ${payInFour ? "4" : ""}${bankOffered ? "-ach" : ""}${holdPlan | ${payInFour ? "4" : ""}${holdPlan
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { jobLocalStartMs } from "../../supabase/functions/_shared/cancellationFee";
import { bankPayAllowed, bankPayShown, methodsForJobDate } from "../../supabase/functions/_shared/cardHoldPlan";
import { JOB_CHECKOUT_PAYMENT_METHOD_TYPES } from "../../supabase/functions/_shared/jobCheckout";
import { jobLocalDateISO } from "./helpers/jobLocalDate";

const DAY = 86_400_000;
const date = jobLocalDateISO(30);
const start = jobLocalStartMs(date, "09:00:00");

describe("bank payment only 7 or more days before the job (JOB-112)", () => {
  it("the boundary is exact, and no date means no bank", () => {
    expect(bankPayAllowed(date, "09:00:00", start - 7 * DAY)).toBe(true);
    expect(bankPayAllowed(date, "09:00:00", start - 7 * DAY + 1)).toBe(false);
    expect(bankPayAllowed(null, null)).toBe(false);
    expect(bankPayAllowed("not a date", null)).toBe(false);
  });
  it("the checkout's list drops only bank", () => {
    expect(methodsForJobDate(JOB_CHECKOUT_PAYMENT_METHOD_TYPES, date, "09:00:00", start - 8 * DAY)).toEqual(["card", "link", "us_bank_account"]);
    expect(methodsForJobDate(JOB_CHECKOUT_PAYMENT_METHOD_TYPES, date, "09:00:00", start - 2 * DAY)).toEqual(["card", "link"]);
  });
  it("the words name bank only where the page has it: never on a far-out saved card", () => {
    const job = { dateNeeded: date, startTime: "09:00:00", category: "yard_work", cardHoldOn: true };
    expect(bankPayShown({ ...job, amountCents: 5000 }, start - 10 * DAY)).toBe(false);
    expect(bankPayShown({ ...job, amountCents: 40000 }, start - 10 * DAY)).toBe(true);
    expect(bankPayShown({ ...job, cardHoldOn: false, amountCents: 5000 }, start - 10 * DAY)).toBe(true);
    expect(bankPayShown({ ...job, amountCents: 40000 }, start - 3 * DAY)).toBe(false);
  });
  it("the escrow key says whether bank was offered, so crossing the 7 days never replays other params", () => {
    const src = readFileSync("supabase/functions/create-payment/index.ts", "utf8");
    expect(src).toContain('${bankOffered ? "-ach" : ""}${holdPlan ? "-h" : ""}${checkoutKeySuffix}');
  });
});
