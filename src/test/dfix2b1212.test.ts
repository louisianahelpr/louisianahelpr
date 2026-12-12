/**
 * Declutter fix round 2 (12-12), lane dfix2-b. One test per finding, each named with its id.
 *
 * DEC-584: a problem on a free claim ($0 order, paid_with 'free') showed "Paid $0.00", the card-fee rules and the
 * "Pay the seller" / "Refund the buyer" buttons. Now it says "Free item", hides the fee rules and the part refund, and
 * the two decisions read "Let the handover stand" / "Cancel the pickup", with a confirm that says no money moves.
 *
 * @mutate src/components/admin/settings/DeclutterProblemsCard.tsx | return d?.total_cents === 0; | return false;
 * @mutate src/components/admin/settings/DeclutterProblemConfirm.tsx | const free = d?.total_cents === 0 && | const free = false &&
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";
import { decisionWords } from "@/components/admin/settings/DeclutterProblemConfirm";
import { isFreeOrder } from "@/components/admin/settings/DeclutterProblemsCard";
import type { AdminProblemDetail } from "@/lib/declutter/handover";

const read = (p: string) => blankComments(readFileSync(resolve(__dirname, "../..", p), "utf8"));

const detail = (total: number) => ({ total_cents: total, items_cents: total, premium_cents: 0, delivery_cents: 0 }) as unknown as AdminProblemDetail;

describe("DEC-584: a problem on a free claim talks about the handover, not money", () => {
  it("a $0 order is a free claim; a paid one is not", () => {
    expect(isFreeOrder(detail(0))).toBe(true);
    expect(isFreeOrder(detail(2500))).toBe(false);
    expect(isFreeOrder(null)).toBe(false);
  });

  it("the confirm says the handover stands or the pickup is cancelled, and that no money moves", () => {
    const stand = decisionWords({ decision: "pay_seller", fault: "none", strike: false, falseReporter: null, partCents: null, detail: detail(0) });
    const cancel = decisionWords({ decision: "refund_buyer", fault: "seller", strike: false, falseReporter: null, partCents: null, detail: detail(0) });
    expect(stand).toContain("The free handover stands.");
    expect(cancel).toContain("The free pickup is cancelled.");
    for (const w of [stand, cancel]) {
      expect(w).toContain("No money moves.");
      expect(w).not.toMatch(/card fee|\$0\.00|moves real money/);
    }
    // A paid order keeps its money words.
    const paid = decisionWords({ decision: "refund_buyer", fault: "seller", strike: false, falseReporter: null, partCents: null, detail: detail(2500) });
    expect(paid).toContain("card fee");
  });

  it("the card swaps the Paid line, fee rules, part refund and button words on a free claim", () => {
    const src = read("src/components/admin/settings/DeclutterProblemsCard.tsx");
    expect(src).toContain('isFreeOrder(d) ? <p className="text-ds-13" data-free-claim="">Free item</p>');
    expect(src).toContain('{!free && <p className="text-ds-11 text-muted-foreground" data-fee-rules="">');
    expect(src).toContain('const canPart = row.detail?.order_status === "handed_over" && !free;');
    expect(src).toContain('{free ? "Let the handover stand" : "Pay the seller"}');
    expect(src).toContain('{free ? "Cancel the pickup" : "Refund the buyer"}');
    expect(src).toContain('"Decided: the free pickup is cancelled."');
    expect(src.match(/\bfree\b/g)?.length ?? 0).toBeGreaterThan(6);
  });
});
