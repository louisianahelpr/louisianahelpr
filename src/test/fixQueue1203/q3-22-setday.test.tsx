/**
 * Fix queue 1203, packet Q3-22 (second pass, 12-09): the findings the first pass left.
 *
 * FTU-0533: "Not finished? Set a day" was only in the job page's "..." menu. The Working card's More now carries it
 *   (useHelprSetDay, same rule as the job page's Helpr side) and opens the same ContinueDaySheet; past the done floor a
 *   muted line says where it is.
 * FTU-0533 review (12-09): the line names the button, not a "More →" path (at 1440 the chip sits in the row, not in
 *   More), and the "Ask for a different day" sheet's title is the chip's own translated words.
 * FTU-0627: the empty Working tab links "Set your weekly hours" (Jobs settings > Availability), and the
 *   jobsSettingsGroups comment says where the page is really reached from.
 *
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx |   if (!live \|\| !(workStarted \|\| row)) return { chip: null, sheet: null, hint: null }; |   return { chip: null, sheet: null, hint: null };
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx | && !job.helper_completed_at; | ;
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx | onClick={() => setOpen(true)} | onClick={() => undefined}
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx | title={row ? label : undefined} | title={row ? "Ask for a different day" : undefined}
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx | wordInLang("jw.setDayHint2", | wordInLang("jw.setDayHint",
 * @mutate src/pages/jobs/appliedJobCard/steps/WorkingStep.tsx | messageChip, setDay.chip, <HelperPhotoAsk | messageChip, <HelperPhotoAsk
 * @mutate src/pages/jobs/appliedJobCard/steps/OnSiteStep.tsx |       dialogs={setDay.sheet} |
 * @mutate src/pages/jobs/EmptyJobsWaysOut.tsx | onClick={() => onNavigate("/profile?tab=availability")} | onClick={() => onNavigate("/jobs")}
 * @mutate src/pages/jobs/AppliedJobsTab.tsx | <EmptyJobsWaysOut userId={userId} onNavigate={navigate} /> | <EmptyJobsWaysOut userId={userId} />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankComments } from "../helpers/blankNonCode";
import { jobLocalDateISO } from "../helpers/jobLocalDate";
import type { Job } from "@/components/job-card/activityConstants";
import type { TrackingData } from "@/components/JobTracking";
import type { ContinueDay } from "@/lib/continueDay";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const openDay = vi.hoisted(() => ({ row: null as ContinueDay | null }));
vi.mock("@/lib/continueDayReads", async (orig) => ({
  ...(await orig<typeof import("@/lib/continueDayReads")>()),
  fetchContinueDay: async () => openDay.row,
}));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: { full_name: "Ann Boudreaux" } }) }));
vi.mock("@/hooks/useNotifyWhenWorkLands", () => ({ useNotifyWhenWorkLands: () => () => undefined }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "or", "order", "limit", "maybeSingle", "single"]) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});
// The time wheel scrolls its column into view (jsdom has no scrollTo).
Element.prototype.scrollTo ??= () => {};

import { useHelprSetDay } from "@/pages/jobs/appliedJobCard/steps/useHelprSetDay";
import { EmptyJobsWaysOut } from "@/pages/jobs/EmptyJobsWaysOut";
import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
// The card loads ContinueDaySheet lazily. Load its module once up front so the click test times the sheet opening,
// not a cold transform of the sheet and its time wheel (1.3-1.6 s on CI, past findByText's 1 s).
await import("@/components/jobs/ContinueDaySheet");

afterEach(() => {
  cleanup();
  openDay.row = null;
  __resetLangForTests();
});

const read = (p: string) => readFileSync(p, "utf8");
const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
const tracking = (status: string): TrackingData => ({ id: "t1", status, latitude: null, longitude: null, eta_minutes: null, updated_at: "2026-12-09T15:00:00Z" });
const workingJob = (over: Partial<Job> = {}): Job =>
  ({
    id: "job-1",
    status: "in_progress",
    has_active_dispute: false,
    is_group_job: false,
    helper_confirmed_at: "2026-12-08T12:00:00Z",
    helper_on_the_way_at: "2026-12-09T13:00:00Z",
    helper_arrived_at: "2026-12-09T13:30:00Z",
    helper_completed_at: null,
    date_needed: jobLocalDateISO(0),
    ...over,
  }) as unknown as Job;

function Harness({ job, status }: { job: Job; status: string }) {
  const s = useHelprSetDay({ job, posterName: "Lexi Lombas", initialTracking: tracking(status) });
  return <div>{s.hint}{s.chip}{s.sheet}</div>;
}

describe("Q3-22 second pass", () => {
  it("FTU-0533: the Working card offers 'Not finished? Set a day' and it opens the set-a-day sheet", async () => {
    render(wrap(<Harness job={workingJob()} status="working" />));
    expect(screen.getByTestId("set-day-hint").textContent).toBe("Couldn't finish today? Tap Not finished? Set a day.");
    fireEvent.click(screen.getByRole("button", { name: "Not finished? Set a day" }));
    expect(await screen.findByText("Set a day to finish")).toBeTruthy();
  });

  it("FTU-0533 review: the line names the button at every width (no 'More' path), in English and Spanish", async () => {
    for (const line of [enJobWorking["jw.setDayHint2"], esJobWorking["jw.setDayHint2"]]) {
      expect(line).not.toMatch(/More|Más|→/);
    }
    expect(enJobWorking["jw.setDayHint2"]).toContain(enJobWorking["jw.setDayChip"]);
    expect(esJobWorking["jw.setDayHint2"]).toContain(esJobWorking["jw.setDayChip"]);
    setLang("es");
    await ensureLangLoaded();
    render(wrap(<Harness job={workingJob()} status="working" />));
    expect(screen.getByTestId("set-day-hint").textContent).toBe("¿No pudo terminar hoy? Toque ¿No terminó? Fije un día.");
  });

  it("FTU-0533 review: a Spanish reader's 'Pedir otro día' opens a sheet titled in Spanish", async () => {
    openDay.row = {
      id: "c1", job_id: "job-1", proposed_by: "h1", new_date: jobLocalDateISO(1), new_start_time: "09:00:00", note: null,
      status: "proposed", helper_confirmed_at: null,
    } as ContinueDay;
    setLang("es");
    await ensureLangLoaded();
    render(wrap(<Harness job={workingJob()} status="working" />));
    fireEvent.click(await screen.findByRole("button", { name: "Pedir otro día" }));
    expect(await screen.findByRole("heading", { name: "Pedir otro día" })).toBeTruthy();
    expect(screen.queryByText("Ask for a different day")).toBeNull();
  });

  it("FTU-0533: not before work starts, not once the Helpr marked it done, not on a crew job or an open dispute", () => {
    for (const [job, status] of [
      [workingJob(), "arrived"],
      [workingJob({ helper_completed_at: "2026-12-09T16:00:00Z" }), "working"],
      [workingJob({ is_group_job: true }), "working"],
      [workingJob({ has_active_dispute: true }), "working"],
    ] as const) {
      const { unmount } = render(wrap(<Harness job={job} status={status} />));
      expect(screen.queryByRole("button", { name: "Not finished? Set a day" })).toBeNull();
      expect(screen.queryByTestId("set-day-hint")).toBeNull();
      unmount();
    }
  });

  it("FTU-0533: both day-of steps put the chip in the row (More) and the sheet in the card's dialogs; the hint waits for the done floor", () => {
    for (const f of ["src/pages/jobs/appliedJobCard/steps/WorkingStep.tsx", "src/pages/jobs/appliedJobCard/steps/OnSiteStep.tsx"]) {
      const code = blankComments(read(f));
      expect(code, f).toContain("useHelprSetDay({ job, posterName: app.posterName, initialTracking })");
      expect(code, f).toMatch(/actions=\{\[[^\]]*setDay\.chip/);
      expect(code, f).toContain("dialogs={setDay.sheet}");
      expect(code, f).toContain("{!payout.tooEarly && setDay.hint}");
    }
  });

  it("FTU-0533 / FTU-0627: the new words are in English and Spanish", () => {
    const keys = ["jw.setDayChip", "jw.setDayAskDifferent", "jw.setDayHint", "jw.setDayHint2", "jw.weeklyHoursLink"] as const;
    for (const k of keys) {
      const en = (enJobWorking as Record<string, string>)[k];
      const es = (esJobWorking as Record<string, string>)[k];
      expect(en, k).toBeTruthy();
      expect(es, k).toBeTruthy();
      expect(es, k).not.toBe(en);
      expect(en, k).not.toMatch(/—/);
    }
  });

  it("FTU-0627: the empty Working tab links 'Set your weekly hours' to Availability, from both empty states", () => {
    const go = vi.fn();
    render(wrap(<EmptyJobsWaysOut userId="h1" onNavigate={go} />));
    fireEvent.click(screen.getByRole("button", { name: "Set your weekly hours" }));
    expect(go).toHaveBeenCalledWith("/profile?tab=availability");
    expect(blankComments(read("src/pages/jobs/AppliedJobsTab.tsx"))).toContain("<EmptyJobsWaysOut userId={userId} onNavigate={navigate} />");
    expect(blankComments(read("src/components/job-card/ActivityEmptyState.tsx"))).toContain("<EmptyJobsWaysOut userId={userId} onNavigate={onNavigate} />");
  });

  it("FTU-0627: the Jobs settings comment names the real ways in, not a foot link that does not exist", () => {
    const src = read("src/components/profile/profileLanding/jobsSettingsGroups.tsx");
    expect(src).not.toMatch(/from the foot of Jobs > Posted/);
    expect(src).toMatch(/gear at the end of the Jobs tabs row/);
  });
});
