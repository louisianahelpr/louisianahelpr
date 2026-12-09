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
 * FTU-0533 second review (12-09): the line follows where JobStepCard really put the chip (row or More, card or job
 *   page), read from jobStepChipPlace, and quotes the button's words.
 * @mutate src/pages/jobs/appliedJobCard/steps/useHelprSetDay.tsx |       {place === "row" |       {place !== "row"
 * @mutate src/components/job-card/jobStepChipPlace.ts |     return moreKeys.length === 1 ? "row" : "more"; |     return "row";
 * @mutate src/components/job-card/JobStepCard.tsx | more: menu ? menuChips : moreChips }); | more: moreChips });
 * @mutate src/components/job-card/JobStepCard.tsx | <JobStepChipPlaceContext.Provider value={placeOf}> | <JobStepChipPlaceContext.Provider value={() => null}>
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
import { MessageCircle } from "lucide-react";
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
import { JobStepCard } from "@/components/job-card/JobStepCard";
import { JobActionChip } from "@/components/job-card/JobActionRow";
import { JobStepMenuContext } from "@/components/job-card/jobStepMenu";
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

const chipNamed = (key: string, label: string) => <JobActionChip key={key} icon={MessageCircle} label={label} tone="neutral" onClick={() => undefined} />;
// The real card shell, as WorkingStep / OnSiteStep mount it: the hint in `notice`, the chip among `actions`.
function Harness({ job, status, others = [] }: { job: Job; status: string; others?: ReactNode[] }) {
  const s = useHelprSetDay({ job, posterName: "Lexi Lombas", initialTracking: tracking(status) });
  return <JobStepCard side="helper" step="working" notice={s.hint} actions={[...others, s.chip]} dialogs={s.sheet} />;
}
const TAP = 'Couldn\'t finish today? Tap "Not finished? Set a day".';
const TAP_MORE = 'Couldn\'t finish today? Tap More, then "Not finished? Set a day".';
const row = () => document.querySelector("[data-job-step-row]") as HTMLElement;
const inRow = (name: string) => [...row().querySelectorAll("button")].some((b) => b.getAttribute("aria-label") === name || b.textContent === name);

describe("Q3-22 second pass", () => {
  it("FTU-0533: the Working card offers 'Not finished? Set a day' and it opens the set-a-day sheet", async () => {
    render(wrap(<Harness job={workingJob()} status="working" />));
    expect(screen.getByTestId("set-day-hint").textContent).toBe(TAP);
    fireEvent.click(screen.getByRole("button", { name: "Not finished? Set a day" }));
    expect(await screen.findByText("Set a day to finish")).toBeTruthy();
  });

  it("FTU-0533 second review: on the card, the line says Tap when the chip is on the row and More when it is in More", () => {
    // Alone, the chip sits on the row itself (one extra action is not a menu).
    const { unmount } = render(wrap(<Harness job={workingJob()} status="working" />));
    expect(inRow("Not finished? Set a day")).toBe(true);
    expect(row().querySelector("[data-job-step-overflow]")).toBeNull();
    expect(screen.getByTestId("set-day-hint").textContent).toBe(TAP);
    expect(screen.getByTestId("set-day-hint").dataset.chipPlace).toBe("row");
    unmount();
    // Beside Message (the real Working card: Message, Report, SOS, photo), it is inside More, not on the row.
    render(wrap(<Harness job={workingJob()} status="working" others={[chipNamed("message", "Message"), chipNamed("report", "Report a problem")]} />));
    expect(inRow("Not finished? Set a day")).toBe(false);
    const more = row().querySelector("[data-job-step-overflow]") as HTMLElement;
    expect(more?.textContent).toContain("More");
    expect(screen.getByTestId("set-day-hint").textContent).toBe(TAP_MORE);
    expect(screen.getByTestId("set-day-hint").dataset.chipPlace).toBe("more");
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "Not finished? Set a day" })).toBeTruthy();
  });

  it("FTU-0533 second review: under the job page's menu, the line follows the page (its own button, or More options)", () => {
    const second = document.createElement("div");
    document.body.appendChild(second);
    const menu = (host: HTMLElement | null) => ({ secondHost: host, listHost: null, leadHost: null, setCount: () => undefined, setLeadCount: () => undefined });
    // Message is the page's own button, so set-a-day is the card's one action: the page's second button.
    const { unmount } = render(wrap(
      <JobStepMenuContext.Provider value={menu(second)}>
        <Harness job={workingJob()} status="working" others={[chipNamed("message", "Message")]} />
      </JobStepMenuContext.Provider>,
    ));
    expect(second.textContent).toContain("Not finished? Set a day");
    expect(screen.getByTestId("set-day-hint").textContent).toBe(TAP);
    unmount();
    second.replaceChildren();
    // With a second action the page draws both in its More options: the line says More.
    render(wrap(
      <JobStepMenuContext.Provider value={menu(second)}>
        <Harness job={workingJob()} status="working" others={[chipNamed("message", "Message"), chipNamed("report", "Report a problem")]} />
      </JobStepMenuContext.Provider>,
    ));
    expect(second.textContent).toBe("");
    expect(screen.getByTestId("set-day-hint").textContent).toBe(TAP_MORE);
    second.remove();
  });

  it("FTU-0533 second review: both lines quote the button's own words, one question mark each, in English and Spanish", async () => {
    for (const [dict, chip] of [[enJobWorking, enJobWorking["jw.setDayChip"]], [esJobWorking, esJobWorking["jw.setDayChip"]]] as const) {
      for (const k of ["jw.setDayHint3", "jw.setDayHint3More"] as const) {
        const line = (dict as Record<string, string>)[k];
        expect(line, k).toContain(`"${chip}"`);
        expect(line.replace(`"${chip}"`, "").match(/\?/g)?.length, k).toBe(1);
        expect(line, k).not.toMatch(/→|—/);
      }
    }
    expect(enJobWorking["jw.setDayHint3"]).toBe(TAP);
    expect(enJobWorking["jw.setDayHint3More"]).toBe(TAP_MORE);
    setLang("es");
    await ensureLangLoaded();
    render(wrap(<Harness job={workingJob()} status="working" others={[chipNamed("message", "Message"), chipNamed("report", "Report a problem")]} />));
    expect(screen.getByTestId("set-day-hint").textContent).toBe(esJobWorking["jw.setDayHint3More"]);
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
    const keys = ["jw.setDayChip", "jw.setDayAskDifferent", "jw.setDayHint", "jw.setDayHint2", "jw.setDayHint3", "jw.setDayHint3More", "jw.weeklyHoursLink"] as const;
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
