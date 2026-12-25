// @mutate supabase/functions/_shared/sponsorSignup.ts |   return days.filter((d) => dayPickClosesUtc(d) <= nowMs); |   return days.filter((d) => dayPickClosesUtc(d) < nowMs - 86_400_000);
// @mutate supabase/functions/_shared/sponsorSignup.ts | day > GIVEAWAY_FIRST_DAY ? giveawayDayClosesUtc(day - 1) : | day > 99 ? giveawayDayClosesUtc(day - 1) :
// @mutate src/components/sponsor/ClaimSection.tsx |           const full = atCap \|\| fullDays.has(d) \|\| closed; |           const full = atCap \|\| fullDays.has(d);
// @mutate src/components/sponsor/ClaimSection.tsx |           const shown = closed ? C.claim.done : full ? C.claim.full : label; |           const shown = full ? C.claim.full : label;
// @mutate supabase/functions/sponsor-25days/index.ts |   if (closed.length > 0) { |   if (closed.length > 999) {
// @mutate src/content/sponsorPage.ts |     deadline: "Late sponsors welcome! Pick any day still to come.", |     deadline: "Sign up by Sunday, Nov 22. Late sponsors welcome!",
/**
 * Audit 12-1 #11 and #12 (the giveaways went live Dec 1):
 *  #11 the brand page no longer asks for a Nov 22 sign-up or promises to confirm days "before December 1";
 *  #12 today and every earlier December day can't be picked on the sign-up calendar (they say "Done"), and the
 *      sponsor-25days function refuses them too, with the same rule (closedGiveawayDays, Louisiana time).
 */
import { freezeSponsorSeason } from "@/test/helpers/sponsorSeason";
import { render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import { sponsorPage } from "@/content/sponsorPage";
import type { SponsorPublicState } from "@/lib/sponsor/types";
import { SPONSOR_EVENT_YEAR, closedGiveawayDays } from "../../supabase/functions/_shared/sponsorSignup";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = path.resolve(__dirname, "../..");
const ALL = Array.from({ length: 25 }, (_, i) => i + 1);
const ST: SponsorPublicState = { on: true, greetingBrand: null, dayCounts: {}, maxPerDay: null, wall: [], testimonials: [], stats: {}, hasFounderPhoto: false };

function renderAt(nowMs: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(nowMs);
  onTestFinished(() => { vi.useRealTimers(); });
  return render(<ClaimSection state={ST} greetingBrand={null} refCode={null} onSubmit={async () => ({ ok: false, kind: "error" })} />);
}
const tile = (d: number) => screen.getByRole("button", { name: new RegExp(`^December ${d},`) }) as HTMLButtonElement;

freezeSponsorSeason();

describe("audit 12-1 #12: past days and today are closed", () => {
  it("today and earlier are closed (Day 1 from Louisiana midnight) and the year matches the page", () => {
    expect(SPONSOR_EVENT_YEAR).toBe(sponsorPage.event.year);
    expect(closedGiveawayDays(ALL, Date.UTC(2026, 11, 1, 5, 59))).toEqual([]); // Nov 30, 11:59 PM in Louisiana
    expect(closedGiveawayDays(ALL, Date.UTC(2026, 11, 1, 6, 0))).toEqual([1]);
    expect(closedGiveawayDays([3, 9, 20], Date.UTC(2026, 11, 9, 18))).toEqual([3, 9]);
    expect(closedGiveawayDays(ALL, Date.UTC(2026, 11, 26, 7))).toHaveLength(25);
  });

  it("FTU-1094: tomorrow closes at 7:00 PM tonight, when its post goes up (Day 1 at midnight)", () => {
    // Dec 3, 6:59 PM in Louisiana: Dec 4 can still be picked. 7:00 PM: Dec 4's post is going up, so it can't.
    expect(closedGiveawayDays([3, 4, 5], Date.UTC(2026, 11, 4, 0, 59))).toEqual([3]);
    expect(closedGiveawayDays([3, 4, 5], Date.UTC(2026, 11, 4, 1, 0))).toEqual([3, 4]);
    // Day 2 follows Day 1's 8 PM close.
    expect(closedGiveawayDays([2], Date.UTC(2026, 11, 2, 1, 59))).toEqual([]);
    expect(closedGiveawayDays([2], Date.UTC(2026, 11, 2, 2, 0))).toEqual([2]);
  });

  it("FTU-1474: a day closes when its post goes up (7 PM the night before), not at midnight", () => {
    // Dec 3, 6:59 PM in Louisiana: Day 4's post is not up yet.
    expect(closedGiveawayDays([4], Date.UTC(2026, 11, 4, 0, 59))).toEqual([]);
    // Dec 3, 7:00 PM: Day 3's entries close and Day 4's post goes up, so Day 4 can no longer be picked.
    expect(closedGiveawayDays([4], Date.UTC(2026, 11, 4, 1, 0))).toEqual([4]);
    // Day 2 opened with the 8 PM post on Dec 1 (Day 1 ran until 8 PM).
    expect(closedGiveawayDays([2], Date.UTC(2026, 11, 2, 1, 59))).toEqual([]);
    expect(closedGiveawayDays([2], Date.UTC(2026, 11, 2, 2, 0))).toEqual([2]);
  });

  it("on Dec 2 the Dec 1 and Dec 2 tiles say Done and can't be picked; Dec 3 still can", () => {
    renderAt(Date.UTC(2026, 11, 2, 18));
    for (const d of [1, 2]) {
      expect(tile(d).disabled, `Dec ${d}`).toBe(true);
      expect(tile(d).textContent).toContain(sponsorPage.claim.done);
    }
    expect(tile(3).disabled).toBe(false);
    expect(tile(3).textContent).not.toContain(sponsorPage.claim.done);
    const closed = ALL.filter((d) => tile(d).disabled);
    expect(closed).toEqual([1, 2]);
  });

  it("before the giveaways start, no tile is Done", () => {
    renderAt(Date.UTC(2026, 10, 28, 18));
    const done = ALL.filter((d) => tile(d).textContent?.includes(sponsorPage.claim.done));
    expect(done).toEqual([]);
    expect(ALL.length).toBeGreaterThan(24);
  });

  it("sponsor-25days refuses a closed day before it saves anything (answered as full)", () => {
    const fn = blankComments(fs.readFileSync(path.join(ROOT, "supabase/functions/sponsor-25days/index.ts"), "utf8"));
    const check = fn.indexOf("closedGiveawayDays(s.days, Date.now())");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(fn.indexOf("sponsor_create_signup"));
    expect(fn.slice(check, check + 400)).toMatch(/if \(closed\.length > 0\) \{[\s\S]*error: 'full', full_days: closed/);
  });
});

describe("audit 12-1 #11: no passed date on the brand page", () => {
  it("the hero, sign-up ask, days notes, thank-you, FAQ and sample caption", () => {
    const lines = [
      sponsorPage.hero.deadline,
      sponsorPage.claim.intro,
      sponsorPage.lineup.daysNote,
      sponsorPage.thankYou.daysNote,
      sponsorPage.preview.caption,
      ...sponsorPage.faq.items.map((i) => i.a),
    ];
    expect(lines.length).toBeGreaterThan(7);
    for (const l of lines) expect(l).not.toMatch(/Nov(ember|\.)? 22|before December 1\b|coming soon/i);
    expect(sponsorPage.hero.deadline).toMatch(/Late sponsors welcome/);
  });
});
