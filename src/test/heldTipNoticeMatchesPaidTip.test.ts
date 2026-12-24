/**
 * JOB-399: a tip held during a payout hold and paid later tells the Helpr with the SAME words and link as the
 * normal paid tip (trg_notify_helper_tip): "<Name> tipped you $X", "All of it is yours, for "<job>".", /tips/<id>.
 * @mutate supabase/functions/_shared/heldTipNotice.ts | title: `${tipperName} tipped you${amt}`, | title: "You received a tip!",
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { keptTipNotice } from "../../supabase/functions/_shared/heldTipNotice";

describe("held tip notice matches the paid tip notice (JOB-399)", () => {
  it("names the amount, the job and opens the tip page", () => {
    expect(keptTipNotice("Sam T.", "tip-1", 15, "Lawn mowing")).toEqual({
      title: "Sam T. tipped you $15.00",
      message: 'All of it is yours, for "Lawn mowing".',
      link: "/tips/tip-1",
    });
  });
  it("falls back like the SQL producer when the job title is missing", () => {
    expect(keptTipNotice("Someone", "t", 7.5, null).message).toBe('All of it is yours, for "your work".');
  });
  it("a tip that waited for their bank says it was sent (JOB-389)", () => {
    expect(keptTipNotice("Sam T.", "tip-1", 15, "Lawn mowing", true)).toEqual({
      title: "Your $15.00 tip from Sam T. was sent",
      message: 'You added your bank, so we sent it. All of it is yours, for "Lawn mowing".',
      link: "/tips/tip-1",
    });
  });
  it("no longer sends the vague 'You received a tip!' to the earnings tab", () => {
    const src = readFileSync("supabase/functions/_shared/heldTipRepay.ts", "utf8");
    expect(src).not.toMatch(/title: "You received a tip!"/);
    expect(src).not.toMatch(/link: "\/profile\?tab=earnings"/);
  });
});
