/**
 * Fix queue 1203, packet Q3-44 (Declutter words).
 *  - DEC-075 (+ FTU-0471, FTU-0771, FTU-1051, FTU-1764): the seller-row chat bubble was named "Message the seller" but
 *    it focuses the PUBLIC Questions box. It keeps its icon and behaviour; its name says what it does.
 *  - DEC-052 (+ FTU-0772, FTU-0852): the suggested Facebook group post said "Message me here", and Declutter has no
 *    messages before a sale. It says "Buy it or make an offer here", or "Buy it here" when offers are off.
 *  - FTU-0718: Browse card tags were app jargon ("Helpr delivery", "May drop tonight", "Bundle deal", "Trades OK").
 *
 * Red before (origin/train/ftux-1203 8f979a65f1): every expectation below read the old words.
 *
 * FTU-1650: every team-strike email carried the whole two-ladder STRIKE_RULE. It now states only the next step on the
 * team ladder (teamStrikeNextStep). Red before (origin/train/ftux-1203 11a3cff0ee): strikeRule.ts had no next-step
 * helper and admin-user-actions put STRIKE_RULE in every email callout.
 *
 * @mutate supabase/functions/_shared/strikeRule.ts |   if (strikesSoFar === 1) return 'Your next strike from our team is a final warning.' |   if (strikesSoFar === 1) return STRIKE_RULE
 * @mutate src/lib/declutter/listingShare.ts |   return t(it.accepts_offers === false ? "decl.share.postPaidNoOffers" : "decl.share.postPaid", { what, |   return t("decl.share.postPaid", { what,
 */
import { describe, expect, it } from "vitest";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enQuestions } from "@/lib/i18n/enQuestions";
import { esQuestions } from "@/lib/i18n/esQuestions";
import { groupPostText } from "@/lib/declutter/listingShare";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "../helpers/blankNonCode";
import { STRIKE_RULE, teamStrikeNextStep, strikePushBody, asSentence } from "../../../supabase/functions/_shared/strikeRule";

const URL = "https://louisianahelpr.com/declutter/item/abc";
const ITEM = { title: "Oak rocking chair", current_price_cents: 8500, area_label: "Delcambre" };

describe("Q3-44 Declutter words", () => {
  it("DEC-075 FTU-0471 FTU-0771 FTU-1051 FTU-1764: the ask button says it asks a question, in English and Spanish", () => {
    expect(enDeclutter["decl.item.messageSeller"]).toBe("Ask the seller a question");
    expect(esDeclutter["decl.item.messageSeller"]).toBe("Hacer una pregunta al vendedor");
    // The visible word beside the question bubble (render proof: declutterItemPage.test.tsx "owner pick 1").
    expect(enDeclutter["decl.item.askShort"]).toBe("Ask");
    expect(esDeclutter["decl.item.askShort"]).toBe("Preguntar");
  });

  it("FTU-0471 FTU-0771 FTU-1051 FTU-1764: the line by the Ask box says questions are public and private messages open after buying", () => {
    // FTUD-161: the public part moved above the box (dq.public); the line below keeps the contact and after-you-buy parts.
    expect(enQuestions["dq.public"]).toBe("Public: everyone sees your question and the answer.");
    expect(esQuestions["dq.public"]).toBe("Pública: todos ven su pregunta y la respuesta.");
    expect(enQuestions["dq.rules"]).toBe("Contact info is not allowed. After you buy, you can message the seller privately.");
    expect(esQuestions["dq.rules"]).toBe("No se permiten datos de contacto. Después de comprar, puede enviarle un mensaje privado al vendedor.");
    expect(enQuestions["dq.rules"]).not.toMatch(/\u2014/);
  });

  it("DEC-052 FTU-0772 FTU-0852: the group post never promises messages; offers off says Buy it here", () => {
    const paid = groupPostText(ITEM, URL);
    expect(paid).toMatch(/^Selling my Oak rocking chair for \$[\d.]+ in Delcambre\. Buy it or make an offer here: /);
    expect(paid.endsWith(URL)).toBe(true);
    expect(paid).not.toMatch(/Message me/i);
    const noOffers = groupPostText({ ...ITEM, accepts_offers: false }, URL);
    expect(noOffers).toMatch(/\. Buy it here: /);
    expect(noOffers).not.toMatch(/offer/i);
    // Absent or true: offers are on (the item read's default).
    expect(groupPostText({ ...ITEM, accepts_offers: true }, URL)).toBe(paid);
    expect(esDeclutter["decl.share.postPaid"]).toBe("Vendo mi {what} por {price}{where}. Cómprelo o haga una oferta aquí: {url}");
    expect(esDeclutter["decl.share.postPaidNoOffers"]).toBe("Vendo mi {what} por {price}{where}. Cómprelo aquí: {url}");
    expect(enDeclutter["decl.share.postPaidNoOffers"]).toBe("Selling my {what} for {price}{where}. Buy it here: {url}");
  });

  it("FTU-0718: the card tags say what they mean, short enough for a photo tag, in English and Spanish", () => {
    expect(enDeclutter["decl.card.delivery"]).toBe("Can be delivered");
    expect(enDeclutter["decl.card.drop"]).toBe("Price may drop");
    expect(enDeclutter["decl.card.bundle"]).toBe("Bundle discount");
    expect(enDeclutter["decl.card.trades"]).toBe("Open to trades");
    expect(esDeclutter["decl.card.delivery"]).toBe("Se puede entregar");
    expect(esDeclutter["decl.card.drop"]).toBe("El precio puede bajar");
    expect(esDeclutter["decl.card.bundle"]).toBe("Descuento por lote");
    for (const k of ["decl.card.delivery", "decl.card.drop", "decl.card.bundle", "decl.card.trades"] as const) {
      expect(enDeclutter[k].length, k).toBeLessThanOrEqual(18);
      expect(enDeclutter[k], k).not.toMatch(/Helpr|tonight/);
    }
  });
});

describe("Q3-44 strike emails (FTU-1650)", () => {
  it("FTU-1650: the next-step line matches the team ladder the code enforces (1st warning, 2nd final, 3rd and on 7 days)", () => {
    // The same numbers STRIKE_RULE states for the team ladder.
    expect(STRIKE_RULE).toContain("the 1st is a warning, the 2nd is a final warning, and the 3rd suspends your account for 7 days");
    expect(teamStrikeNextStep(0)).toBe("If our team adds a strike, the 1st is a warning.");
    expect(teamStrikeNextStep(1)).toBe("Your next strike from our team is a final warning.");
    expect(teamStrikeNextStep(2)).toBe("One more strike from our team pauses your account for 7 days.");
    expect(teamStrikeNextStep(3)).toBe("Each strike from our team from now on pauses your account for 7 days.");
    expect(teamStrikeNextStep(5)).toBe(teamStrikeNextStep(3));
    for (const n of [0, 1, 2, 3]) {
      expect(teamStrikeNextStep(n)).not.toMatch(/Automatic flags|\u2014/);
      expect(teamStrikeNextStep(n).length).toBeLessThan(80);
    }
    expect(strikePushBody("Spam", 1)).toBe("Spam. This is strike 1 of 3. Tap to see what happens next.");
    expect(asSentence(" Late again! ")).toBe("Late again!");
  });

  it("FTU-1650: no team strike email or push carries the two-ladder paragraph; each email callout names the next step", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../../supabase/functions/admin-user-actions/index.ts"), "utf8"));
    const block = src.slice(src.indexOf("action === 'formal_warning'"), src.indexOf("// ---- Ban review"));
    expect(block.length).toBeGreaterThan(4000);
    expect(block).not.toContain("STRIKE_RULE");
    // No-strike warning, strike 1, strike 2, strike 3+.
    expect(block.match(/teamStrikeNextStep\(/g) ?? []).toHaveLength(4);
    expect(block).toContain("teamStrikeNextStep(priorStrikes || 0)");
    expect(block).toContain("teamStrikeNextStep(1)");
    expect(block).toContain("teamStrikeNextStep(2)");
    expect(block).toContain("teamStrikeNextStep(strikeNumber)");
    expect(block).toContain("link: STRIKE_PUSH_LINK");
  });
});
