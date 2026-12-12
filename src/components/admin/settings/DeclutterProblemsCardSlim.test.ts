/**
 * FTUD-210 (12-11): the Problems card was a wall of blocks, long rules and buttons. The evidence (refund
 * request, steps, photos, the other side, the chat) is folded under one "Evidence" line, and the refund rule is a short
 * line per choice. The rendered card is covered by DeclutterProblemsCard.test.tsx (its tests still find every
 * piece inside the fold).
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx |       <details className="rounded-lg border border-border p-2" data-problem-evidence=""> |       <div className="rounded-lg border border-border p-2" data-problem-evidence="">
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";

const card = blankComments(readFileSync("src/components/admin/settings/DeclutterProblemsCard.tsx", "utf8"));

describe("FTUD-210: a slimmer Problems card", () => {
  it("folds the evidence under one line", () => {
    expect(card.length).toBeGreaterThan(5000);
    const open = card.indexOf('<details className="rounded-lg border border-border p-2" data-problem-evidence="">');
    const close = card.indexOf("</details>", open);
    expect(open).toBeGreaterThan(-1);
    const fold = card.slice(open, close);
    for (const part of ["<RefundRequestBlock", "<ProblemCaseView", "<HelprPhoto", "<SidePhoto", "data-admin-other-side", "<ProblemTalk"]) {
      expect(fold, part).toContain(part);
    }
  });

  it("says the refund rule in a short line per choice", () => {
    expect(card).toContain("If you refund. Seller's fault: all of it back, the seller owes the card fee. Buyer's fault: the item price back.");
    expect(card).not.toContain("the seller's fault = the whole payment back");
  });
});
