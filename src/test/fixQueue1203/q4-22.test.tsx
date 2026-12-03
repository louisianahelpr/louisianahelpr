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
 *
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (alertsOff === true && (picks.length === 0 \|\| picks.includes("earn"))) out.push("alerts"); |   if (picks.length === 0 \|\| picks.includes("earn")) out.push("alerts");
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   if (facts.isPending \|\| !alertsKnown) { |   if (!facts.data \|\| alertsOff === null) {
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |   const alertsKnown = alertsOff !== null \|\| firstJobRead.isError; |   const alertsKnown = alertsOff !== null;
 * @mutate supabase/functions/expiring-jobs-push/index.ts | nobody's been picked yet. Share the link so more Helprs see it.` | nobody's been picked yet. Boost it so more Helprs see it.`
 * @mutate src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx | ${onBoost ? "Share the link or boost it" : "Share the link"} | Share the link or boost it
 * @mutate src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx |         canSayLate ? <JobActionChip | false ? <JobActionChip
 * @mutate src/components/job-card/RunningLateSheet.tsx | a message right away saying you're about {minutes} minutes late. | a message right away with your new arrival time.
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx | ariaLabel={hired ? t("rep.listingAria") : "Report this job"} | ariaLabel="Report this job"
 * @mutate src/pages/jobs/jobPage/ReportJobControl.tsx |             note={hired ? { | note={false ? {
 * @mutate src/pages/jobs/jobPage/JobPage.tsx | posterFirst={posterFirst} hired={isHired} /> | posterFirst={posterFirst} />
 * @mutate src/pages/posts/PostedJobCard.tsx | consequenceText={t("jp.fixCheckIt")} | consequenceText="Accept the fix, or dispute. If you haven't answered by then, Helpr support steps in."
 * @mutate src/pages/posts/PostedJobsTab.tsx |       if (j.status !== "cancelled") return true; |       if (j.status !== "cancelled" && j.status !== "disputed") return true;
 * @mutate src/pages/posts/PostedJobsTab.tsx |     const isCancelled = job.status === "cancelled"; |     const isCancelled = job.status === "cancelled" \|\| job.status === "disputed";
 * @mutate src/pages/posts/useBulkDismiss.ts |       localStorage.setItem(storageKey | sessionStorage.setItem(storageKey
 * @mutate src/pages/posts/BulkDismissBar.tsx |             {t("jp.bulkHide")} |             Dismiss
 */
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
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
    expect(guideSteps([], true, false)).toEqual(["apply", "list", "post", "photo"]);
    expect(guideSteps(["earn"], true, false)).not.toContain("alerts");
    expect(guideSteps(["earn"], true, true)).toEqual(["apply", "photo", "alerts"]);
    render(wrap(<GetStartedGuide userId="n1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("0 of 4");
    expect(card.querySelector('[data-checklist-step="alerts"]')).toBeNull();
    cleanup();
    render(wrap(<GetStartedGuide userId="n2" fresh declutterOpen hasPhoto={false} alertsOff />));
    const off = await screen.findByTestId("get-started");
    expect(off.textContent).toContain("0 of 5");
    expect(off.querySelector('[data-checklist-step="alerts"]')?.hasAttribute("data-done")).toBe(false);
  });

  it("FTU-0078: a failed count read or a failed first-job read still draws the checklist, never a blank box", async () => {
    db.fail = new Set(["applications", "jobs", "declutter_items", "declutter_watchlist"]);
    const { container } = render(wrap(<GetStartedGuide userId="e1" fresh declutterOpen hasPhoto={false} alertsOff={false} />));
    const card = await screen.findByTestId("get-started");
    expect(card.textContent).toContain("0 of 4");
    expect(container.querySelector("[data-get-started-loading]")).toBeNull();
    cleanup();
    // Home's first-job read failed: alertsOff stays null. Its query's error state lets the checklist draw.
    db.fail = new Set();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await client.prefetchQuery({ queryKey: ["home", "first-job-state", "e2"], queryFn: () => Promise.reject(new Error("offline")) });
    expect(client.getQueryState(["home", "first-job-state", "e2"])?.status).toBe("error");
    render(wrap(<GetStartedGuide userId="e2" fresh declutterOpen hasPhoto={false} alertsOff={null} />, client));
    expect((await screen.findByTestId("get-started")).textContent).toContain("0 of 4");
    cleanup();
    // While that read is still out, the placeholder holds the space (unchanged).
    const { container: c3 } = render(wrap(<GetStartedGuide userId="e3" fresh declutterOpen hasPhoto={false} alertsOff={null} />));
    await new Promise((r) => setTimeout(r, 20));
    expect(c3.querySelector("[data-get-started-loading]")).not.toBeNull();
  });

  it("FTU-0244: the no-applicant expiring push and the quiet Applicants line never offer a Boost the iPhone app can't sell", () => {
    const src = readFileSync("supabase/functions/expiring-jobs-push/index.ts", "utf8");
    const fn = src.slice(src.indexOf("export function expiringJobCopy"), src.indexOf("/** Pending applications per job"));
    const copy = new Function(
      `${fn.replace("export function", "function").replace(/: \{ title: string; message: string \}/, "").replace(/\(title: string \| null, waiting: number, when: "day" \| "final"\)/, "(title, waiting, when)")}; return expiringJobCopy;`,
    )() as (t: string | null, n: number, w: "day" | "final") => { message: string };
    expect(copy("Mow", 0, "day").message).toBe(`"Mow" expires in less than 24 hours and nobody's been picked yet. Share the link so more Helprs see it.`);
    expect(copy(null, 0, "day").message).not.toMatch(/boost/i);
    // Spanish readers get it too (noticeEs shapes, matched whole).
    const shapes = code("supabase/functions/_shared/noticeEs.ts");
    expect(shapes).toContain(`'"{q}" expires in less than 24 hours and nobody\\'s been picked yet. Share the link so more Helprs see it.'`);
    expect(shapes).toContain(`"Your job expires in less than 24 hours and nobody's been picked yet. Share the link so more Helprs see it."`);
    // The Applicants quiet body says "boost it" only where a Boost can be bought.
    expect(code("src/pages/posts/postedJobs/applicantsPanel/ApplicantsStates.tsx")).toContain('${onBoost ? "Share the link or boost it" : "Share the link"} to reach more Helprs.');
  });

  it("FTU-0517: Running late stays on the en-route card until arrival, and the sheet says how late, not a new time", () => {
    render(<RunningLateSheet open onOpenChange={() => {}} jobId="j1" posterId="p1" posterName="Lexi Lambert" userId="h1" />);
    expect(screen.getByText("Lexi gets a message right away saying you're about 10 minutes late.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "20 min" }));
    expect(screen.getByText("Lexi gets a message right away saying you're about 20 minutes late.")).toBeTruthy();
    expect(screen.queryByText(/new arrival time/)).toBeNull();
    const step = code("src/pages/jobs/appliedJobCard/steps/EnRouteStep.tsx");
    expect(step).toMatch(/const canSayLate = !!job\.customer_id && !job\.helper_arrived_at;/);
    expect(step).toMatch(/canSayLate \? <JobActionChip key="late" icon=\{Clock\} label="Running late"/);
    expect(step).toMatch(/<RunningLateSheet open=\{lateOpen\} onOpenChange=\{setLateOpen\} jobId=\{job\.id\} posterId=\{job\.customer_id\}/);
  });

  it("FTU-0528: for the hired Helpr the flag reports the listing and points pay or work problems at Report a problem", async () => {
    const { unmount } = render(wrap(<ReportJobControl jobId="j9" posterId="p1" posterFirst="Rhonda" hired />));
    fireEvent.click(screen.getByRole("button", { name: "Report this listing" }));
    const note = await screen.findByText(/Problem with the work or pay\? Use Report a problem on your job card in Jobs, Working\./);
    const link = screen.getByRole("link", { name: "Open my job" });
    expect(link.getAttribute("href")).toBe("/jobs?tab=working&job=j9&open=1");
    expect(note).toBeTruthy();
    unmount();
    // Anyone else keeps "Report this job" with no note.
    render(wrap(<ReportJobControl jobId="j9" posterId="p1" posterFirst="Rhonda" />));
    fireEvent.click(screen.getByRole("button", { name: "Report this job" }));
    await screen.findByText(/Also block Rhonda/);
    expect(screen.queryByText(/Problem with the work or pay/)).toBeNull();
    expect(code("src/pages/jobs/jobPage/JobPage.tsx")).toContain("posterFirst={posterFirst} hired={isHired} />");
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
    expect(tab).toContain('const isCancelled = job.status === "cancelled";');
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
});
