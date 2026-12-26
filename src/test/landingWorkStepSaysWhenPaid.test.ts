/**
 * FTU-1758 (audit 12-16): the landing's "I want to work" step 3 said nothing about when you're paid or the one-time
 * payout setup, the two things newcomers ask about most. It now says both, with the app's own payout day.
 *
 * @mutate src/components/landing/HowItWorksSection.tsx | desc: "The pay is held before you start. You’re paid 3 days | desc: "The pay is held before you start. You’re paid soon
 * @mutate src/lib/i18n/enLanding.ts | Helprs are paid 3 days after the work is approved. | Helprs are paid once the work is approved.
 * @mutate src/lib/i18n/enDeclVd2.ts | You’re paid about a day after the buyer says they got it, or two days after the handover if they don’t answer. | Your money goes to your bank 24 hours after the handover.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { enLanding } from "@/lib/i18n/enLanding";
import { esLanding } from "@/lib/i18n/esLanding";
import { enDeclVd2 } from "@/lib/i18n/enDeclVd2";
import { esDeclVd2 } from "@/lib/i18n/esDeclVd2";
import { enPublic } from "@/lib/i18n/enPublic";
import { esPublic } from "@/lib/i18n/esPublic";
import { STANDARD_PAYOUT_DAYS_AFTER_APPROVAL } from "../../supabase/functions/_shared/escrowTiming";

describe("FTU-1758: the work side's step 3 says when you're paid and what setup is needed", () => {
  it("names the payout day from the shared rule, and the one-time bank setup", () => {
    const en = enLanding["landing.how.work3Desc"];
    expect(en).toContain(`paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the work is approved`);
    expect(en).toContain("The first time you’re hired, you add your bank");
    expect(esLanding["landing.how.work3Desc"]).toContain(`${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después`);
  });

  it("the section's English fallback is the same words", () => {
    const src = readFileSync("src/components/landing/HowItWorksSection.tsx", "utf8");
    expect(src).toContain(`desc: "${enLanding["landing.how.work3Desc"]}"`);
  });

  // NEW-06, NEW-08 (audit 12-25): the same page said "3 days" and "once the work is approved"; three pages gave a
  // seller three different answers (sellerPayoutRule.ts is the rule: a day after "I got it", two after silence).
  it("every other place says the same: 3 days for a Helpr, one day or two for a seller", () => {
    expect(enLanding["landing.step2Body"]).toContain(`Helprs are paid ${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} days after the work is approved.`);
    expect(esLanding["landing.step2Body"]).toContain(`${STANDARD_PAYOUT_DAYS_AFTER_APPROVAL} días después de que se aprueba`);
    for (const said of [enLanding["landing.step2Body"], enDeclVd2["vd2.hiw.step3"], enPublic["pub.how.declMoney"]]) {
      expect(said).toMatch(/paid about a day after the buyer says they got (it|the item), or two days after the handover if (they don’t|the buyer doesn’t) answer/);
    }
    for (const said of [esLanding["landing.step2Body"], esDeclVd2["vd2.hiw.step3"], esPublic["pub.how.declMoney"]]) {
      expect(said).toMatch(/como un día después de que el comprador dice que (lo )?recibió[^.]*dos días después de la entrega si (el comprador )?no contesta/);
    }
  });
});
