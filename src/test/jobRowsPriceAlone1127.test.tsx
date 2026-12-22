/**
 * Owner 2026-11-27 (phone screenshots of signed-out Jobs at 390):
 *   1. "Remove after fees from the money part." The Jobs list row's price stands alone ($116, no "after fees" under
 *      it), on every surface that draws that row (JobPrice's chip: Browse, Home's "Jobs near you"; CompactJobCard; the
 *      /browse HTML shell), and on the job's detail, where the same small label sat (JobPrice's pop-up pill, the pop-up
 *      title row's large figure, the job page's HelprPrice). The apply sheet, the chat card, the Applied/Working card,
 *      Search rows and the "Application sent" sentence lost it the same evening (polish audit 11-27 #1; the class guard
 *      is src/test/noAfterFeesAnywhere1127.test.ts).
 *   2. "It's hard to tell the difference between location, category, time, day" ... "keep them ALL ON ONE LINE".
 *      Replaced by the owner 2026-12-21 (Quiet list): one grey line of plain words, "New Iberia · Mon, Nov 29 · 9:00 AM",
 *      a dot between the parts, no icons, no category. The shell draws the same.
 * (Owner 3, Declutter's repeated sign-up line, is held by phoneCompactBrowse1125 and DeclutterBrowse.guest.)
 *
 * @mutate src/components/dashboard/JobPrice.tsx |       {/* Guest/poster surfaces still see | <span data-after-fees="">after fees</span>{/* Guest/poster surfaces still see
 * @mutate src/components/dashboard/helprTakeHome.tsx | </span>}${formatPriceFloor(net)} | </span>}${formatPriceFloor(net)}<span data-after-fees="">after fees</span>
 * @mutate src/pages/jobs/jobPage/JobPageParts.tsx | ${formatPriceFloor(net)}</p> | ${formatPriceFloor(net)}</p><span data-after-fees="">after fees</span>
 * @mutate src/lib/browseShellCards.mjs | ${net}</span></div> | ${net}</span><span data-after-fees="">after fees</span></div>
 * @mutate src/components/dashboard/JobQuietRow.tsx | {" ·"} | {" "}
 * @mutate src/lib/browseShellCards.mjs | '<span aria-hidden="true"> ·</span>' | '<span aria-hidden="true"> </span>'
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "./helpers/blankNonCode";

vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));

import JobCard from "@/components/dashboard/JobCard";
import type { EnrichedJob } from "@/components/dashboard/types";
import { browseShellHtml } from "@/lib/browseShellCards.mjs";

const code = (p: string) => blankComments(readFileSync(p, "utf8"));
const NOW = Date.parse("2026-11-27T18:00:00Z");
const row = {
  title: "Deep clean 2 bedroom house", category: "cleaning", budget: 130, location: "New Iberia, LA", status: "open",
  expires_at: null, boost_expires_at: null, boosted_at: null, created_at: "2026-11-27T12:00:00Z", is_urgent: false,
  urgent_fee: 0, is_group_job: false, helpers_needed: 1, date_needed: "2032-11-29", date_window_end: null,
  start_time: "09:00", is_flexible_schedule: false,
};
const job = { ...row, id: "j1", description: "x", updated_at: row.created_at, photos: [] } as unknown as EnrichedJob;

function card(props: Record<string, unknown> = {}) {
  return render(
    <MemoryRouter>
      <JobCard job={job} variant="guest" effectiveFee={12} onApply={() => {}} onReport={() => {}} onSelect={() => {}} {...props} />
    </MemoryRouter>,
  ).container;
}

describe("1. the Jobs list row and the job's detail show the price alone (owner 2026-11-27)", () => {
  it("a guest row and a member row: the chip is the figure, no \"after fees\"", () => {
    for (const c of [card(), card({ variant: "default", currentUserId: "someone-else" })]) {
      const chip = c.querySelector(".money-chip")!;
      expect(chip).not.toBeNull();
      expect(chip.querySelector("[data-after-fees]")).toBeNull();
      expect((chip.textContent ?? "").trim()).toMatch(/^\$\d+(\.\d\d)?$/);
    }
  });

  it("no list-row or job-detail surface renders the note; the shell draws none", () => {
    for (const f of ["src/components/dashboard/JobPrice.tsx", "src/components/dashboard/CompactJobCard.tsx", "src/pages/jobs/jobPage/JobPageParts.tsx"]) {
      expect(code(f), f).not.toMatch(/<AfterFeesNote\b|after fees/);
    }
    // The pop-up title row's large figure (JobPriceTakeHome bare).
    const take = code("src/components/dashboard/helprTakeHome.tsx");
    const bare = take.slice(take.indexOf("if (bare) {"), take.indexOf("  return (", take.indexOf("if (bare) {") + 20));
    expect(bare.length).toBeGreaterThan(80);
    expect(bare).not.toMatch(/AfterFeesNote|after fees/);
    const shell = browseShellHtml([row], NOW);
    expect(shell).toContain("Deep clean 2 bedroom house");
    expect(shell).not.toMatch(/after fees|data-after-fees/);
  });
});

describe("2. a row's one grey line: town, day, time in plain words with dots between (owner 2026-12-21)", () => {
  const LINE = /^New Iberia · [A-Z][a-z]{2}, Nov 29 · 9:00 AM$/;

  it("the real guest row", () => {
    const meta = card().querySelector("[data-job-row-meta]")!;
    expect(meta.textContent).toMatch(LINE);
    expect(meta.querySelectorAll("svg")).toHaveLength(0);
    expect(card().querySelector(".job-cat-label, .job-meta-row")).toBeNull();
  });

  it("the HTML shell draws the same line", () => {
    const doc = new DOMParser().parseFromString(browseShellHtml([row], NOW), "text/html");
    const meta = doc.querySelector("[data-job-row-meta]")!;
    expect(meta).not.toBeNull();
    expect(meta.textContent).toMatch(LINE);
    expect(doc.querySelectorAll("[data-feed-card] svg")).toHaveLength(0);
    expect(meta.textContent).toBe(card().querySelector("[data-job-row-meta]")!.textContent);
  });
});
