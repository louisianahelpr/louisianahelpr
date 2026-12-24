/**
 * Help center answers (first-time audit 12-03):
 *   FTU-0933: a poster learns to confirm the Helpr's arrival (unless the location already did, arrivalGate.ts).
 *   FTU-0942: the fees answer and "I was charged too much" mention an optional job boost and that its price shows first.
 *   FTU-0947: a new Helpr learns what happens after the hire (address, ID and payout setup, arrival confirmation).
 *   FTU-0949: a no-show refund is full, every cent (posterCancelSplit.ts noShowFullRefund), in both no-show answers.
 * Spanish twins carry the same answers.
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | repairing a movable item, like an appliance | auto and appliance repair, like an appliance
 */
import { describe, expect, it } from "vitest";
import { COMMON_PROBLEMS, FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { COMMON_PROBLEMS_ES, FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";

const item = (sections: typeof FAQ_SECTIONS, topic: string, q: string) =>
  sections.find((s) => s.topic === topic)?.items.find((i) => i.q === q);

describe("Help center answers for a first-timer", () => {
  it("FTU-0933: Posting a Job says to tap Confirm they've arrived", () => {
    const a = item(FAQ_SECTIONS, "Posting a Job", "What do I do when my Helpr arrives?")?.a;
    expect(a).toMatch(/tap Confirm they've arrived/);
    expect(a).toMatch(/can't start working until/);
    expect(item(FAQ_SECTIONS_ES, "Posting a Job", "¿Qué hago cuando llega mi Helpr?")?.a).toMatch(/Confirmar que llegó/);
  });

  it("FTU-0942: the fees answer and the charged-too-much steps name the boost", () => {
    expect(item(FAQ_SECTIONS, "Payments & how your money is held", "What does Louisiana Helpr charge?")?.a).toMatch(/boost a job/);
    expect(COMMON_PROBLEMS.find((p) => p.id === "charged-too-much")?.steps[0]).toMatch(/boost/);
    expect(COMMON_PROBLEMS_ES.find((p) => p.id === "charged-too-much")?.steps[0]).toMatch(/destacar/);
  });

  it("FTU-0947: Finding Work says what happens after the hire", () => {
    const a = item(FAQ_SECTIONS, "Finding Work", "What happens after I'm hired?")?.a ?? "";
    expect(a).toMatch(/street address/);
    expect(a).toMatch(/add your bank with Stripe/);
    expect(a).toMatch(/pay is held until you do/);
    expect(a).toMatch(/Confirm they've arrived/);
    expect(item(FAQ_SECTIONS_ES, "Finding Work", "¿Qué pasa después de que me contratan?")?.a).toMatch(/Stripe/);
  });

  it("FTU-0949: a no-show refund is said to be full, every cent", () => {
    expect(item(FAQ_SECTIONS, "Posting a Job", "What if my Helpr doesn't show up?")?.a).toMatch(/full refund, every cent you paid/);
    expect(COMMON_PROBLEMS.flatMap((p) => p.steps).some((s) => /cancelled and you get a full refund, every cent you paid/.test(s))).toBe(true);
    expect(JSON.stringify([FAQ_SECTIONS, COMMON_PROBLEMS])).not.toMatch(/cancelled and refunded/);
  });

  it("no em dash in the new answers", () => {
    for (const a of [
      item(FAQ_SECTIONS, "Posting a Job", "What do I do when my Helpr arrives?")?.a,
      item(FAQ_SECTIONS, "Finding Work", "What happens after I'm hired?")?.a,
    ]) expect(a).not.toMatch(/—/);
  });
});

describe("FTU-0943: the Help fees answer lists every taxed kind of job", () => {
  it("names item repair and fabric/clothes cleaning and alterations, not only auto and appliance repair", () => {
    const a = item(FAQ_SECTIONS, "Payments & how your money is held", "What does Louisiana Helpr charge?")?.a ?? "";
    expect(a).toMatch(/repairing a movable item/);
    expect(a).toMatch(/cleaning or altering carpets, rugs, upholstery or clothes/);
    expect(a).not.toMatch(/\(auto and appliance repair\)/);
  });
});
