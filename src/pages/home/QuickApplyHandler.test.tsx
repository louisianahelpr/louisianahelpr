// QuickApplyHandler — the deep-link resolver behind BOTH `/home?quickApply=<id>`
// and `/jobs/<id>` (every signed-in visitor to that route is redirected here).
//
// What these tests prevent: telling a PARTICIPANT that a job they are working
// on — or have already finished — "isn't available to open yet". That is the
// Early Access copy, and it was the only thing a helper got when they opened
// the job-start reminder for a completed job, because the handler's only
// single-row lookup was `open_jobs_browse`, which by construction shows OPEN,
// funded, early-access-released jobs and nothing else. Prod carries 34
// `/jobs/<id>` notification rows and all of them are addressed to a party.
//
// And, since 2026-09-11: that a resolvable job OPENS THE JOB SHEET rather than
// raising a toast about itself (owner). The first describe holds that — one
// test for the feed hit, one for the fetch, one for the single error toast —
// plus the param strip, because a `quickApply` left in the URL is a link that
// can replay.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QuickApplyHandler } from "./QuickApplyHandler";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateMock };
});

const toastMock = vi.fn();
const toastErrorMock = vi.fn();
vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => toastMock(...args), {
    error: (...args: unknown[]) => toastErrorMock(...args),
  }),
}));

vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

// One canned response per table, so a test says only what each lookup returns
// and the handler's ORDER of lookups is what's under test.
const responses = new Map<string, { data: unknown; error: unknown }>();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () =>
            responses.get(table) ?? { data: null, error: null },
        }),
      }),
    }),
  },
}));

const openJobMock = vi.fn();
const handledMock = vi.fn();

const USER = { id: "helper-1" } as unknown as Parameters<typeof QuickApplyHandler>[0]["user"];
const JOB_ID = "job-abc";

function renderHandler(allJobs: Parameters<typeof QuickApplyHandler>[0]["allJobs"] = []) {
  return render(
    <MemoryRouter>
      <QuickApplyHandler
        searchParams={new URLSearchParams(`quickApply=${JOB_ID}`)}
        user={USER}
        allJobs={allJobs}
        onOpenJob={openJobMock}
        onHandled={handledMock}
      />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  responses.clear();
  navigateMock.mockClear();
  toastMock.mockClear();
  toastErrorMock.mockClear();
  openJobMock.mockClear();
  handledMock.mockClear();
});

describe("QuickApplyHandler — the deep link opens the job sheet", () => {
  it("opens the sheet for a job already in the feed, and never toasts it", async () => {
    const job = {
      id: JOB_ID, title: "Haul brush", budget: 80, customer_id: "poster-9",
      status: "open", description: "", category: "yard", date_needed: null,
      location: null, created_at: "2026-09-10T00:00:00Z",
    } as unknown as Parameters<typeof QuickApplyHandler>[0]["allJobs"][number];

    renderHandler([job]);

    await waitFor(() => expect(openJobMock).toHaveBeenCalledWith(job));
    // THE regression this replaces: a sonner toast standing in for the sheet.
    expect(toastMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
    // …and the param is dropped, so nothing replays the link.
    expect(handledMock).toHaveBeenCalled();
  });

  it("sends the POSTER to their own post when the job is ALREADY in the feed", async () => {
    // The same DH-001 answer as the fetched branch, on the path an owner
    // tapping their own Share link hits most often — their job is on the
    // loaded page, so the fetch never runs. Measured 2026-09-21: deleting this
    // branch left every test in this file green, and the poster got the apply
    // sheet for their own post.
    const mine = {
      id: JOB_ID, title: "Haul brush", budget: 80, customer_id: "helper-1",
      status: "open", description: "", category: "yard", date_needed: null,
      location: null, created_at: "2026-09-10T00:00:00Z",
    } as unknown as Parameters<typeof QuickApplyHandler>[0]["allJobs"][number];

    renderHandler([mine]);

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith(
        `/posts?highlight=${JOB_ID}`,
        { replace: true },
      ),
    );
    expect(openJobMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("refuses a feed job that is no longer open rather than opening a sheet on it", async () => {
    // A stale feed page can still hold a job that has since been filled. The
    // sheet's apply form would be a dead end, so this is the one feed case
    // that still earns a toast. Also unguarded until 2026-09-21.
    const filled = {
      id: JOB_ID, title: "Haul brush", budget: 80, customer_id: "poster-9",
      status: "in_progress", description: "", category: "yard", date_needed: null,
      location: null, created_at: "2026-09-10T00:00:00Z",
    } as unknown as Parameters<typeof QuickApplyHandler>[0]["allJobs"][number];

    renderHandler([filled]);

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(String(toastErrorMock.mock.calls[0][0])).toMatch(/isn't accepting applications/i);
    expect(openJobMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(handledMock).toHaveBeenCalled();
  });

  it("fetches a job that is NOT in the feed and opens the sheet on that row", async () => {
    responses.set("open_jobs_browse", {
      data: { id: JOB_ID, title: "Move a couch", budget: 120, customer_id: "poster-9", status: "open" },
      error: null,
    });

    renderHandler();

    await waitFor(() => expect(openJobMock).toHaveBeenCalledTimes(1));
    expect(openJobMock.mock.calls[0][0]).toMatchObject({ id: JOB_ID, title: "Move a couch" });
    expect(toastMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(handledMock).toHaveBeenCalled();
  });

  it("hands an id Browse and the party read both miss to the job page — no toast, no sheet", async () => {
    responses.set("open_jobs_browse", { data: null, error: null });
    responses.set("jobs", { data: null, error: null });

    renderHandler();

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(`/jobs/${JOB_ID}`, { replace: true }));
    expect(openJobMock).not.toHaveBeenCalled();
    expect(toastMock).not.toHaveBeenCalled();
    expect(toastErrorMock).not.toHaveBeenCalled();
  });
});

describe("QuickApplyHandler — a job the browse view cannot show", () => {
  it("sends the ASSIGNED HELPER to their own job instead of the Early Access error", async () => {
    // The reported case: a completed job. `open_jobs_browse` misses it (not
    // open), but RLS on `jobs` hands the row to the helper who worked it.
    responses.set("open_jobs_browse", { data: null, error: null });
    responses.set("jobs", {
      data: { id: JOB_ID, customer_id: "poster-9", helper_id: "helper-1" },
      error: null,
    });

    renderHandler();

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith(
        `/jobs?job=${JOB_ID}`,
        { replace: true },
      ),
    );
    // The failure this file exists for: any error toast at all on this path.
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  it("sends the POSTER to their own post", async () => {
    responses.set("open_jobs_browse", { data: null, error: null });
    responses.set("jobs", {
      data: { id: JOB_ID, customer_id: "helper-1", helper_id: "someone-else" },
      error: null,
    });

    renderHandler();

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith(
        `/posts?highlight=${JOB_ID}`,
        { replace: true },
      ),
    );
    expect(toastErrorMock).not.toHaveBeenCalled();
  });

  /* #32 (deep audit 11-22): a Helpr with a PENDING APPLICATION on an open job is neither in Browse (for them) nor a
   * party row, and this handler told them "it may have been filled or taken down" while /jobs/<id> opened the job
   * fine. The class: the handler never decides a job is gone on its own; every miss goes to the job page, whose one
   * resolver (fetchJobPage: application, pending offer, then "isn't available") answers.
   * @mutate src/pages/home/QuickApplyHandler.tsx | navigate(`/jobs/${encodeURIComponent(quickApplyId)}`, { replace: true }); | failWith("We can't open this job right now — it may have been filled or taken down.");
   */
  it("an applicant (or anyone Browse and the party read miss) is sent to the job page, never told it is gone", async () => {
    responses.set("open_jobs_browse", { data: null, error: null });
    responses.set("jobs", { data: null, error: null });

    renderHandler();

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(`/jobs/${JOB_ID}`, { replace: true }));
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(openJobMock).not.toHaveBeenCalled();
  });

  it("reports a failed participant lookup as a load failure, not as 'no such job'", async () => {
    // A dropped error here would misreport a network/permission failure as a
    // missing job — the read-side twin of the zero-row write trap.
    responses.set("open_jobs_browse", { data: null, error: null });
    responses.set("jobs", { data: null, error: { message: "network down" } });

    renderHandler();

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledTimes(1));
    expect(String(toastErrorMock.mock.calls[0][0])).toMatch(/Check your connection/i);
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

// The participant fallback is the whole reason this file exists: a job the
// browse view cannot show, opened by the person working it. Send them to the
// poster's surface instead and they land on a screen their job cannot appear on.
// @mutate src/pages/home/QuickApplyHandler.tsx | navigate(`/jobs?job=${encodeURIComponent(quickApplyId)}`, { replace: true }); | goToOwnPost(quickApplyId);
// The feed-hit branches, which were unguarded entirely until 2026-09-21: both
// `if (false)`-ed out with every test in this file still green.
// @mutate src/pages/home/QuickApplyHandler.tsx | if (feedJob.customer_id === userId) { | if (false) {
// @mutate src/pages/home/QuickApplyHandler.tsx | } else if (feedJob.status && !takesApplications(feedJob)) { | } else if (false) {
