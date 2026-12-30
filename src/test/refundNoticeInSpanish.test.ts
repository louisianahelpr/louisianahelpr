/**
 * Round 4 gap: the poster's "We refunded $X …" notice had no Spanish. It is put together from optional pieces
 * (_shared/refundNotice.ts refundNoticeCopy), so noticeEs.ts reads it piece by piece. These tests feed it what the real
 * sender writes, for every payment method, every kept part and every caller's own sentence, and check that nothing
 * English is left; an unknown piece keeps the whole notice English, never half of each.
 *
 * @mutate supabase/functions/_shared/noticeEs.ts |   if (refund !== null) return refund; |   if (refund === "") return refund;
 * @mutate supabase/functions/_shared/noticeEs.ts |     if (tail === null) return null; |     if (tail === null) return spanish;
 * @mutate supabase/functions/_shared/noticeEs.ts |     .replace(" ending in ", " que termina en "); |     .replace(" ending with ", " que termina en ");
 * @mutate supabase/functions/_shared/noticeEs.ts |   [/^the Helpr's share you agreed to/, |   [/^the Helpr's portion you agreed to/,
 * @mutate supabase/functions/_shared/noticeEs.ts |   return iso ? `${Number(iso[2])} |   return !iso ? `${Number(d)}
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";
import { refundNoticeCopy } from "../../supabase/functions/_shared/refundNotice";
import { setupFeeKeptReason } from "../../supabase/functions/_shared/posterFees";

type Input = Parameters<typeof refundNoticeCopy>[0];
type Job = Parameters<typeof refundNoticeCopy>[1];
const job = (over: Record<string, unknown> = {}): Job => ({
  id: "j1", customer_id: "u1", title: "Rake leaves", status: "in_progress", cancellation_fee: null,
  customer_fee_amount: null, dispute_status: null, ...over,
}) as Job;
const copy = (over: Record<string, unknown> = {}, j: Job = job()) =>
  refundNoticeCopy({
    key: "refund:re_123", kind: "refund", amountCents: 4187, keptCents: 0, paymentIntentId: "pi_1",
    method: { brand: "visa", last4: "4242", wallet: null, type: "card" }, ...over,
  } as unknown as Input, j);
const es = (over?: Record<string, unknown>, j?: Job) => noticeInSpanish(copy(over, j).message);
/** English words the Spanish must not hold (the job title and an admin's reason are written without them). */
const ENGLISH = /\b(the|your|we|you|was|were|is|for|and|refund|refunded|this|that|back|card|bank|account|ending)\b/i;
/** Every sentence a caller of sendRefundNotice adds (`extra`), with the words its source must still hold. */
const EXTRAS: readonly (readonly [extra: string, file: string, inSource: string])[] = [
  ['The dispute on "Rake leaves" was resolved in your favor. Tap to read our decision.', "create-payment/index.ts", "was resolved in your favor."],
  ['The dispute on "Rake leaves" was resolved in your favor. The Helpr was at fault. The $12.50 your gift card paid is back as a gift you can use on another job. Tap to read our decision.', "create-payment/index.ts", "your gift card paid is back as a gift you can use on another job."],
  ["The Helpr was at fault, so all of your payment for the job comes back to you.", "create-payment/index.ts", "The Helpr was at fault, so all of your payment for the job comes back to you."],
  ["Reason: Zumba llovió.", "create-payment/index.ts", "Reason: "],
  ['The refund you and your Helpr agreed on "Rake leaves" is settled.', "execute-dispute-split/index.ts", "The refund you and your Helpr agreed on "],
  ['The dispute on "Rake leaves" is settled. $5 is also back as a gift you can use on another job. Tap to read our decision.', "execute-dispute-split/index.ts", "is also back as a gift you can use on another job."],
  ["The visit on Fri Dec 25 wasn't booked because the series ended or the date changed hands after it was paid.", "charge-recurring-visits/index.ts", "wasn't booked because the series ended or the date changed hands after it was paid."],
  ["The visit on Fri Dec 25 couldn't be booked, so we refunded what you paid for it.", "charge-recurring-visits/index.ts", "couldn't be booked, so we refunded what you paid for it."],
  ["The visit on Fri Dec 25 wasn't booked because the series ended after it was charged.", "charge-recurring-visits/index.ts", "the series ended"],
  ["The visit on Fri Dec 25 wasn't booked because the date changed hands after it was charged.", "charge-recurring-visits/index.ts", "the date changed hands"],
  ["The visit on 2026-12-25 was already paid, so we refunded the second payment in full.", "stripe-webhook/handlers/settleRecurringVisitCheckout.ts", "was already paid, so we refunded the second payment in full."],
  ["The visit couldn't be booked, so we refunded what you paid for it in full.", "stripe-webhook/handlers/settleRecurringVisitCheckout.ts", "couldn't be booked, so we refunded what you paid for it in full."],
  ['"Rake leaves" was finished by fewer Helprs than you paid for, so for the unfilled spots $40 is being refunded to your card and $12.50 is back on your gift card balance, including that share of the tax.', "process-scheduled-payouts/index.ts", "was finished by fewer Helprs than you paid for, so for the unfilled spots "],
  ['Following the dispute decision on "Rake leaves", $40 is being refunded to your card.', "process-scheduled-payouts/index.ts", "Following the dispute decision on "],
  ["We couldn't book your Helpr, so you got every cent back. Sorry about that!", "void-cancelled-payments/index.ts", "We couldn't book your Helpr, so you got every cent back. Sorry about that!"],
  ["It was left unused on a gift card you bought.", "_shared/departedGiftRefunds.ts", "It was left unused on a gift card you bought."],
  ["This payment for the rest of your custom order was not needed, so all of it comes back.", "_shared/shopBalance.ts", "This payment for the rest of your custom order was not needed, so all of it comes back."],
];

describe("Round 4: the poster's refund notice in Spanish", () => {
  it("reads whole in Spanish: title, amount, job, card and timing", () => {
    expect(noticeInSpanish(copy().title)).toBe("Reembolso hecho: $41.87");
    expect(es()).toBe('Le reembolsamos $41.87 por "Rake leaves" a su Visa que termina en 4242 (referencia del reembolso: re_123). '
      + "Suele aparecer en su estado de cuenta en 5 a 10 días hábiles.");
    expect(es({}, null)).toMatch(/^Le reembolsamos \$41\.87 a su Visa/);
  });

  it("a released hold reads in Spanish too", () => {
    const n = copy({ kind: "release", key: "release:pi_9" });
    expect(noticeInSpanish(n.title)).toBe("Retención liberada: $41.87");
    expect(noticeInSpanish(n.message)).toBe('Liberamos la retención de $41.87 por "Rake leaves" en su Visa que termina en 4242 (referencia: pi_9). '
      + "No se le cobró esa cantidad; su banco suele quitar la retención en 5 a 10 días hábiles.");
  });

  it.each([
    [null, "a su método de pago original ("],
    [{ brand: "visa", last4: "4242", wallet: "apple_pay", type: "card" }, "a Apple Pay (Visa que termina en 4242) ("],
    [{ brand: null, last4: "4242", wallet: null, type: "card" }, "a su tarjeta que termina en 4242 ("],
    [{ brand: null, last4: "4242", wallet: "google_pay", type: "card" }, "a Google Pay (tarjeta que termina en 4242) ("],
    [{ brand: null, last4: "6789", wallet: null, type: "us_bank_account" }, "a su cuenta bancaria que termina en 6789 ("],
    [{ brand: null, last4: null, wallet: null, type: "link" }, "a su cuenta de Link ("],
    [{ brand: null, last4: null, wallet: null, type: "cashapp" }, "a Cash App Pay ("],
  ])("names how it was paid: %j", (method, want) => {
    expect(es({ method })).toContain(want);
  });

  it("names every kept part", () => {
    const cancelled = job({ status: "cancelled", cancellation_fee: 12.5, blockFeeCents: 700, is_group_job: true, onboarding_fee_amount: 2 });
    const all = es({ keptCents: 5000 }, cancelled);
    expect(all).toContain("Este reembolso no incluye $12.50 por el tiempo de su Helpr");
    expect(all).toContain("$7 por los lugares del equipo que cerró poco antes del comienzo");
    expect(all).not.toMatch(ENGLISH);
    for (const share of ["the Helpr's share you agreed to", "the rest of what you paid, the Helpr's pay you agreed to", "the Helpr's share under the dispute decision", null]) {
      const out = es({ keptCents: 900, keptReason: setupFeeKeptReason(share, 200), keptUnnamed: true });
      expect(out, share ?? "setup fee alone").toContain("Este reembolso no incluye ");
      expect(out, share ?? "setup fee alone").toContain("nunca se reembolsa");
      expect(out, share ?? "setup fee alone").not.toMatch(ENGLISH);
    }
    expect(es({ keptCents: 900, metadata: { dispute_id: "d1" } })).toContain("la decisión de la disputa le dio al Helpr.");
    expect(es({ keptCents: 900 })).toContain("Los otros $9 de su pago");
    expect(es({ metadata: { source: "duplicate_funding" } })).toContain("Era un segundo pago");
  });

  it("covers every caller's sentence, so an emptied list cannot pass", () => {
    expect(EXTRAS.length).toBeGreaterThanOrEqual(16);
  });

  it.each(EXTRAS)("a caller's own sentence reads in Spanish: %s", (extra, file, inSource) => {
    // The caller still writes these words; if they change, noticeEs.ts has to follow.
    expect(readFileSync(`supabase/functions/${file}`, "utf8")).toContain(inSource);
    const out = es({ extra });
    expect(out).not.toBe(copy({ extra }).message);
    expect(out).not.toMatch(ENGLISH);
    if (extra.includes("Dec 25") || extra.includes("12-25")) expect(out).toMatch(/25 dic/);
  });

  it("an unknown piece keeps the whole notice English, never half of each", () => {
    const odd = copy({ extra: "Something nobody translated yet." }).message;
    expect(noticeInSpanish(odd)).toBe(odd);
    const oddPart = copy({ keptCents: 900, keptReason: "a brand new kept part" }).message;
    expect(noticeInSpanish(oddPart)).toBe(oddPart);
  });

  it("money and titles that look like replacement patterns are carried over as written", () => {
    expect(es({}, job({ title: "Fix $1 & $& gate" }))).toContain('por "Fix $1 & $& gate" a su Visa');
  });
});
