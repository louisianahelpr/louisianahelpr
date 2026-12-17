/**
 * Fix queue 1203, packet Q4-22 (Jobs: Get started, the expiring-job push, Running late, the job page flag, the fix
 * notice, hiding cancelled posts). One test per finding, named by its id.
 *
 * Red before (origin/train/ftux-1203 0893cdc7d2), each measured by running this file against that tree:
 *   FTU-0073  a new member with alerts on (the default) got "Turn on job alerts" struck through, "1 of 5".
 *   FTU-0078  a failed count read, or a failed first-job read, left the empty placeholder up for good.
 *   FTU-0244  the no-applicant push said "Boost it", which the iPhone app can't sell.
 *   FTU-0517  En route had no Running late; the sheet promised "your new arrival time".
 *   FTU-0528  the hired Helpr's flag read "Report this job" and said nothing about Report a problem.
 *   FTU-0388  the fix notice said "Accept the fix, or dispute" and "Helpr marked revision as fixed".
 *   FTU-0247  a disputed post could be hidden; "Dismiss" on a red trash button; session-only; long-press only.
 * Second round (review 12-03), red on 4b1a7cf75c:
 *   FTU-0568  the no-applicant push said "nobody's been picked yet", as if there were applicants to pick.
 *   FTU-0528  the "Report a problem" note showed on Confirmed and disputed jobs, where the card has no such chip.
 *   FTU-0247  the Hide button was missing from the grouped All view; hidden posts stayed in the Cancelled count.
 *   FTU-1692  Get started never asked for a town. (Home's "near you" heading is the train's FTU-1740 nearHeading.)
 * Rebased onto train/ftux-1203 on 12-05: the train added the skills step (FTU-0074) and the JOB-201 hide rule, so the
 * step lists below include "skills", and the Hide button and the hidden counts use the JOB-201 rule.
 *
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (jobsOpen && alertsOff === true && (picks.length === 0 \|\| picks.includes("earn"))) out.push("alerts"); |   if (jobsOpen && (picks.length === 0 \|\| picks.includes("earn"))) out.push("alerts");
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (facts.isPending \|\| !alertsKnown \|\| (shop && declutterOpen && near.isPending)) { |   if (!facts.data \|\| alertsOff === null) {
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   const alertsKnown = alertsOff !== null \|\| firstJobFailed; |   const alertsKnown = alertsOff !== null;
 * @mutate supabase/functions/expiring-jobs-push/index.ts | yet, and it closes in less than 24 hours. Share the link so more Helprs see it.` | yet, and it closes in less than 24 hours. Boost it so more Helprs see it.`
 * @mutate supabase/functions/expiring-jobs-push/index.ts | message: `Nobody has applied to ${who} yet, and it closes | message: `${who} expires in less than 24 hours and nobody's been picked yet, and it closes
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx |             note={hired && cardShowsReportProblem(job) ? { |             note={hired ? {
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx |  && !job.has_active_dispute && |  &&
 * @mutate src/pages/posts/PostedJobsTab.tsx |       {!bulkDismiss.selectionMode && visibleJobs.some( |       {!groupByStatus && !bulkDismiss.selectionMode && visibleJobs.some(
 * @mutate src/components/job-card/postedHiddenCounts.ts |     if (bucket === "needs_you") continue; |
 * @mutate src/components/job-card/postedHiddenCounts.ts |     out.all = Math.max(0, (out.all ?? 0) - 1); |
 * @mutate src/components/job-card/postedLeanFirst.tsx | leanFirstCounts(shown, posted.partial) | leanFirstCounts(posted.counts, posted.partial)
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (noTown) out.push("town"); |
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx | ${onBoost ? "Share the link or boost it" : "Share the link"} | Share the link or boost it
 * @mutate src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx |         canSayLate ? <JobActionChip | false ? <JobActionChip
 * @mutate src/components/job-card/RunningLateSheet.tsx | an alert right away saying you're about {minutes} minutes late. | an alert right away with your new arrival time.
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx | const label = hired ? t("rep.listingAria") : "Report this job"; | const label = "Report this job";
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx | note={hired && cardShowsReportProblem(job) ? { | note={false ? {
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | posterFirst={posterFirst} hired={isHired} job={job} /> | posterFirst={posterFirst} job={job} />
 * @mutate src/pages/posts/PostedJobCard.tsx | consequenceText={t("jp.fixCheckIt")} | consequenceText="Accept the fix, or dispute. If you haven't answered by then, Helpr support steps in."
 * @mutate src/pages/posts/PostedJobsTab.tsx |   return job.status === "cancelled" && postedActivityBucket | return (job.status === "cancelled" \|\| job.status === "disputed") && postedActivityBucket
 * @mutate src/pages/posts/useBulkDismiss.ts |     localStorage.setItem(key, | sessionStorage.setItem(key,
 * @mutate src/pages/posts/postedJobCard/steps/OpenStep.tsx |   if (n > 0) return `Review ${n} applicant${n === 1 ? "" : "s"}`; |
 * @mutate src/components/job-card/useManageDeepLink.ts |   const [target, setTarget] = useState(() => idFromUrl ?? params.get(APPLICANTS_PANEL_PARAM)); |   const [target, setTarget] = useState(() => idFromUrl);
 * @mutate src/pages/posts/PostedJobsTab.tsx |   const closeApplicants = useApplicantsPanelInUrl(selectedJob?.id ?? null, setSelectedJob); |   const closeApplicants = () => setSelectedJob(null);
 * @mutate src/pages/posts/BulkDismissBar.tsx |             {t("jp.bulkHide")} |             Dismiss
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";

const db = vi.hoisted(() => ({ counts: {} as Record<string, number>, fail: new Set<string>() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "neq", "in", "order", "limit", "or", "is", "insert"]) c[op] = () => c;
    c.then = (ok: (v: unknown) => unknown) =>
      Promise.resolve(
        db.fail.has(table)
          ? { data: null, count: null, error: { message: "offline", code: "PGRST000" }, status: 503 }
          : { data: [], count: db.counts[table] ?? 0, error: null, status: 200 },
      ).then(ok);
    return c;
  };
  return { supabase: { from: (t: string) => chain(t), rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({ underAge: false, explain: vi.fn(), gate: (_k: string, go: () => void) => go, gatedProps: () => ({}) }),
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const { GetStartedGuide, guideSteps } = await import("@/pages/home/homeDashboard/GetStartedGuide");
const { RunningLateSheet } = await import("@/components/job-card/RunningLateSheet");
const { ReportJobControl } = await import("@/pages/jobs/jobPage/ReportJobControl");
const { BulkDismissBar } = await import("@/pages/posts/BulkDismissBar");
const { useBulkDismiss } = await import("@/pages/posts/useBulkDismiss");
const { en } = await import("@/lib/i18n/en");
const { es } = await import("@/lib/i18n/es");

const code = (f: string) => blankComments(readFileSync(f, "utf8"));
function wrap(children: ReactNode, client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/home"]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  db.counts = {};
  db.fail = new Set();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe("Q4-22", () => {
  it("FTU-0073: alerts on by default is not a done step; the step is only for a member who turned alerts off", async () => {
    expect(guideSteps([], true, false)).toEqual(["apply", "skills", "list", "post", "photo"]);
    expect(guideSteps(["earn"], true, false)).not.toContain("alerts");
    expect(guideSteps(["earn"], true, true)).toEqual(["apply", "skills", "photo", "alerts"]);
    render(wrap(<GetStartedGuide userId="n1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("0 of 5");
    expect(card.querySelector('[data-checklist-step="alerts"]')).toBeNull();
    cleanup();
    render(wrap(<GetStartedGuide userId="n2" fresh declutterOpen hasPhoto={false} alertsOff />));
    const off = await screen.findByTestId("get-started");
    expect(off.textContent).toContain("0 of 6");
    expect(off.querySelector('[data-checklist-step="alerts"]')?.hasAttribute("data-done")).toBe(false);
  });

  it("FTU-0078: a failed count read or a failed first-job read still draws the checklist, never a blank box", async () => {
    db.fail = new Set(["applications", "jobs", "declutter_items", "declutter_watchlist"]);
    const { container } = render(wrap(<GetStartedGuide userId="e1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("0 of 5");
    expect(container.querySelector("[data-get-started-loading]")).toBeNull();
    cleanup();
    // Home's first-job read failed: alertsOff stays null. Its query's error state lets the checklist draw.
    db.fail = new Set();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await client.prefetchQuery({ queryKey: ["home", "first-job-state", "e2"], queryFn: () => Promise.reject(new Error("offline")) });
    expect(client.getQueryState(["home", "first-job-state", "e2"])?.status).toBe("error");
    render(wrap(<GetStartedGuide userId="e2" fresh declutterOpen hasPhoto={false} alertsOff={null} />, client));
    expect((await screen.findByTestId("get-started")).textContent).toContain("0 of 5");
    cleanup();
    // While that read is still out, the placeholder holds the space (unchanged).
    const client3 = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const { container: c3 } = render(wrap(<GetStartedGuide userId="e3" fresh declutterOpen hasPhoto={false} alertsOff={null} />, client3));
    await new Promise((r) => setTimeout(r, 20));
    expect(c3.querySelector("[data-get-started-loading]")).not.toBeNull();
    // It only reads that query's state: it never puts a pending first-job query in the cache, which Home's top waits on.
    expect(client3.getQueryCache().find({ queryKey: ["home", "first-job-state", "e3"] })).toBeUndefined();
  });

  it("FTU-0244: the no-applicant expiring push and the quiet Applicants line never offer a Boost the iPhone app can't sell", () => {
    const src = readFileSync("supabase/functions/expiring-jobs-push/index.ts", "utf8");
    const fn = src.slice(src.indexOf("export function expiringJobCopy"), src.indexOf("/** Pending applications per job"));
    const copy = new Function(
      `${fn.replace("export function", "function").replace(/: \{ title: string; message: string \}/, "").replace(/\(title: string \| null, waiting: number, when: "day" \| "final"\)/, "(title, waiting, when)")}; return expiringJobCopy;`,
    )() as (t: string | null, n: number, w: "day" | "final") => { message: string };
    expect(copy("Mow", 0, "day").message).toBe(`Nobody has applied to "Mow" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.`);
    expect(copy(null, 0, "day").message).not.toMatch(/boost/i);
    // Spanish readers get it too (noticeEs shapes, matched whole).
    const shapes = code("supabase/functions/_shared/noticeEs.ts");
    expect(shapes).toContain(`'Nobody has applied to "{q}" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.'`);
    expect(shapes).toContain(`"Nobody has applied to your job yet, and it closes in less than 24 hours. Share the link so more Helprs see it."`);
    // The Applicants quiet body says "boost it" only where a Boost can be bought.
    expect(code("src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx")).toContain('${onBoost ? "Share the link or boost it" : "Share the link"} to reach more Helprs.');
  });

  it("FTU-0517: Running late stays on the en-route card until arrival, and the sheet only promises what the alert says", () => {
    render(<RunningLateSheet open onOpenChange={() => {}} jobId="j1" posterId="p1" posterName="Lexi Lambert" userId="h1" />);
    // Since JOB-610 (Q4-61) the alert is helper_running_late's notice. It always says how late; it names an arrival
    // time only when the job has a start time, so the sheet never promises one (Q4-61 review).
    expect(screen.getByText("Lexi gets an alert right away saying you're about 10 minutes late.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "20 min" }));
    expect(screen.getByText("Lexi gets an alert right away saying you're about 20 minutes late.")).toBeTruthy();
    expect(screen.queryByText(/new arrival time/)).toBeNull();
    const step = code("src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx");
    expect(step).toMatch(/const canSayLate = !!job\.customer_id && !job\.helper_arrived_at;/);
    expect(step).toMatch(/canSayLate \? <JobActionChip key="late" icon=\{Clock\} label="Running late"/);
    expect(step).toMatch(/<RunningLateSheet open=\{lateOpen\} onOpenChange=\{setLateOpen\} jobId=\{job\.id\} posterId=\{job\.customer_id\}/);
  });

  it("FTU-0528: for the hired Helpr the flag reports the listing and points pay or work problems at Report a problem", async () => {
    const onWay = { status: "in_progress", helper_on_the_way_at: "2026-12-03T14:00:00Z", has_active_dispute: false, poster_completed_at: null };
    const { unmount } = render(wrap(<ReportJobControl jobId="j9" posterId="p1" posterFirst="Rhonda" hired job={onWay} />));
    fireEvent.click(screen.getByRole("button", { name: "Report this listing" }));
    const note = await screen.findByText(/Problem with the work or pay\? Use Report a problem on your job card in Jobs, Working\./);
    const link = screen.getByRole("link", { name: "Open my job" });
    expect(link.getAttribute("href")).toBe("/jobs?tab=working&job=j9&open=1");
    expect(note).toBeTruthy();
    unmount();
    // Anyone else keeps "Report this job" with no note.
    render(wrap(<ReportJobControl jobId="j9" posterId="p1" posterFirst="Rhonda" />));
    // V-115 (visual audit 12-03): the bare flag says what it does on hover.
    expect(screen.getByRole("button", { name: "Report this job" }).getAttribute("title")).toBe("Report this job");
    fireEvent.click(screen.getByRole("button", { name: "Report this job" }));
    await screen.findByText(/Also block Rhonda/);
    expect(screen.queryByText(/Problem with the work or pay/)).toBeNull();
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain("posterFirst={posterFirst} hired={isHired} job={job} />");
    expect(es["rep.hiredNote" as keyof typeof es]).toMatch(/Reportar un problema/);
  });

  it("FTU-0388: the fix notice names the Helpr and only real buttons, in English and Spanish", () => {
    const card = code("src/pages/posts/PostedJobCard.tsx");
    expect(card).not.toMatch(/Accept the fix|marked revision as fixed|dispute or complete|mark complete/);
    expect(card).toContain('{t("jp.fixSaysDone", { name: helperName.split(" ")[0] })}');
    expect(card).toContain('consequenceText={t("jp.fixCheckIt")}');
    expect(card).toContain('consequenceText={t("jp.fixWaiting", { name: helperName.split(" ")[0] })}');
    const e = en as Record<string, string>;
    const s = es as Record<string, string>;
    expect(e["jp.fixCheckIt"]).toContain(e["jp.approveRelease"]); // "Approve and release", the button's own words
    expect(s["jp.fixCheckIt"]).toContain(s["jp.approveRelease"]);
    for (const k of ["jp.fixSaysDone", "jp.fixCheckIt", "jp.fixAnswerPassed", "jp.fixWaiting", "jp.fixLate"]) {
      expect(e[k], k).toBeTruthy();
      expect(s[k], k).toBeTruthy();
      expect(e[k]).not.toMatch(/—/);
    }
  });

  it("FTU-0247: only cancelled posts hide, the button is a neutral Hide, it lasts past this session, and Undo brings them back", () => {
    const tab = code("src/pages/posts/PostedJobsTab.tsx");
    expect(tab).not.toMatch(/"disputed"/);
    expect(tab).toContain('return job.status === "cancelled" && postedActivityBucket(job, pendingApplicantCount) !== "needs_you";');
    expect(tab).toContain("if (!canDismiss(job)) return card;");
    expect(tab).toContain('toast(t("jp.bulkHidden"), { action: { label: t("jp.bulkUndo"), onClick: () => bulkDismiss.undismissIds(ids) } });');
    expect(tab).toMatch(/data-bulk-hide-start=""[^>]*onClick=\{\(\) => bulkDismiss\.enterSelectionMode\(\)\}/);

    render(<BulkDismissBar selectedCount={2} onDismiss={() => {}} onCancel={() => {}} />);
    const hide = screen.getByRole("button", { name: "Hide 2 posts from this list" });
    expect(hide.textContent).toBe("Hide");
    expect(hide.getAttribute("style")).not.toMatch(/destructive/);
    expect(code("src/pages/posts/BulkDismissBar.tsx")).not.toMatch(/Trash2/);

    const { result, unmount } = renderHook(() => useBulkDismiss("posted"));
    act(() => result.current.dismissIds(["a", "b"]));
    expect(JSON.parse(localStorage.getItem("activity:dismissed:posted")!)).toEqual(["a", "b"]);
    expect(sessionStorage.getItem("activity:dismissed:posted")).toBeNull();
    act(() => result.current.undismissIds(["a"]));
    expect([...result.current.dismissed]).toEqual(["b"]);
    unmount();
    // A new launch reads it back.
    const again = renderHook(() => useBulkDismiss("posted"));
    expect([...again.result.current.dismissed]).toEqual(["b"]);
    const s = es as Record<string, string>;
    for (const k of ["jp.bulkSelect", "jp.bulkHide", "jp.bulkHideAria", "jp.bulkHideAria1", "jp.bulkHidden", "jp.bulkUndo"]) expect(s[k], k).toBeTruthy();
  });
  it("FTU-0568: the no-applicant push says nobody applied, never \"nobody's been picked\", in English and Spanish", () => {
    const src = readFileSync("supabase/functions/expiring-jobs-push/index.ts", "utf8");
    const fn = src.slice(src.indexOf("export function expiringJobCopy"), src.indexOf("/** Pending applications per job"));
    const copy = new Function(
      `${fn.replace("export function", "function").replace(/: \{ title: string; message: string \}/, "").replace(/\(title: string \| null, waiting: number, when: "day" \| "final"\)/, "(title, waiting, when)")}; return expiringJobCopy;`,
    )() as (t: string | null, n: number, w: "day" | "final") => { message: string };
    expect(copy("Mow", 0, "day").message).toBe('Nobody has applied to "Mow" yet, and it closes in less than 24 hours. Share the link so more Helprs see it.');
    expect(copy(null, 0, "day").message).toBe("Nobody has applied to your job yet, and it closes in less than 24 hours. Share the link so more Helprs see it.");
    expect(copy("Mow", 0, "day").message).not.toMatch(/picked/);
    const shapes = code("supabase/functions/_shared/noticeEs.ts");
    expect(shapes).toContain(`'"{q}" todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean.'`);
    expect(shapes).toContain(`"Su trabajo todavía no tiene solicitudes y vence en menos de 24 horas. Comparta el enlace para que más Helprs lo vean."`);
  });

  it("FTU-0528: a Confirmed, disputed or approved job gets no Report a problem note (the card has no such chip then)", async () => {
    const { cardShowsReportProblem } = await import("@/pages/jobs/jobPage/ReportJobControl");
    const onWay = { status: "in_progress", helper_on_the_way_at: "t", has_active_dispute: false, poster_completed_at: null };
    expect(cardShowsReportProblem(onWay)).toBe(true);
    expect(cardShowsReportProblem({ status: "accepted", helper_on_the_way_at: null })).toBe(false);
    expect(cardShowsReportProblem({ status: "in_progress", helper_on_the_way_at: null })).toBe(false);
    expect(cardShowsReportProblem({ status: "disputed", helper_on_the_way_at: "t" })).toBe(false);
    expect(cardShowsReportProblem({ ...onWay, has_active_dispute: true })).toBe(false);
    // JOB-463 (Q4-73): a withdrawn dispute keeps disputed_at but the card offers Report a problem again.
    expect(cardShowsReportProblem({ ...onWay, disputed_at: "t" })).toBe(true);
    expect(cardShowsReportProblem({ ...onWay, poster_completed_at: "t" })).toBe(false);
    expect(cardShowsReportProblem({ status: "completed", helper_on_the_way_at: "t" })).toBe(false);
    for (const job of [{ status: "accepted", helper_on_the_way_at: null }, { status: "disputed", helper_on_the_way_at: "t", has_active_dispute: true }]) {
      render(wrap(<ReportJobControl jobId="j9" posterId="p1" posterFirst="Rhonda" hired job={job} />));
      fireEvent.click(screen.getByRole("button", { name: "Report this listing" }));
      await screen.findByText(/Also block Rhonda/);
      expect(screen.queryByText(/Report a problem/)).toBeNull();
      expect(screen.queryByRole("link", { name: "Open my job" })).toBeNull();
      cleanup();
    }
  });

  it("FTU-0247: the Hide button shows in the grouped All view too, and hidden posts leave the Cancelled and All counts", async () => {
    const tab = code("src/pages/posts/PostedJobsTab.tsx");
    const btn = tab.slice(tab.indexOf("data-bulk-hide-start") - 300, tab.indexOf("data-bulk-hide-start"));
    expect(btn).toContain("{!bulkDismiss.selectionMode && visibleJobs.some(canDismiss) && (");
    expect(btn).not.toMatch(/groupByStatus/);
    expect(code("src/components/job-card/JobListPage.tsx")).toContain("useActiveCounts(tab, { counts: postedCounts, jobs: postedJobs, pending: pendingApplicantCounts, partial }, appliedCounts)");

    const { countsLessHidden, usePostedCountsLessHidden } = await import("@/components/job-card/postedHiddenCounts");
    type J = Parameters<typeof countsLessHidden>[1][number];
    const job = (id: string, status: string, extra: Record<string, unknown> = {}) => ({ id, status, payment_status: "paid", ...extra }) as unknown as J;
    const jobs = [job("c1", "cancelled"), job("c2", "cancelled"), job("c3", "cancelled"), job("d1", "disputed"), job("o1", "open")];
    const counts = { all: 5, cancelled: 3, waiting: 1, needs_you: 1, done: 0 };
    // A stale id on a disputed job never changes a count (only cancelled posts hide).
    expect(countsLessHidden(counts, jobs, new Set(["c1", "c2", "d1"]))).toMatchObject({ all: 3, cancelled: 1 });
    expect(countsLessHidden(counts, jobs, new Set())).toBe(counts);
    // A cancelled post still in Needs you (a back-out notice waits) can't be hidden, so it stays counted (JOB-201).
    const backOut = [job("n1", "cancelled", { backout_notice: { helper: "Eli" } })];
    expect(countsLessHidden({ all: 1, needs_you: 1 }, backOut, new Set(["n1"]))).toEqual({ all: 1, needs_you: 1 });

    // The header's count and the list read ONE shared set: hiding in the list drops the count at once.
    const { useActiveCounts } = await import("@/components/job-card/postedLeanFirst");
    const hook = renderHook(() => ({
      list: useBulkDismiss("posted"),
      counts: usePostedCountsLessHidden(counts, jobs),
      boxes: useActiveCounts("posted", { counts, jobs, partial: false }, { all: 9 }),
    }));
    expect(hook.result.current.counts.cancelled).toBe(3);
    act(() => hook.result.current.list.dismissIds(["c1", "c2"]));
    expect(hook.result.current.counts).toMatchObject({ all: 3, cancelled: 1 });
    expect(hook.result.current.boxes).toMatchObject({ all: 3, cancelled: 1 }); // the status boxes JobListPage draws
    act(() => hook.result.current.list.undismissIds(["c1"]));
    expect(hook.result.current.counts).toMatchObject({ all: 4, cancelled: 2 });
    hook.unmount();
  });

  it("FTU-1692: no \"near you\" with no known place, and Get started asks a member with no town or ZIP for one (en + es)", async () => {
    const { JobsNearYouList } = await import("@/pages/home/homeDashboard/FirstJobHome");
    const { profileHasTown } = await import("@/pages/home/homeDashboard/profileHasTown");
    const { JOBS_SHELL } = await import("@/components/landing/LandingBrowseShell");
    expect(JOBS_SHELL.title).toBe("Open jobs in Louisiana");
    expect(profileHasTown({ location: null, zip_code: null })).toBe(false);
    expect(profileHasTown({ location: "  ", zip_code: "" })).toBe(false);
    expect(profileHasTown({ location: "Lafayette", zip_code: null })).toBe(true);
    expect(profileHasTown({ location: null, zip_code: "70508" })).toBe(true);
    // No place known (no distance band): the strip says "Open jobs in Louisiana" (train's FTU-1740 nearHeading).
    const near = [{ id: "j1", title: "Mow the yard", budget: 40, urgent_fee: null, helpers_needed: 1, is_group_job: false, date_needed: null, location: "Lafayette, LA", parish: "Lafayette", distance_band: null, pricing_mode: null, helper_fee_flat_cents: null, helper_fee_percent: null }];
    render(wrap(<JobsNearYouList jobs={near} />));
    const section = document.querySelector("[data-home-jobs-near]")!;
    expect(section.getAttribute("aria-label")).toBe("Open jobs in Louisiana");
    expect(section.textContent).not.toMatch(/near you/i);
    cleanup();
    const e = en as Record<string, string>;
    const s = es as Record<string, string>;
    expect(e["home.gs.town"]).toBe("Add your town so we show what's near you.");
    expect(s["home.gs.town"]).toBeTruthy();

    // Get started: the town step only for a member with none (never a step that is already done).
    expect(guideSteps([], true, false, true)).toEqual(["apply", "skills", "list", "post", "photo", "town"]);
    expect(guideSteps([], true, false, false)).not.toContain("town");
    render(wrap(<GetStartedGuide userId="t1" fresh declutterOpen hasPhoto={false} alertsOff={false} noTown />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("0 of 6");
    const step = card.querySelector('[data-checklist-step="town"]')!;
    expect(step.textContent).toContain("Add your town so we show what's near you.");
    expect(step.hasAttribute("data-done")).toBe(false);
    cleanup();
    render(wrap(<GetStartedGuide userId="t2" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    expect((await screen.findByTestId("get-started")).querySelector('[data-checklist-step="town"]')).toBeNull();
    expect(code("src/pages/home/HomeDashboard.tsx")).toContain("noTown={!!profile && !hasTown} />");
  });
  it("FTU-0254: the open card's Applicants button uses the face's words and pending count, and says (0) when nobody applied", async () => {
    const { applicantsPrimaryLabel } = await import("@/pages/posts/postedJobCard/steps/OpenStep");
    expect(applicantsPrimaryLabel({ count: 3, pending: 2 })).toBe("Review 2 applicants");
    expect(applicantsPrimaryLabel({ count: 1, pending: 1 })).toBe("Review 1 applicant");
    expect(applicantsPrimaryLabel({ count: 0, pending: 0 })).toBe("Applicants (0)");
    expect(applicantsPrimaryLabel({ count: 2, pending: 0 })).toBe("Applicants (2)");
    expect(code("src/pages/posts/postedJobCard/steps/OpenStep.tsx")).toContain("label={applicantsPrimaryLabel(applicantsPrimary)}");
    expect(code("src/pages/posts/PostedJobCard.tsx")).toContain("pending: pendingApplicantCounts?.[job.id] ?? 0, onOpen: () => onLoadApplications(job)");
  });

  it("FTU-1710: the open Applicants panel rides in the URL, so Back from a profile opens it again", async () => {
    const { useApplicantsPanelInUrl, useReviewApplicantsDeepLink } = await import("@/components/job-card/useManageDeepLink");
    const seen: string[] = [];
    function Where() {
      const loc = useLocation();
      seen.push(loc.search);
      return null;
    }
    // Opening and closing the panel writes and clears ?panel=.
    const Harness = ({ openId }: { openId: string | null }) => { useApplicantsPanelInUrl(openId); return <Where />; };
    const at = (search: string, el: ReactNode) => <MemoryRouter initialEntries={[`/jobs${search}`]}>{el}</MemoryRouter>;
    const { rerender } = render(at("?tab=posted", <Harness openId={null} />));
    rerender(at("?tab=posted", <Harness openId="j2" />));
    expect(seen[seen.length - 1]).toBe("?tab=posted&panel=j2");
    rerender(at("?tab=posted", <Harness openId={null} />));
    expect(seen[seen.length - 1]).toBe("?tab=posted");
    cleanup();
    // The page that mounts on Back (URL still has ?panel=j1) reopens that job's panel, and the param stays until it opens.
    seen.length = 0;
    const open = vi.fn();
    const Back = ({ jobs }: { jobs: { id: string }[] }) => {
      useReviewApplicantsDeepLink(null, jobs, open as never, () => true);
      useApplicantsPanelInUrl(null);
      return <Where />;
    };
    const back = render(at("?tab=posted&panel=j1", <Back jobs={[]} />));
    expect(seen[seen.length - 1]).toBe("?tab=posted&panel=j1");
    back.rerender(at("?tab=posted&panel=j1", <Back jobs={[{ id: "j1" }]} />));
    expect(open).toHaveBeenCalledWith({ id: "j1" });
    expect(code("src/pages/posts/PostedJobsTab.tsx")).toMatch(/useApplicantsPanelInUrl\(selectedJob\?\.id \?\? null[,)]/);
  });
});
