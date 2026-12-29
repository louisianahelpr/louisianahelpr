/**
 * Fix queue 12-03, Q4-06 (Jobs: job page and applying). One test per finding, named by its id.
 *
 * @mutate src/components/dashboard/jobDetailDialog/JobDetailFooter.tsx | viewerAppPosition !== null && viewerApp && (viewerApp.status === "rejected" \|\| viewerApp.closed_reason) ? ( | false ? (
 * @mutate src/lib/jobShareContent.ts | const price = shareTakeHomeDollars(job); | const price = job.budget ?? null;
 * @mutate src/components/dashboard/jobDetailDialog/useJobDetailData.ts | const trip = job ? jobTrip(job, | const trip = job ? jobTrip({ ...job, latitude: null, longitude: null },
 * @mutate src/pages/jobs/jobPage/useJobPage.ts | if (!jobId \|\| !userId \|\| userId === posterId) return; | if (!jobId \|\| !userId) return;
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyBody.tsx | if (!submittedRef.current) safeStorage.removeItem(draftKey); | safeStorage.removeItem(draftKey);
 * @mutate src/components/dashboard/applyConfirmDialog/ApplyEarningsBreakdown.tsx | {earningsHeadline && ( | {true && (
 */
import { useState } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

let currentUserId: string | null = "helpr-1";
const rpcMock = vi.fn((..._args: unknown[]) => Promise.resolve({ data: null, error: null }));
const getUserMock = vi.fn(() => Promise.resolve({ data: { user: currentUserId ? { id: currentUserId } : null } }));
let appRows: Array<Record<string, unknown>> = [];

function chain(result: () => unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "in", "limit"]) c[m] = () => c;
  c.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej);
  return c;
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    auth: { getUser: () => getUserMock() },
    from: (table: string) => chain(() => (table === "applications" ? { data: appRows, error: null } : { data: null, error: null, count: 0 })),
  },
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: currentUserId ? { id: currentUserId } : null, isReady: true }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useAwardBlockReason", () => ({ useAwardBlockReason: () => null }));
vi.mock("@/lib/useOnlineStatus", () => ({ useOnlineStatus: () => ({ online: true }) }));
vi.mock("@/hooks/useViewerCredentialTier", () => ({ useViewerCredentialTier: () => 0 }));
vi.mock("@/hooks/useDrivingTime", () => ({ useDrivingTime: () => null }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: { onboarding_fee_paid: false } }) }));
vi.mock("@/hooks/useOnboardingFee", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useOnboardingFee")>()),
  useOnboardingFeeCents: () => 200,
}));

import { enJobWorking } from "@/lib/i18n/enJobWorking";
import { esJobWorking } from "@/lib/i18n/esJobWorking";
import { enJobsHelpr } from "@/lib/i18n/enJobsHelpr";
import { esJobsHelpr } from "@/lib/i18n/esJobsHelpr";
import { jobShareContent, shareTakeHomeDollars, type ShareableJob } from "@/lib/jobShareContent";
import { jobShareDescription } from "@/lib/jobShareLine.mjs";
import { shellTakeHomeDollars } from "@/lib/browseShellCards.mjs";
import { TIER_PERKS } from "@/lib/subscriptionTiers";
import { ApplyEarningsBreakdown } from "@/components/dashboard/applyConfirmDialog/ApplyEarningsBreakdown";
import { ApplyBody } from "@/components/dashboard/applyConfirmDialog/ApplyBody";
import { ApplyTimeQuestion, type ApplyTimeSuggestion } from "@/components/dashboard/applyConfirmDialog/ApplyTimeQuestion";
import { suggestionProblem, suggestionMinTime, platformToday } from "@/components/dashboard/applyConfirmDialog/suggestionProblem";
import { pitchDraftKey } from "@/components/dashboard/applyConfirmDialog/applyConfirmDialogHelpers";
import { JobDetailFooter } from "@/components/dashboard/jobDetailDialog/JobDetailFooter";
import { useJobDetailData } from "@/components/dashboard/jobDetailDialog/useJobDetailData";
import { useRecordJobPageView } from "@/pages/jobs/jobPage/useJobPage";
import { getParishCentroid } from "@/lib/parishCentroids";
import { haversineMiles } from "@/lib/geo";
import { safeStorage } from "@/lib/safeStorage";
import type { EnrichedJob } from "@/components/dashboard/types";

const src = (p: string) => readFileSync(p, "utf8");

beforeEach(() => {
  currentUserId = "helpr-1";
  appRows = [];
  rpcMock.mockClear();
  getUserMock.mockClear();
  localStorage.clear();
});
afterEach(() => cleanup());

describe("Q4-06 copy", () => {
  it("JOB-141 FTU-0326 FTU-0518: the street address comes after you accept; no 'or cancel' once the day passed", () => {
    expect(enJobWorking["jw.page.addrLater"]).toBe("You'll get the street address after you accept the job.");
    expect(esJobWorking["jw.page.addrLater"]).toBe("Recibirá la dirección después de aceptar el trabajo.");
    expect(enJobsHelpr["jh.ap.addrAfterAccept"]).toBe("You'll get the street address after you accept the job.");
    expect(esJobsHelpr["jh.ap.addrAfterAccept"]).toBe("Recibirá la dirección después de aceptar el trabajo.");
    const sent = src("src/components/dashboard/ApplicationSentDialog.tsx");
    expect(sent).toContain("You can message them, and you get the street address once you accept");
    expect(sent).not.toContain("You get the address and can message about the job");
    expect(src("src/components/dashboard/applyConfirmDialog/ApplyBody.tsx")).toMatch(/wordInLang\("jh\.ap\.addrAfterAccept"/);
    expect(enJobWorking["jw.dayPassed"]).toBe("The day passed without a confirm. Message {name} to sort out what happens next.");
    expect(esJobWorking["jw.dayPassed"]).toBe("El día pasó sin confirmar. Envíe un mensaje a {name} para acordar qué sigue.");
    for (const v of [enJobWorking["jw.page.addrLater"], enJobWorking["jw.dayPassed"], enJobsHelpr["jh.s.appliedView"], enJobsHelpr["jh.ap.timeSameAsJob"], enJobsHelpr["jh.ap.timeTooSoon"]]) {
      expect(v).not.toMatch(/—|offered|cancel/);
    }
  });
});

describe("Q4-06 apply sheet money", () => {
  const job = { id: "j", title: "t", budget: 100, is_group_job: false, helpers_needed: 1, urgent_fee: 0 } as unknown as EnrichedJob;
  it("JOB-142 FTU-0352: the Browse sheet shows the setup-fee line and the payout timing, not a second figure", () => {
    render(<ApplyEarningsBreakdown confirmApplyJob={job} platformFee={10} earningsHeadline={false} />);
    expect(screen.getByTestId("apply-setup-fee-line").textContent).toMatch(/setup fee/i);
    expect(document.querySelector("[data-apply-paid-when]")?.textContent).toMatch(/^Paid 3 days after the job is approved\.$/);
    expect(document.querySelector("p.text-ds-24")).toBeNull();
    cleanup();
    render(<ApplyEarningsBreakdown confirmApplyJob={job} platformFee={10} />);
    expect(document.querySelector("p.text-ds-24")).not.toBeNull();
    const dialogs = src("src/pages/home/DashboardDialogs.tsx");
    expect(dialogs).toContain("earningsHeadline={false}");
    expect(dialogs).not.toMatch(/^\s*hideEarnings\s*$/m);
  });
});

describe("Q4-06 share price", () => {
  const base = { id: "j1", title: "Mow lawn", category: "yard_work", location: "Lafayette, LA" };
  const cases: Array<[string, ShareableJob & Record<string, unknown>]> = [
    ["flat", { ...base, budget: 120, helper_fee_flat_cents: 70, helper_fee_percent: 5 }],
    ["poster-fee", { ...base, budget: 120, helper_fee_flat_cents: 0, helper_fee_percent: 0 }],
    ["legacy tier", { ...base, budget: 80 }],
    ["crew", { ...base, budget: 300, is_group_job: true, helpers_needed: 3, helper_fee_flat_cents: 70, helper_fee_percent: 5 }],
    ["giveaway", { ...base, budget: 57, helper_fee_flat_cents: 700, helper_fee_percent: 0 }],
  ];
  it("JOB-150 FTU-0251 FTU-0364: the share text price is the link preview's take-home, with the town", () => {
    expect(TIER_PERKS.free.platformFeePercent).toBe(12);
    expect(new Set(cases.map(([, job]) => shellTakeHomeDollars(job as never))).size).toBeGreaterThan(4);
    for (const [name, job] of cases) {
      const net = shellTakeHomeDollars(job as never);
      expect(shareTakeHomeDollars(job), name).toBe(net);
      const shown = Number.isInteger(net) ? String(net) : Number(net).toFixed(2);
      const { text } = jobShareContent(job);
      expect(jobShareDescription(job as never), name).toContain(`$${shown}`);
      expect(text, name).toBe(`Mow lawn · $${shown} · Lafayette\n\nApply on Louisiana Helpr:`);
    }
    // The poster's budget is not what a $120 flat job shows: $120 − (5% + 70c) = $113.30.
    expect(jobShareContent(cases[0][1]).text).toContain("$113.30");
    expect(jobShareContent(cases[0][1]).text).not.toContain("$120");
    // The crew job advertises one Helpr's share, never the crew budget.
    expect(jobShareContent(cases[3][1]).text).not.toContain("$300");
    // No budget: no price, never "$?".
    expect(jobShareContent({ id: "j", title: "Help" }).text).toBe("Help · Louisiana\n\nApply on Louisiana Helpr:");
    // Every caller passes the crew fields (OpenStep also passes the location the town is read from).
    expect(src("src/pages/posts/postedJobCard/steps/OpenStep.tsx")).toMatch(/location: job\.location,\s*is_group_job: job\.is_group_job, helpers_needed: job\.helpers_needed, urgent_fee: job\.urgent_fee/);
  });
});

function detailJob(over: Partial<EnrichedJob> = {}): EnrichedJob {
  return { id: "job-1", title: "t", description: "", category: "yard_work", budget: 100, date_needed: null, location: "Lafayette, LA", customer_id: "poster-1", status: "open", created_at: "2026-12-01", parish: "Lafayette", ...over } as unknown as EnrichedJob;
}

describe("Q4-06 job sheet data", () => {
  it("JOB-147: the viewer id is there on the first render and no getUser() network call is made", async () => {
    const { result } = renderHook(() => useJobDetailData({ job: detailJob(), guest: false }));
    expect(result.current.viewerUserId).toBe("helpr-1");
    await act(async () => { await Promise.resolve(); });
    expect(getUserMock).not.toHaveBeenCalled();
    currentUserId = "poster-1";
    const own = renderHook(() => useJobDetailData({ job: detailJob(), guest: false }));
    expect(own.result.current.viewerUserId).toBe("poster-1");
  });

  it("JOB-153: miles are measured to the job's own rounded point, the parish centre only without one", () => {
    const user = { userLat: 30.45, userLng: -91.15 }; // Baton Rouge
    const point = { latitude: 30.12, longitude: -92.4 };
    const withPoint = renderHook(() => useJobDetailData({ job: detailJob(point), guest: false, ...user }));
    expect(withPoint.result.current.distanceText).toBe(`~${Math.round(haversineMiles(30.45, -91.15, 30.12, -92.4))} mi`);
    const c = getParishCentroid("Lafayette")!;
    const without = renderHook(() => useJobDetailData({ job: detailJob(), guest: false, ...user }));
    expect(haversineMiles(30.45, -91.15, c.lat, c.lng)).toBeLessThan(80);
    // JFI-21: a parish's middle can be 37 miles off, so it is named rather than given as a number.
    expect(without.result.current.distanceText).toBe("Somewhere in Lafayette Parish");
    // The Browse card measures through the same rule.
    expect(src("src/components/dashboard/JobCard.tsx")).toContain("jobTrip(job,");
  });

  it("JOB-008: the job page records one view for a member who is not the poster, never for the poster", () => {
    renderHook(() => useRecordJobPageView("job-1", "poster-1", "helpr-1"));
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith("record_job_view", { p_job_id: "job-1" });
    rpcMock.mockClear();
    renderHook(() => useRecordJobPageView("job-1", "poster-1", "poster-1"));
    renderHook(() => useRecordJobPageView("job-1", "poster-1", undefined));
    renderHook(() => useRecordJobPageView(null, null, "helpr-1"));
    expect(rpcMock).not.toHaveBeenCalled();
    expect(src("src/pages/jobs/jobPage/useJobPage.ts")).toMatch(/useRecordJobPageView\(job\.data\?\.job\.id \?\? null, job\.data\?\.job\.customer_id \?\? null, userId\)/);
  });
});

describe("Q4-06 Browse sheet viewer state", () => {
  function footer(viewerApp: { status: string | null; closed_reason: string | null }, navigate = vi.fn()) {
    render(
      <JobDetailFooter job={detailJob()} guest={false} onApply={vi.fn()} navigate={navigate} viewerUserId="helpr-1"
        viewerAppPosition={1} viewerApp={viewerApp} viewerTier={0} onAskQuestion={vi.fn()} />,
    );
    return navigate;
  }
  it("JOB-149: a declined applicant sees a muted 'Not selected', a pending one a way to the application", async () => {
    footer({ status: "rejected", closed_reason: null });
    expect(document.querySelector("[data-viewer-app-closed]")?.textContent).toBe("Not picked this time");
    expect(document.body.innerHTML).not.toContain("success-tint");
    cleanup();
    footer({ status: "rejected", closed_reason: "job_cancelled" });
    expect(document.body.textContent).toContain("This job is no longer available");
    cleanup();
    const nav = footer({ status: "pending", closed_reason: null });
    fireEvent.click(screen.getByRole("button", { name: /Applied · View application/ }));
    expect(nav).toHaveBeenCalledWith("/jobs?tab=working&job=job-1&open=1");
    cleanup();
    // The hook reads the status it needs.
    appRows = [{ id: "a1", helper_id: "helpr-1", created_at: "x", status: "rejected", closed_reason: null }];
    const { result } = renderHook(() => useJobDetailData({ job: detailJob(), guest: false }));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(result.current.viewerApp).toEqual({ status: "rejected", closed_reason: null });
    expect(result.current.viewerAppPosition).toBe(1);
  });
});

describe("Q4-06 suggested time", () => {
  // 10:00 AM in Louisiana (CST, UTC-6) on 2037-12-03.
  const now = new Date("2037-12-03T16:00:00Z");
  const job = { date_needed: "2037-12-05", start_time: "09:00:00" };
  it("JOB-144 (JOB-135 client half): the job's own time and a time under 2 hours away are caught before Apply", () => {
    expect(suggestionProblem(job, { date: "2037-12-05", time: "09:00" }, now)).toBe("same_as_job");
    expect(suggestionProblem(job, { date: "2037-12-05", time: null }, now)).toBe("same_as_job");
    expect(suggestionProblem(job, { date: "2037-12-05", time: "13:00" }, now)).toBeNull();
    expect(suggestionProblem(job, { date: "2037-12-03", time: "11:30" }, now)).toBe("too_soon");
    expect(suggestionProblem(job, { date: "2037-12-03", time: "08:00" }, now)).toBe("too_soon");
    expect(suggestionProblem(job, { date: "2037-12-02", time: "15:00" }, now)).toBe("too_soon");
    expect(suggestionProblem(job, { date: "2037-12-03", time: "12:30" }, now)).toBeNull();
    expect(suggestionProblem(job, null, now)).toBeNull();
    expect(suggestionMinTime("2037-12-03", now)).toBe("12:00");
    expect(suggestionMinTime("2037-12-04", now)).toBeNull();
  });

  function Sheet({ start, onApply }: { start: ApplyTimeSuggestion | null; onApply: () => void }) {
    const [msg, setMsg] = useState("");
    const [s, setS] = useState<ApplyTimeSuggestion | null>(start);
    return (
      <MemoryRouter>
        <ApplyBody open confirmApplyJob={{ id: "job-1", budget: 35, date_needed: "2099-01-10", start_time: "09:00:00" } as never}
          platformFee={12} applyMessage={msg} setApplyMessage={setMsg} applyLoading={false}
          handleApplyConfirm={() => { onApply(); setMsg(""); }} hideEarnings onClose={() => {}}
          applyTimeSuggestion={s} setApplyTimeSuggestion={setS} />
      </MemoryRouter>
    );
  }
  const applyButton = () => screen.getAllByRole("button").find((b) => /Apply/i.test(b.textContent ?? "") && b.className.includes("h-14"))!;

  it("JOB-144: 'Other time' left on the job's own time says so and keeps Apply off", () => {
    const onApply = vi.fn();
    render(<Sheet start={{ jobId: "job-1", date: "2099-01-10", time: "09:00" }} onApply={onApply} />);
    // W-REDFIRST: a plain hint until something is picked, the red line once a pick changes nothing. Apply is off either way.
    expect(screen.getByTestId("apply-time-hint")).toBeTruthy();
    expect(applyButton()).toBeDisabled();
    fireEvent.change(screen.getByTestId("apply-time-time"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByTestId("apply-time-time"), { target: { value: "09:00" } });
    expect(screen.getByTestId("apply-time-problem").textContent).toBe("That's the job's own day and time. Pick a different one, or choose \"Yes, that works\".");
    expect(applyButton()).toBeDisabled();
    fireEvent.change(screen.getByTestId("apply-time-time"), { target: { value: "13:00" } });
    expect(screen.queryByTestId("apply-time-problem")).toBeNull();
    expect(applyButton()).not.toBeDisabled();
  });

  it("JOB-144: the typed note survives the tap, so a refused apply gives it back", async () => {
    const onApply = vi.fn();
    render(<Sheet start={null} onApply={onApply} />);
    fireEvent.change(screen.getByLabelText(/Note to the person|Say hi/), { target: { value: "I have a mower" } });
    await act(async () => { await new Promise((r) => setTimeout(r, 250)); });
    fireEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledTimes(1);
    await act(async () => { await new Promise((r) => setTimeout(r, 250)); });
    expect(safeStorage.getItem(pitchDraftKey("helpr-1", "job-1")!)).toBe("I have a mower");
    // The draft is removed when the apply lands.
    expect(src("src/pages/home/useApplyFlow.ts")).toMatch(/onSuccess: async \(_data, vars\) => \{[\s\S]{0,400}safeStorage\.removeItem\(draftKey\)/);
  });

  it("JOB-144 (JOB-135 client half): the time input will not offer a start under 2 hours away today", () => {
    const today = platformToday();
    render(<ApplyTimeQuestion job={{ id: "j", date_needed: "2099-01-10", start_time: "09:00:00" } as never} value={{ jobId: "j", date: today, time: null }} onChange={() => {}} />);
    expect((screen.getByTestId("apply-time-time") as HTMLInputElement).min).toBe(suggestionMinTime(today) ?? "");
  });
});
