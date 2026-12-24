/**
 * JOB-404: the tipper's tip page named the Helpr twice in one line ("To Lexi L. · <when> · Lexi L. got all of it")
 * and never said what their card was charged. Now: "To Lexi L. · <when>", then "Lexi got all $15.00. Your card was
 * charged $X." from tipChargeBreakdown (the server's own function). No fee words.
 * @mutate src/pages/tips/TipMoment.tsx | Your card was charged ${dollars(tipChargeBreakdown(Math.round(Number(tip.amount) * 100)).chargeCents)}. | ${helprName} got all of it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const src = readFileSync("src/pages/tips/TipMoment.tsx", "utf8");

describe("tipper tip page (JOB-404)", () => {
  it("names the Helpr once on the to-when line", () => {
    expect(src).not.toContain("· ${helprName} got all of it");
  });
  it("says what the card was charged, from tipChargeBreakdown", () => {
    expect(src).toContain("Your card was charged ${dollars(tipChargeBreakdown(");
    expect(src).toContain(".chargeCents)}.");
  });
  it("uses no fee words on the tipper line", () => {
    const line = src.slice(src.indexOf('data-testid="tip-charged"'), src.indexOf("</p>", src.indexOf('data-testid="tip-charged"')));
    expect(line).not.toMatch(/fee|processing/i);
  });
});
