/**
 * F259 (whole-app audit 2026-11-10): the Declutter "How do I sell?" answer said every unsold item's price drops 5%
 * each evening, as if nobody could change it. It then said drops were off until the seller turned them on, which went
 * stale when the owner made drops ON by default (10-30): a member with no saved Declutter settings gets
 * SELLER_DEFAULTS.drops (true, 5% a night; useSellerDefaultsPrefill). Audit S-H1 (11-23) caught that. So Help says
 * drops start on at 5%, and that the seller can pick a bigger step (up to the largest DROP_PCT_CHOICES) or turn them
 * off in Declutter settings. FTUD-85 (owner fix list 12-11): drops start OFF for a new seller again (a plain yes/no on
 * the first listing and Sell several), so Help says they start off and how they work once on.
 *
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | Price drops start off. Turn them on and an unsold item's price drops each evening by 5%, | Price drops start on: an unsold item's price drops each evening by 5%,
 * @mutate src/lib/declutter/sellerDefaults.ts | keepUp: true, drops: false, dropPct: 5, | keepUp: true, drops: true, dropPct: 5,
 */
import { describe, expect, it } from "vitest";
import { FAQ_SECTIONS } from "./helpCenterContent";
import { DEFAULT_DROP_PCT, DROP_PCT_CHOICES } from "@/lib/declutter/priceDrop";
import { SELLER_DEFAULTS } from "@/lib/declutter/sellerDefaults";

const answers = FAQ_SECTIONS.flatMap((s) => s.items.map((i) => ({ q: i.q, a: i.a })));

describe("Help describes Declutter price drops as they start for a new seller", () => {
  it("no answer says drops start on, or promises a fixed drop the seller cannot change", () => {
    expect(answers.length).toBeGreaterThan(20);
    const dropAnswers = answers.filter((x) => /price drops?|drops? \d+%/i.test(x.a));
    expect(dropAnswers.length).toBeGreaterThan(0);
    for (const x of dropAnswers) {
      expect(x.a, x.q).not.toMatch(/drops start on/i);
    }
  });

  it("the sell answer says drops start off, the default step once on, the largest step and how to turn them off", () => {
    // The words hold only while a new seller really starts with drops off (FTUD-85), at the default step once on.
    expect(SELLER_DEFAULTS.drops).toBe(false);
    expect(SELLER_DEFAULTS.dropPct).toBe(DEFAULT_DROP_PCT);
    const sell = answers.find((x) => x.q === "How do I sell?");
    expect(sell).toBeTruthy();
    expect(sell!.a).toContain(`Price drops start off. Turn them on and an unsold item's price drops each evening by ${DEFAULT_DROP_PCT}%`);
    expect(sell!.a).toContain(`(up to ${DROP_PCT_CHOICES[DROP_PCT_CHOICES.length - 1]}%)`);
    expect(sell!.a).toContain("turn drops off again in Declutter settings");
    expect(sell!.a).toContain("never goes below a private lowest price, which starts at half your asking price");
    // FTU-1557: the lowest price is only asked when drops are on (SellDropsCard), so it is not a listing step.
    expect(sell!.a).toContain("1 to 12 photos you took and a price from $1 to $1,000. The listing goes live");
    expect(sell!.a).not.toContain("a private lowest price you'll accept");
    expect(sell!.a).not.toContain("stopping above");
  });
});
