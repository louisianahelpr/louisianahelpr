/**
 * Fix queue 1203, packet Q3-32 (Jobs: BrowseTasksFeed, DisputeDialog, CancellationDialog and neighbours).
 *
 * FTU-0389 and FTU-0391 are not tested here: the train's Q4-73 (JOB-469, JOB-467) titles the dispute form after the
 * chip that opened it and names one decider, "our team" (the 11-09 F193 rule), so this branch leaves that copy alone.
 *
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx | "You get an offer to accept in Jobs > Working, and you can message them. Once you accept, you get the street address. | "You get an offer to accept in Jobs > Working. Once you accept, you get the street address and can message them.
 * @mutate src/hooks/useProfileFallbackLocation.ts |   const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? profileLoc ?? null; |   const fallbackLoc = filterLoc ?? getCachedUserLocation() ?? null;
 * @mutate src/pages/home/DashboardDialogs.tsx |   const browseLoc = resolveBrowseLoc(userLoc, profileLoc); |   const browseLoc = resolveBrowseLoc(userLoc, null);
 * @mutate src/components/job-card/JobHelprsChip.tsx |       {perPerson && (helpersNeeded ?? 0) > 1 && ( |       {false && (
 * @mutate src/components/job-card/JobHelprsChip.tsx |       {perPerson && (helpersNeeded ?? 0) > 1 && ( |       {perPerson && (
 * @mutate src/components/dashboard/jobDetailDialog/JobStatTiles.tsx | sub: perPerson ? wordInLang("jh.pay.perPerson", "pay is per person") : null, | sub: wordInLang("jh.pay.perPerson", "pay is per person"),
 * @mutate src/components/dashboard/JobDetailDialog.tsx | perPerson={!(viewerUserId && viewerUserId === job.customer_id)} | perPerson
 * @mutate src/components/dashboard/JobCard.tsx | spotsOpen={job.crew_spots_open} perPerson={!showBudget} | spotsOpen={job.crew_spots_open}
 * @mutate src/components/job-card/JobHelprsChip.tsx | data-crew-pay-each="" aria-hidden="true" className="font-sans sm:hidden" | data-crew-pay-each="" aria-hidden="true" className="font-sans sr-only sm:hidden"
 * @mutate src/components/job-card/JobHelprsChip.tsx | className="font-sans sr-only sm:not-sr-only" | className="font-sans sr-only [@media(min-width:400px)]:not-sr-only"
 * @mutate src/pages/jobs/jobPage/jobFacts.tsx | return series ? `${series} · ${wordInLang("jh.pay.perVisit", "pay is per visit")}` : null; | return series;
 */
import { readFileSync } from "node:fs";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let webDesktop = false;
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => webDesktop }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeDollars: () => 0, useJobTakeHomeFeeDollars: () => 0, useFirstPayoutFeeCents: () => 0 }));
vi.mock("@/hooks/useMapKitJs", () => ({ useMapKitJs: () => "idle" }));
vi.mock("@/lib/haptics", () => ({ hapticLight: vi.fn() }));
// FTU-0360 review: the real job sheet, with the viewer it reads switchable per render.
// Its private-notes block reads the network; it has its own tests and holds no pay words.
vi.mock("@/components/job-card/JobNotes", () => ({ JobDetailNotes: () => null }));
const sheetViewer = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/components/dashboard/jobDetailDialog/useJobDetailData", () => ({
  useJobDetailData: () => ({
    descExpanded: false, setDescExpanded: () => {}, lightboxIndex: null, setLightboxIndex: () => {}, gridOpenNonce: 0,
    setGridOpenNonce: () => {}, viewerAppPosition: null, viewerApp: null, viewerUserId: sheetViewer.id, repeatJobs: [], viewerTier: 0,
    distMilesForDriving: null, drivingLabel: null,
  }),
}));
// The job sheet is a lazy chunk; stand it in with a probe that records the position it is handed (FTU-0355).
const sheetProps: Array<{ userLat: number | null; userLng: number | null }> = [];
vi.mock("@/pages/home/dashboardLazyParts", () => ({
  JobDetailDialog: (p: { userLat: number | null; userLng: number | null }) => {
    sheetProps.push({ userLat: p.userLat, userLng: p.userLng });
    return <div data-sheet-probe="" />;
  },
  ApplyBody: () => null,
  ApplyConfirmDialog: () => null,
  ApplicationSentDialog: () => null,
  BirthdayPopup: () => null,
  QuickApplyHandler: () => null,
  ReportDialog: () => null,
}));
import { BrowseIntroStrip } from "@/components/dashboard/BrowseIntroStrip";
import { resolveBrowseLoc, useProfileFallbackLocation } from "@/hooks/useProfileFallbackLocation";
import { DashboardDetailSheet } from "@/pages/home/DashboardDialogs";
import { JobHelprsChip } from "@/components/job-card/JobHelprsChip";
import JobCard from "@/components/dashboard/JobCard";
import RealJobDetailDialog from "@/components/dashboard/JobDetailDialog";
import type { EnrichedJob } from "@/components/dashboard/types";
import { seriesVisitsLine } from "@/pages/jobs/jobPage/jobFacts";
import { BrowseFiltersButton, BrowseTasksActions } from "@/components/dashboard/browseTasksToolbar/BrowseTasksActions";
import { MapToggleButton } from "@/components/dashboard/browseTasksToolbar/MapToggleButton";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";

const src = (p: string) => readFileSync(p, "utf8");
const code = (p: string) => blankComments(src(p));

beforeEach(() => {
  localStorage.clear();
  webDesktop = false;
});
afterEach(() => cleanup());

describe("Q3-32", () => {
  it("V-099 FTU-0349: Browse says what the page is for and how applying works, until hidden (per account)", () => {
    const { unmount } = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(screen.getByText("Get paid for odd jobs near you, or hire a local hand for yours.")).toBeTruthy();
    expect(screen.getByText(/^Apply free\. If you're picked, you accept the offer, do the job, and get paid 3 days after the job is approved\.$/)).toBeTruthy();
    // Q3-32 review 12-9: the link opens the Finding Work topic (applying), not Getting Started at the top of /help.
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/help#faq-finding-work");
    expect(screen.getByRole("button", { name: "Post a job" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide this" }));
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    expect(localStorage.getItem("lh.browseIntroHidden.u1")).toBe("1");
    unmount();
    const again = render(<MemoryRouter><BrowseIntroStrip userId="u1" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).toBeNull();
    again.unmount();
    render(<MemoryRouter><BrowseIntroStrip userId="u2" /></MemoryRouter>);
    expect(document.querySelector("[data-browse-intro]")).not.toBeNull();
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("{!showFullSkeleton && <BrowseIntroStrip userId={user?.id} />}");
  });

  it("FTU-0350 FTU-1744: 'Application sent' says being picked is an offer to accept, then the day-before confirm", () => {
    const sent = code("src/components/dashboard/ApplicationSentDialog.tsx");
    // Q3-32 review 12-9: Message opens with the offer, BEFORE accepting (docs/JOB-LIFECYCLE.md rows 3 and 79-80);
    // only the street address waits for the accept.
    const picked = "You get an offer to accept in Jobs > Working, and you can message them. Once you accept, you get the street address. Then confirm you'll be there when we ask, the day before.";
    expect(sent).toContain(`wordInLang("jh.q332.pickedDetail", "${picked}")`);
    expect(enJobsHelpr["jh.q332.pickedDetail"]).toBe(picked);
    expect(sent).not.toMatch(/accept, you get the street address and can message/);
    expect(sent).not.toContain("Jobs, Working");
    // FTU-0350: the forewarning is about payouts only; the ID check is explained at accept (acceptPendingCopy).
    expect(sent).not.toMatch(/ID check|check your ID/);
  });

  it("FTU-0355: Browse falls back to the account's own location (no device prompt) so cards can show ~miles", async () => {
    const { result } = renderHook(() => useProfileFallbackLocation({ latitude: "30.4515", longitude: "-91.1871", zip_code: null, parish: null }));
    await waitFor(() => expect(result.current).toEqual({ lat: 30.4515, lng: -91.1871 }));
    const guest = renderHook(() => useProfileFallbackLocation(null));
    expect(guest.result.current).toBeNull();
    // One position, resolved once in Dashboard, handed to both the feed cards and the job sheet.
    const dash = code("src/pages/home/Dashboard.tsx");
    expect(dash).toContain("const profileLoc = useProfileFallbackLocation(profile);");
    expect(dash).toContain("profileLoc={profileLoc}\n");
    expect(dash).toContain("userLoc={filters.userLoc} profileLoc={profileLoc} userId={user?.id}");
    expect(code("src/components/dashboard/BrowseTasksFeed.tsx")).toContain("const fallbackLoc = resolveBrowseLoc(filters.userLoc, profileLoc);");
    // The Distance chip's fix still wins over the account's place.
    expect(resolveBrowseLoc({ status: "ready", lat: 29.95, lng: -90.07, source: "device", approximate: false }, { lat: 30.45, lng: -91.19 }))
      .toEqual({ lat: 29.95, lng: -90.07 });
    expect(resolveBrowseLoc({ status: "idle" }, { lat: 30.45, lng: -91.19 })).toEqual({ lat: 30.45, lng: -91.19 });
    expect(resolveBrowseLoc({ status: "idle" }, null)).toBeNull();
  });

  it("FTU-0355: the job sheet gets the same profile-only position the card used, so its Where tile shows the miles too", async () => {
    sheetProps.length = 0;
    const job = { id: "j1", customer_id: "poster-1", title: "Rake leaves" } as unknown as EnrichedJob;
    const noop = vi.fn();
    render(
      <DashboardDetailSheet
        detailJob={job} effectiveFee={10} allJobs={[job]} savedJobIds={new Set()} handleToggleSave={noop as never}
        userLoc={{ status: "idle" }} profileLoc={{ lat: 30.4515, lng: -91.1871 }} userId="viewer-1"
        setConfirmApplyJobId={noop as never} closeDetailJob={noop as never} handleApplyRequest={noop as never}
        handleApplyConfirm={noop as never} setReportJobId={noop as never} openDetailJob={noop as never}
        applyFieldProps={{} as never}
      />,
    );
    await waitFor(() => expect(document.querySelector("[data-sheet-probe]")).not.toBeNull());
    expect(sheetProps.at(-1)).toEqual({ userLat: 30.4515, userLng: -91.1871 });
  });

  it("FTU-0360: repeating and crew jobs say what the pay figure is per", () => {
    expect(seriesVisitsLine({ date_needed: "2037-12-07", recurrence_interval: "weekly", recurrence_days: [1], recurrence_weeks: 4 } as Parameters<typeof seriesVisitsLine>[0]))
      .toMatch(/ · pay is per visit$/);
    expect(seriesVisitsLine({ date_needed: "2037-12-07" } as Parameters<typeof seriesVisitsLine>[0])).toBeNull();
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain('<FactRow label="Visits" data-job-series="">{seriesVisitsLine(job)}</FactRow>');
    expect(code("src/components/dashboard/JobDetailDialog.tsx")).toContain('wordInLang("jh.pay.perVisit", "pay is per visit")');
    expect(code("src/components/dashboard/jobDetailDialog/JobStatTiles.tsx")).toContain('sub: perPerson ? wordInLang("jh.pay.perPerson", "pay is per person") : null,');
  });

  it("FTU-0360 review: the poster's own crew sheet shows the whole budget, so no \"pay is per person\"; a Helpr's sheet says it", async () => {
    const crew = {
      id: "crew-2", title: "Move a couch", description: "", category: "moving_errands", budget: 180, location: "Lafayette, LA",
      parish: "Lafayette", date_needed: "2037-12-07", start_time: null, created_at: new Date().toISOString(), status: "open",
      expires_at: null, customer_id: "poster-1", is_urgent: false, urgent_fee: 0, is_group_job: true, helpers_needed: 4, is_recurring: false, photos: [],
    } as unknown as EnrichedJob;
    const sheet = (viewer: string | null) => {
      sheetViewer.id = viewer;
      return render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter><RealJobDetailDialog {...({
            job: crew, effectiveFee: 10, allJobs: [crew], isSaved: false, onToggleSave: () => {}, userLat: null, userLng: null,
            onClose: () => {}, onApply: () => {}, onReport: () => {}, onSelect: () => {}, guest: viewer == null,
          } as unknown as ComponentProps<typeof RealJobDetailDialog>)} /></MemoryRouter>
        </QueryClientProvider>,
      );
    };
    const own = sheet("poster-1");
    await waitFor(() => expect(own.container.ownerDocument.body.textContent).toContain("4 Helprs"));
    expect(own.container.ownerDocument.body.textContent).not.toContain("pay is per person");
    own.unmount();
    const helpr = sheet("helpr-1");
    await waitFor(() => expect(helpr.container.ownerDocument.body.textContent).toContain("4 Helprs"));
    expect(helpr.container.ownerDocument.body.textContent).toContain("pay is per person");
    helpr.unmount();
    // A guest sees one Helpr's share too (JobDetailTitleRow's showBudget needs a signed-in poster).
    const guest = sheet(null);
    await waitFor(() => expect(guest.container.ownerDocument.body.textContent).toContain("pay is per person"));
    guest.unmount();
  });

  it("FTU-0360 review: the card chip's unit follows the crew's real size, not the floored count", () => {
    // An older group row with a null size: JobPrice shows the whole figure (it divides by 1), so no per-person unit.
    const legacy = render(<JobHelprsChip helpersNeeded={null} perPerson />);
    expect(legacy.container.querySelector("[data-crew-pay-per-person]")).toBeNull();
    legacy.unmount();
    // A re-listed crew of 3 with 1 spot open still shows one person's share, so the unit stays.
    const relisted = render(<JobHelprsChip helpersNeeded={3} spotsOpen={1} perPerson />);
    expect(relisted.container.textContent).toContain("1 spot open");
    expect(relisted.container.querySelector("[data-crew-pay-per-person]")?.textContent).toBe(" · pay is per person");
    relisted.unmount();
  });

  it("FTU-0360: a crew card on Browse says its figure is per person; a one-person card and the poster's own budget do not", () => {
    const crew = {
      id: "crew-1", title: "Move a couch", description: "", category: "moving_errands", budget: 90, location: "Lafayette, LA",
      parish: "Lafayette", date_needed: "2037-12-07", start_time: null, created_at: new Date().toISOString(),
      expires_at: null, customer_id: "poster-1", is_urgent: false, urgent_fee: 0, is_group_job: true, helpers_needed: 3, is_recurring: false,
    } as unknown as EnrichedJob;
    const card = (job: EnrichedJob, viewer = "viewer-1") => render(
      <MemoryRouter><JobCard job={job} effectiveFee={10} onApply={vi.fn()} onReport={vi.fn()} currentUserId={viewer} userLat={null} userLng={null} /></MemoryRouter>,
    );
    const a = card(crew);
    const note = a.container.querySelector("[data-crew-pay-per-person]");
    expect(note?.textContent).toBe(" · pay is per person");
    // Q3-32 review: below sm (375, 414 and 430 phones) the full words are sr-only, so a short unit must be VISIBLE there:
    // no sr-only and no hidden on its base class, only hidden from sm (640px) up where the full words take over.
    // 12-9: not from 400px, where a crew card that repeats has no room for ~110px more beside the city and time.
    const each = a.container.querySelector("[data-crew-pay-each]");
    expect(each?.textContent).toBe(" · each");
    const eachClasses = (each?.getAttribute("class") ?? "").split(/\s+/);
    expect(eachClasses).not.toContain("sr-only");
    expect(eachClasses).not.toContain("hidden");
    expect(eachClasses).toContain("sm:hidden");
    expect(eachClasses.join(" ")).not.toContain("400px");
    const noteClasses = (note?.getAttribute("class") ?? "").split(/\s+/);
    expect(noteClasses).toContain("sr-only");
    expect(noteClasses).toContain("sm:not-sr-only");
    expect(noteClasses.join(" ")).not.toContain("400px");
    a.unmount();
    // The poster's own card shows the whole budget (JobPrice's showBudget), so no per-person claim there.
    const own = card(crew, "poster-1");
    expect(own.container.querySelector("[data-crew-pay-per-person]")).toBeNull();
    expect(own.container.querySelector("[data-crew-pay-each]")).toBeNull();
    own.unmount();
    const solo = card({ ...crew, is_group_job: false, helpers_needed: 1 } as EnrichedJob);
    expect(solo.container.querySelector("[data-crew-pay-per-person]")).toBeNull();
    expect(solo.container.querySelector("[data-crew-pay-each]")).toBeNull();
    solo.unmount();
    const chip = render(<JobHelprsChip helpersNeeded={3} perPerson />);
    expect(chip.container.textContent).toContain("pay is per person");
  });

  it("V-100: at desktop web width Filters and Map say what they are, Search stays an icon (owner 11-21); phone keeps bare icons", () => {
    const filters = { activeFilterCount: 0, searchQuery: "", filtersOpen: false, searchOpen: false, setFiltersOpen: vi.fn(), setSearchOpen: vi.fn() } as unknown as Parameters<typeof BrowseFiltersButton>[0]["filters"];
    webDesktop = true;
    const desk = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(desk.container.querySelector('[data-toolbar-word="filters"]')?.textContent).toBe("Filters");
    expect(desk.container.querySelector('[data-toolbar-word="map"]')?.textContent).toBe("Map");
    desk.unmount();
    webDesktop = false;
    const phone = render(<><BrowseFiltersButton filters={filters} /><MapToggleButton visible={false} onToggle={vi.fn()} /></>);
    expect(phone.container.querySelector("[data-toolbar-word]")).toBeNull();
    phone.unmount();
    // Q3-32 review 12-9: search is always an icon that opens on click, as Declutter's toolbar (V-201). No word, no
    // widened button, and the slot held open while search is open stays the icon's 40px.
    webDesktop = true;
    const closed = render(<BrowseTasksActions filters={filters} />);
    expect(closed.container.querySelector('[data-toolbar-word="search"]')).toBeNull();
    const searchBtn = closed.container.querySelector("[data-search-trigger]") as HTMLElement;
    expect(searchBtn.textContent).toBe("");
    expect(searchBtn.getAttribute("style")).toBeNull();
    expect(closed.container.querySelector('[data-toolbar-word="filters"]')?.textContent).toBe("Filters");
    closed.unmount();
    const open = render(<BrowseTasksActions filters={{ ...filters, searchOpen: true }} />);
    expect((open.container.querySelector("[data-search-trigger-slot]") as HTMLElement).style.width).toBe("40px");
    open.unmount();
    expect(code("src/components/dashboard/browseTasksToolbar/BrowseTasksActions.tsx")).not.toContain("SEARCH_WORDED_WIDTH");
  });

  it("V-099 FTU-0349 FTU-0360 V-100: every new string has Spanish, and none reads like AI copy", () => {
    const keys = Object.keys(enJobsHelpr).filter((k) => /^jh\.(browseIntro\.|pay\.per|pay\.each$|toolbar\.)/.test(k));
    expect(keys.length).toBe(12);
    for (const k of keys) {
      const es = (esJobsHelpr as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobsHelpr as Record<string, string>)[k]);
      expect((enJobsHelpr as Record<string, string>)[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
    }
    // Q3-32 review 12-9: the picked step moved into the dictionary too.
    const q332 = Object.keys(enJobsHelpr).filter((k) => k.startsWith("jh.q332."));
    expect(q332.length).toBe(1);
    for (const k of q332) {
      const es = (esJobsHelpr as Record<string, string>)[k];
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe((enJobsHelpr as Record<string, string>)[k]);
      expect((enJobsHelpr as Record<string, string>)[k], k).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|!/i);
    }
  });
});
