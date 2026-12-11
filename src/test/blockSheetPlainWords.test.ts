/**
 * Audit #51 (2026-10-21): the block sheet's only commit read "Just Block" (no
 * alternative); its cancellation paragraph was all red; its reason label was
 * uppercase. Now: "Block" ("Block and report" once its Also report box is
 * ticked, Q2682), plain text with only the money amount in rust, and a
 * sentence-case label.
 *
 * @mutate src/components/BlockUserDialog.tsx |               t("msg.blk.block")\n |               t("msg.blk.block") && "Just Block"\n
 * @mutate src/components/BlockUserDialog.tsx | <p className="not-italic font-sans font-semibold text-ds-15 leading-snug text-foreground">\n                    {activeJobCount === 1 | <p className="not-italic font-sans font-semibold text-ds-15 leading-snug" style={{ color: "hsl(var(--burnt-sienna))" }}>\n                    {activeJobCount === 1
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import { enMessages } from "@/lib/i18n/enMessages";

const src = blankComments(readFileSync(join(resolve(__dirname, "..", ".."), "src/components/BlockUserDialog.tsx"), "utf8"));

describe("the block sheet speaks plainly", () => {
  it("no 'Just Block' as the lone commit, sentence case throughout", () => {
    expect(src).not.toMatch(/"Just Block"|"Block and Report"/);
    expect(src).toMatch(/t\("msg\.blk\.block"\)\n/);
    expect(enMessages["msg.blk.block"]).toBe("Block");
  });
  it("only the money is rust", () => {
    expect(src).not.toMatch(/<(li|p)[^>]*burnt-sienna/);
    expect(src).toMatch(/sienna-ink\)\)" \}\}>\$\{formatPriceExact\(estimatedFee\)\}/);
  });
  it("the reason label is not uppercase", () => {
    expect(src).toContain('t("msg.blk.reason")');
    expect(enMessages["msg.blk.reason"]).toBe("Reason (optional, only our team sees it)");
    expect(src).not.toMatch(/uppercase[^"]*">\s*Reason/);
  });
});
