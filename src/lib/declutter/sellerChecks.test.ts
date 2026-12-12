/**
 * Vinted vs Declutter part 2 #9: the seller card's quiet row of the checks the account really has. Never the ID check.
 *
 * @mutate src/lib/declutter/sellerChecks.ts |   if (c.phone === true) parts.push | if (c.phone !== undefined) parts.push
 * @mutate src/lib/declutter/sellerChecks.ts |   return parts.length > 0 ? parts.join(" · ") : null; |   return parts.join(" · ");
 * @mutate src/components/declutter/SellerChecksRow.tsx |   const line = sellerChecksLine(checks.data); |   const line = null as string \| null;
 * @mutate src/components/declutter/DeclutterSellerCard.tsx | {noun === "seller" && <Suspense fallback={null}><SellerChecksRow | {false && <Suspense fallback={null}><SellerChecksRow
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
    // The row is its own lazy chunk (item page budget, Q178): the card draws it for sellers, the row draws the line.
    const card = blankComments(readFileSync("src/components/declutter/DeclutterSellerCard.tsx", "utf8"));
    expect(card).toMatch(/\{noun === "seller" && <Suspense fallback=\{null\}><SellerChecksRow sellerId=\{sellerId\} \/>/);
    const row = blankComments(readFileSync("src/components/declutter/SellerChecksRow.tsx", "utf8"));
    expect(row).toMatch(/data-seller-checks=""/);
    expect(row).toMatch(/const line = sellerChecksLine\(checks\.data\);/);
    const lib = blankComments(readFileSync("src/lib/declutter/sellerChecks.ts", "utf8"));
    for (const src of [card, row, lib]) expect(src).not.toMatch(/is_id_verified|id_verification|identity/i);
  });
});
