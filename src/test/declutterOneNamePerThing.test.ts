/**
 * FTU-1309 (first-time user audit 12-03): one thing had many names. On Free the giver's Selling row said "Requests (2)"
 * while the item page said "Who asked (2)"; on Wanted a closed post said "No more alerts or answers. The answer you
 * already have..." about what every other Wanted screen calls an offer. Free says "asked", Wanted says "offer".
 *
 * @mutate src/lib/i18n/enDeclutter.ts |   "decl.sl.requests": "Who asked ({n})", |   "decl.sl.requests": "Requests ({n})",
 * @mutate src/lib/i18n/enDeclSell.ts | "Closed. No more alerts or offers. The offer you already have | "Closed. No more alerts or answers. The answer you already have
 *
 * Round 2 (dfix2-b 12-12): the rest of Wanted's closed lines and the "Next: answer the seller's reply" step said
 * reply/answer too; now offer.
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.wv.answerOne": "Answer the seller's offer in Buying" | "dsl.wv.answerOne": "Answer the seller's reply in Buying"
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.wv.closedNone": "Closed. No more alerts or offers for this one." | "dsl.wv.closedNone": "Closed. No more alerts or answers for this one."
 *
 * Last pass (12-21): Free still said "claim" (Cancel claim, Claimed, "The person who claimed it") and the giver's
 * notice said "request". A free item is asked for, then spoken for; nobody "claims" it.
 * @mutate src/lib/i18n/enDeclSellTabs.ts | "dsl.sw.free.cancel": "Cancel this pickup" | "dsl.sw.free.cancel": "Cancel claim"
 * @mutate supabase/migrations/20261221204003_ftu1309_someone_asked_for_your_free_item.sql | 'Someone asked for your free item' | 'New request for your free item'
 * The seller's side of Wanted (I have this, Answered, Answer again, and the two notices about a held one) says offer too.
 * @mutate src/lib/i18n/enDeclSell.ts | "dsl.wr.answerAgain": "Send another offer" | "dsl.wr.answerAgain": "Answer again"
 * @mutate supabase/migrations/20261221204004_ftu1309_wanted_offer_notices.sql | 'Your Wanted offer was sent' | 'Your Wanted answer was sent'
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { enFree } from "@/lib/i18n/enFree";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { enDeclSellTabs } from "@/lib/i18n/enDeclSellTabs";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enDeclOffers } from "@/lib/i18n/enDeclOffers";
import { enDeclPanels } from "@/lib/i18n/enDeclPanels";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

describe("one name per thing on Free and Wanted (FTU-1309)", () => {
  it("the Selling row's free asks read the same as the item page's list", () => {
    expect(enDeclutter["decl.sl.requests"]).toBe(enFree["free.whoAskedN"]);
  });

  it("Wanted's closed and stop lines call a seller's answer an offer", () => {
    const lines = [enDeclSell["dsl.wv.closedOne"], enDeclSell["dsl.wv.stopBody"], enDeclSell["dsl.wv.removeBody"],
      enDeclSell["dsl.wv.closed"], enDeclSell["dsl.wv.closedMany"], enDeclSell["dsl.wv.closedNone"],
      enDeclSell["dsl.wv.answerOne"], enDeclSell["dsl.wv.answerMany"]];
    expect(lines.length).toBeGreaterThan(7);
    for (const l of lines) {
      expect(l).toMatch(/\boffers?\b/);
      expect(l).not.toMatch(/\b(answers|repl(y|ies))\b/i);
      expect(l.replace(/^Answer the /, "")).not.toMatch(/\banswer\b/i);
    }
  });

  it("no Free or Declutter words say claim: an item is asked for, then spoken for", () => {
    const all = Object.entries({ ...enDeclutter, ...enFree, ...enDeclSell, ...enDeclSellTabs, ...enDeclBuy, ...enDeclOffers, ...enDeclPanels });
    expect(all.length).toBeGreaterThan(1000);
    expect(all.filter(([, v]) => /\bclaim/i.test(String(v)))).toEqual([]);
  });

  it("the giver's notice says someone asked, as the item page does", () => {
    const def = effectiveDefs(join(process.cwd(), "supabase", "migrations")).get("declutter_request_free")!;
    expect(def.stmt).toContain("'declutter_offers', 'Someone asked for your free item'");
  });

  it("the seller's side of Wanted says offer: what they send, how it went, and the held-offer notices", () => {
    const seller = Object.entries(enDeclSell).filter(([k]) => /^dsl\.w[hr]\./.test(k));
    expect(seller.length).toBeGreaterThan(30);
    expect(seller.filter(([, v]) => /\banswer/i.test(String(v)))).toEqual([]);
    const def = effectiveDefs(join(process.cwd(), "supabase", "migrations")).get("declutter_wanted_send_pending_answers")!;
    const words = def.stmt.match(/'[^'\n]*Wanted[^'\n]*'/g)!;
    expect(words).toContain("'Your Wanted offer was sent'");
    expect(words.filter((w) => /\banswer/i.test(w))).toEqual([]);
  });
});
