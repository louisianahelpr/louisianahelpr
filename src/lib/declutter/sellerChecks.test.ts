/**
 * Vinted vs Declutter part 2 #9: the seller card's quiet row of the checks the account really has. Never the ID check.
 *
 * @mutate src/lib/declutter/sellerChecks.ts |   if (c.phone === true) parts.push | if (c.phone !== undefined) parts.push
 * @mutate src/lib/declutter/sellerChecks.ts |   return parts.length > 0 ? parts.join(" · ") : null; |   return parts.join(" · ");
 * @mutate src/components/declutter/DeclutterSellerCard.tsx |   const checksLine = noun === "seller" ? sellerChecksLine(checks.data) : null; |   const checksLine = null as string \| null;
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { sellerChecksLine } from "./sellerChecks";

describe("sellerChecksLine", () => {
  it("lists only the checks that are true", () => {
    expect(sellerChecksLine({ email: true, phone: true })).toBe("Email checked · Phone checked");
    expect(sellerChecksLine({ email: true, phone: false })).toBe("Email checked");
  });
  it("shows nothing when there is no check or no answer", () => {
    expect(sellerChecksLine({ email: false, phone: false })).toBeNull();
    expect(sellerChecksLine(null)).toBeNull();
  });
  it("the seller card draws the row and never reads an ID check", () => {
    const card = blankComments(readFileSync("src/components/declutter/DeclutterSellerCard.tsx", "utf8"));
    expect(card).toMatch(/data-seller-checks=""/);
    expect(card).toMatch(/sellerChecksLine\(checks\.data\)/);
    const lib = blankComments(readFileSync("src/lib/declutter/sellerChecks.ts", "utf8"));
    for (const src of [card, lib]) expect(src).not.toMatch(/is_id_verified|id_verification|identity/i);
  });
});
