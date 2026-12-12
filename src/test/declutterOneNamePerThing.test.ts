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
 */
import { describe, expect, it } from "vitest";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { enFree } from "@/lib/i18n/enFree";
import { enDeclSell } from "@/lib/i18n/enDeclSell";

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
});
