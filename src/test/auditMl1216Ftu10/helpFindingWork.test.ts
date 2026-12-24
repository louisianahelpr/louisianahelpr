/**
 * FTU-1534 (first-time user audit 12-3): Help's "Finding Work" now says where jobs are and how to apply, what happens
 * after the hire (the ID check only while that switch is on, then payout setup, pay held until it's done), and that
 * the first payout waits for payout setup. English and Spanish.
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | Your first payout also waits until you add your bank with Stripe. |
 */
import { afterEach, describe, expect, it } from "vitest";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { setHelpIdOn } from "@/pages/info/helpCenter/helpIdViewer";

const work = (sections: typeof FAQ_SECTIONS) => sections.find((s) => s.topic === "Finding Work")!.items;
const answer = (sections: typeof FAQ_SECTIONS, q: string) => work(sections).find((i) => i.q === q)?.a;

afterEach(() => setHelpIdOn(false));

describe("FTU-1534: Finding Work answers a new Helpr's real questions", () => {
  it("how to find and apply", () => {
    expect(answer(FAQ_SECTIONS, "How do I find and apply for jobs?")).toMatch(/Open Jobs[\s\S]*take home[\s\S]*Tap Apply/);
    expect(answer(FAQ_SECTIONS_ES, "¿Cómo encuentro trabajos y me postulo?")).toMatch(/Abra Trabajos[\s\S]*Postularme/);
  });

  it("after the hire: the ID step only while the check is on, then payout setup", () => {
    // Train merge: ftu-03 (FTU-0947) already answers "What happens after I'm hired?"; FTU-1534's duplicate entry was
    // folded into it, so this reads that one answer.
    setHelpIdOn(true);
    expect(answer(FAQ_SECTIONS, "What happens after I'm hired?")).toMatch(/photo ID with Stripe[\s\S]*add your bank/);
    expect(answer(FAQ_SECTIONS_ES, "¿Qué pasa después de que me contratan?")).toMatch(/identificación con foto/);
    setHelpIdOn(false);
    const off = answer(FAQ_SECTIONS, "What happens after I'm hired?") ?? "";
    expect(off).not.toMatch(/\bID\b/);
    expect(off).toMatch(/your pay is held until you do/);
    expect(answer(FAQ_SECTIONS_ES, "¿Qué pasa después de que me contratan?")).not.toMatch(/identificación/);
  });

  it("'When do I get paid?' names the payout-setup gate", () => {
    expect(answer(FAQ_SECTIONS, "When do I get paid?")).toMatch(/first payout also waits until you add your bank with Stripe\.$/);
    expect(answer(FAQ_SECTIONS_ES, "¿Cuándo me pagan?")).toMatch(/primer pago también espera a que agregue su banco con Stripe\.$/);
  });
});
