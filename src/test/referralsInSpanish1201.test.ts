/**
 * Audit 12-1 #46 (rest): Referrals was 100% English in Spanish (the $5 rule, "Your referral code", Share/Text/Copy,
 * the tiles, the cash-out card, How it works). Wording only: the $5 amount, the $25 cap, the cash-out call and its
 * biometric gate are unchanged; the Spanish states the same numbers as the English.
 *
 * @mutate src/components/ReferralSection.tsx |           {wordInLang("ref.yourCode", "Your referral code")} |           Your referral code
 * @mutate src/components/ReferralSection.tsx |             wordInLang("ref.step4", "The $5 goes to your bank once you've sold something or been hired"), |             "The $5 goes to your bank once you've sold something or been hired",
 * @mutate src/components/ReferralSection.tsx |         <div className="grid grid-cols-2 gap-2" data-referral-share-row> |         <div className={canSms ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-2"} data-referral-share-row>
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { es } from "@/lib/i18n/es";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";

const money = (s: string) => [...s.matchAll(/\$\d+|\{\w+\}|\b\d+\b/g)].map((m) => m[0]).sort();

describe("audit 12-1 #46: Referrals in Spanish", () => {
  it("every Referrals word has a Spanish twin stating the same amounts and blanks", () => {
    const keys = Object.keys(enAccount).filter((k) => k.startsWith("ref."));
    expect(keys.length).toBeGreaterThan(17);
    for (const k of keys) {
      const en = (enAccount as Record<string, string>)[k];
      const w = (esAccount as Record<string, string>)[k];
      expect((es as Record<string, string>)[k], k).toBe(w);
      expect(w, `${k} still English`).not.toBe(en);
      expect(money(w), k).toEqual(money(en));
    }
  });

  it("the page draws every visible line through the dictionary", () => {
    const s = blankComments(readFileSync(resolve(__dirname, "..", "..", "src/components/ReferralSection.tsx"), "utf8"));
    // FTU-1385 (fix queue 1203): the share row's "Copy" became "Copy link" (ref.copyLink), so ref.copy is no longer drawn.
    // The key stays in the dictionary because the i18n files are append-only.
    // Fix queue 1203 Q3-28 (V-384 FTU-1361 FTU-0685): the cash-out card reads as money to your bank, so "Cash out
    // credits" / "→ Stripe payout account" became ref.cashOutTitle2 / ref.toBank, and the both-finished rule said once
    // became ref.step3b; the old keys stay in the append-only dictionaries, no longer drawn.
    const RETIRED = new Set(["ref.copy", "ref.cashOutTitle", "ref.toStripe", "ref.step3"]);
    for (const k of Object.keys(enAccount).filter((x) => x.startsWith("ref.") && !RETIRED.has(x))) expect(s, k).toContain(`wordInLang("${k}"`);
    expect(s).not.toMatch(/^\s+Your referral code\s*$/m);
    expect(s).not.toMatch(/^\s+"The $5 goes to your bank once you've sold something or been hired",$/m);
  });

  it("review 12-1: the Share/Text/Copy row never squeezes three labels into 71px columns at 320", () => {
    // "Compartir" / "Mensaje" + icon need ~100-125px; three columns at 320 were 71px each (prod-audit sw74/cw71).
    const code = blankComments(readFileSync(resolve(__dirname, "..", "components", "ReferralSection.tsx"), "utf8"));
    const row = code.slice(code.indexOf("data-referral-share-row") - 80, code.indexOf("onClick={copyLink}") + 400);
    expect(row).toContain("data-referral-share-row");
    expect(row).not.toMatch(/grid-cols-3/);
    expect(row).toMatch(/canSms \? "h-11 rounded-full col-span-2"/);
    expect((row.match(/hidden min-\[360px\]:inline-block/g) ?? []).length).toBeGreaterThan(2);
  });
});
