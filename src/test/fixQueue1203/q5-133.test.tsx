/**
 * Fix queue 2026-12-03, Q5-133 (Jobs: review notes, the map, the route skeleton, the job sheet and tracker copy).
 * One test per finding, named with its id; the copy-only findings share one test.
 *
 * @mutate src/components/DashboardRouteSkeleton.tsx |   const [welcome] = useState(readHomeWelcome); |   const [welcome] = useState(() => false);
 * @mutate src/components/dashboard/jobDetailDialog/JobDetailFooter.tsx |           onClick={() => navigate(`/jobs/${encodeURIComponent(job.id)}`)} |           onClick={() => undefined}
 * @mutate src/components/job-card/jobStepMenu.tsx |   if (isValidElement(chip) && isStackedShareChip(chip.props)) { |   if (false) {
 * @mutate src/components/job-card/confirmationOpensClock.ts | time === "12:00 AM" ? | false ?
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => (await import("../helpers/emptySupabaseClient")).emptySupabaseModule());
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));

import DashboardRouteSkeleton from "@/components/DashboardRouteSkeleton";
import { saveHomeWelcome } from "@/pages/home/homeDashboard/reservedHeight";
import { readHomeWelcome } from "@/pages/home/homeDashboard/homeWelcome";
import { JobDetailFooter } from "@/components/dashboard/jobDetailDialog/JobDetailFooter";
import type { EnrichedJob } from "@/components/dashboard/types";
import { MenuAction } from "@/components/job-card/jobStepMenu";
import { ShareJobButton } from "@/components/jobs/ShareJobButton";
import { JOB_ACTION_CHIP_CLASS, jobActionChipStyle } from "@/components/job-card/JobActionRow";
import { ToggleRow } from "@/components/dashboard/filterSheet/FilterSheetRows";
import { BusyAreasMapKey } from "@/components/browseMap/MapLayers";
import { MapEmptyState } from "@/components/browseMap/MapOverlays";
import { confirmOpensWords } from "@/components/job-card/confirmationOpensClock";
import { browseFilteredEmptyCopy } from "@/lib/browseEmptyCopy";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { Rocket } from "lucide-react";

const root = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function job(over: Record<string, unknown> = {}): EnrichedJob {
  return { id: "job-1", title: "Deep clean", budget: 100, customer_id: "poster", helper_id: null, offered_to_helper_id: null, credential_tier: 0, ...over } as unknown as EnrichedJob;
}

describe("Q5-133", () => {
  it("FTU-0092: a new member's cold Home draws the Get started checklist bones, not Next up and Coming up", () => {
    saveHomeWelcome(true);
    expect(readHomeWelcome()).toBe(true);
    const { container, unmount } = render(<MemoryRouter><DashboardRouteSkeleton /></MemoryRouter>);
    expect(container.querySelector('[data-skeleton-part="get-started"]')).not.toBeNull();
    expect(container.querySelector('[data-skeleton-part="next-up"]')).toBeNull();
    expect(container.querySelector('[data-skeleton-part="coming-up"]')).toBeNull();
    unmount();
    saveHomeWelcome(false);
    expect(readHomeWelcome()).toBe(false);
    const again = render(<MemoryRouter><DashboardRouteSkeleton /></MemoryRouter>);
    expect(again.container.querySelector('[data-skeleton-part="next-up"]')).not.toBeNull();
    expect(again.container.querySelector('[data-skeleton-part="get-started"]')).toBeNull();
    // Home writes it once the reads behind `welcome` have answered.
    expect(read("src/pages/home/HomeDashboard.tsx")).toMatch(/if \(welcomeSettled\) saveHomeWelcome\(welcome\);/);
  });

  it("FTU-0372: 'This is your post' and 'Applied' on the sheet are links", () => {
    const navigate = vi.fn();
    render(<JobDetailFooter job={job()} guest={false} onApply={vi.fn()} navigate={navigate} viewerUserId="poster" viewerAppPosition={null} viewerTier={0} onAskQuestion={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "This is your post · Manage it" }));
    expect(navigate).toHaveBeenCalledWith("/jobs/job-1");
    cleanup();
    const nav2 = vi.fn();
    render(<JobDetailFooter job={job()} guest={false} onApply={vi.fn()} navigate={nav2} viewerUserId="helper" viewerAppPosition={0} viewerTier={0} onAskQuestion={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /Applied · View application/ }));
    expect(nav2).toHaveBeenCalledWith("/jobs?tab=working&job=job-1&open=1");
    expect(esJobsHelpr["jh.s.yourPostManage"]).toBeTruthy();
  });

  it("FTU-1727: the More options sheet draws Copy link as an outlined row with the icon inline", () => {
    const chip = <ShareJobButton job={{ id: "job-1", title: "Deep clean", budget: 100, category: "cleaning" }} layout="stack" className={JOB_ACTION_CHIP_CLASS} style={jobActionChipStyle("share")} />;
    const { container } = render(<MenuAction chip={chip} className="w-full" />);
    const btn = container.querySelector("button")!;
    expect(btn.hasAttribute("data-job-action-chip")).toBe(false);
    expect(btn.className).toContain("rounded-full");
    expect(btn.className).not.toContain("flex-col");
    expect(btn.getAttribute("style") ?? "").not.toContain("background");
    // The words sit beside the icon, not in a stacked label span.
    expect(btn.querySelector("span.text-ds-11")).toBeNull();
  });

  it("FTU-0367: the filter sheet's switches use the shared olive, not rust", () => {
    const { container } = render(<ToggleRow icon={Rocket} label="Boosted" checked onChange={() => {}} ariaLabel="Boosted only" />);
    const sw = container.querySelector('[role="switch"]')!;
    expect(sw.className).not.toContain("burnt-sienna");
  });

  it("FTU-0368: the busy-areas key and the filter note share one top-left column, the note first", () => {
    const { container } = render(<BusyAreasMapKey busy clusters={false} />);
    expect(container.querySelector('[data-testid="browse-map-busy-key"]')!.className).not.toMatch(/\babsolute\b/);
    const map = read("src/components/BrowseMap.tsx");
    const col = map.slice(map.indexOf('data-testid="browse-map-top-left"'));
    expect(col.indexOf("<IgnoredFiltersNote")).toBeLessThan(col.indexOf("<BusyAreasMapKey"));
    expect(col.indexOf("<BusyAreasMapKey")).toBeLessThan(col.indexOf("</div>"));
  });

  it("FTU-0554: a midnight opening reads 'at the start of' the day, not 12:00 AM", () => {
    const now = new Date("2026-12-07T15:00:00Z"); // Mon 9 AM Central
    const midnight = new Date("2026-12-10T06:00:00Z").getTime(); // Thu 12:00 AM Central
    expect(confirmOpensWords(midnight, now)).toBe("Confirm opens at the start of Thu.");
    expect(confirmOpensWords(new Date("2026-12-10T15:00:00Z").getTime(), now)).toBe("Confirm opens Thu at 9:00 AM.");
  });

  it("FTU-0375: Urgent comes before Boosted in the filter, and the Boosted pill says what it means", () => {
    const f = read("src/components/dashboard/filterSheet/jobFilterSections.tsx");
    expect(f.indexOf('label={t("jh.f.urgent")}')).toBeGreaterThan(0);
    expect(f.indexOf('label={t("jh.f.urgent")}')).toBeLessThan(f.indexOf('label={t("jh.f.boosted")}'));
    expect(read("src/components/dashboard/jobDetailDialog/JobDetailBadgeRow.tsx")).toContain('title={wordInLang("jh.boostedTitle", "Promoted by the person who posted it")}'); // FTU-0376: Spanish too
  });

  it("FTU-0377: the swipe-to-apply sheet names the job, and its fallback says what happened", () => {
    expect(read("src/pages/home/DashboardDialogs.tsx")).toMatch(/<ApplyConfirmDialog[\s\S]*?showJobTitle[\s\S]*?\/>/);
    expect(read("src/pages/jobs/jobPage/PageApplySheet.tsx")).not.toContain("showJobTitle");
    const body = read("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx");
    expect(body).toContain("{showJobTitle && confirmApplyJob && (");
    expect(body).not.toContain("Are you sure you want to proceed?");
    expect(enJobsHelpr["jh.ap.noDetails"]).toBe("We couldn't load this job's details. You can still apply.");
    expect(esJobsHelpr["jh.ap.noDetails"]).toBeTruthy();
  });

  it("FTU-1587 FTU-0369 FTU-0543 FTU-0342: plain, true words (review notes, map, done check, Working search)", () => {
    const notes = read("fastlane/metadata/review_information/notes.txt");
    expect(notes).toContain('tap your photo at the top right, then tap "Holiday gift guides"');
    expect(notes).not.toContain("open the You tab");
    expect(notes).not.toContain("section switcher");
    expect(read("src/components/BrowseMap.tsx")).toContain('wordInLang("pub.retryBody", "Try again. If it sticks, our end is having a hiccup, not yours.")');
    expect(read("src/components/BrowseMap.tsx")).not.toContain("Tap Try again");
    render(<MapEmptyState filtersActive={false} />);
    expect(screen.getByText("Nothing posted yet.")).toBeTruthy();
    cleanup();
    expect(read("src/components/dashboard/BrowseTasksFeed.tsx")).toContain('"No open jobs right now."');
    const near = browseFilteredEmptyCopy({ searchQuery: "", activeFilterCount: 1, nearbyActive: true, currentMiles: 10, nextMiles: 25 });
    expect(near.body).toBe("Try 25 mi, or show every distance.");
    const done = read("src/components/JobTrackingView.tsx");
    expect(done).toContain('title="Mark it done?"');
    expect(done).toContain("Your pay stays held safely");
    const act = read("src/components/job-card/embeddedActivity.tsx");
    expect(act).toContain("Search jobs you're working on");
    expect(act).not.toMatch(/jobs you're working"/);
  });
});
