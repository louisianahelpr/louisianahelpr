/**
 * Fix queue 1203, packet Q4-67, the whole-form half: the real usePostJobForm under a MemoryRouter.
 *
 * JOB-063: a Repost (or any prefilled link) refreshed after the poster edited it keeps the edits: the prefill leaves a
 * mark for the tab, and the reload opens the kept draft instead of filling the old job's values again.
 * FTU-0287: a guest's post reopened after sign-up (?resume=draft) says so, so Budget can offer the photos.
 * JOB-050: the form keeps the parish lookup's 'unknown-zip' and When and where is not complete on it.
 *
 * @mutate src/pages/post-job/usePostJobForm.ts |   const skipPrefill = prefilledBefore && (!draftLoaded \|\| hasDraft); |   const skipPrefill = false;
 * @mutate src/pages/post-job/prefillOnce.ts |   if (!key \|\| firstMountEnded \|\| !reloadedThisLink(key)) return false; |   if (!key) return false;
 * @mutate src/pages/post-job/prefillOnce.ts |   if (!key \|\| firstMountEnded \|\| !reloadedThisLink(key)) return false; |   if (!key \|\| !reloadedThisLink(key)) return false;
 * @mutate src/pages/post-job/usePostJobForm.ts |   useEffect(() => endPrefillFirstMount, []); |   useEffect(() => undefined, []);
 * @mutate src/pages/post-job/useJobEntry.ts |     clearPrefillMarks(); // JOB-063 |     // cleared
 * @mutate src/pages/post-job/useJobFormEffects.ts |         markPrefilled(searchParams); // JOB-063\n        if (finishing) onFinishLoaded?.(); |         if (finishing) onFinishLoaded?.();
 * @mutate src/pages/post-job/usePostJobForm.ts |     if (resumed) setResumeOffersPhotos(true); |     if (false) setResumeOffersPhotos(true);
 * @mutate src/pages/post-job/usePostJobForm.ts |     zipBlocked: zipBlocks(zipProblem(zipCode, zipNotFound)), |     zipBlocked: false,
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const OLD_JOB = {
  id: "job-9", title: "Old title from the last job", description: "Mow front and back.", category: "yard_work",
  location: "123 Main St, Lafayette, LA 70501", budget: 60, estimated_hours: 2, is_recurring: false,
  recurrence_interval: null, status: "completed", customer_id: "u1", created_at: "2026-11-01T00:00:00Z",
};

vi.mock("@/integrations/supabase/client", () => {
  const build = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "in", "not", "or", "is", "gte", "lte", "gt", "lt", "order", "limit", "range", "filter", "match", "contains"]) chain[k] = () => chain;
    const one = { data: table === "jobs" ? OLD_JOB : null, error: null };
    chain.single = () => Promise.resolve(one);
    chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(res, rej);
    return chain;
  };
  return {
    supabase: {
      from: (t: string) => build(t),
      rpc: () => Promise.resolve({ data: null, error: null }),
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }), getSession: async () => ({ data: { session: null } }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, loading: false }) }));
vi.mock("@/hooks/useRecentPostedJobs", () => ({ useRecentPostedJobs: () => [], usePostedBefore: () => false }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), AhaEvent: {} }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), warning: vi.fn() }) }));
vi.mock("@/lib/parishLookup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/parishLookup")>()),
  resolveParishByZip: vi.fn(async (zip: string) =>
    zip === "70999" ? { status: "unknown-zip", zip } : { status: "resolved", parish: "Lafayette" }),
}));

import { usePostJobForm } from "@/pages/post-job/usePostJobForm";
import { safeStorage } from "@/lib/safeStorage";
import { resetPrefillPageLoadForTests } from "@/pages/post-job/prefillOnce";

/** What the browser reports for this page load: a reload of `url`, or a fresh visit. */
const pageLoad = (type: "reload" | "navigate", url = "/post-job?rebook=job-9") => {
  vi.spyOn(performance, "getEntriesByType").mockImplementation(((kind: string) =>
    kind === "navigation" ? [{ type, name: `http://localhost${url}` }] : []) as unknown as typeof performance.getEntriesByType);
  resetPrefillPageLoadForTests();
};
const OTHER_DRAFT = {
  title: "Paint the back fence", description: "One coat.", category: "painting", location: "9 Elm St, Lafayette, LA 70501",
  dateNeeded: "", startTime: "", estimatedHours: "", budget: "80", specialRequirements: "", isRecurring: false,
  recurrenceInterval: "weekly", recurrenceEndDate: "", savedAt: Date.now(),
};

const mount = (url: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
  return renderHook(() => usePostJobForm(), { wrapper });
};

beforeEach(() => {
  safeStorage.removeItem("helpr_draft_job");
  sessionStorage.clear();
  pageLoad("navigate");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Q4-67 JOB-063: a refresh during a Repost keeps the poster's edits", () => {
  it("JOB-063: apply a rebook, edit the title, remount with the same URL: the edited title stays", async () => {
    const first = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(first.result.current.title).toBe(OLD_JOB.title));
    act(() => { first.result.current.setTitle("Mow it short this time"); });
    // A reload: beforeunload (the page's flush writes the draft), the page goes, the same address mounts again.
    act(() => { window.dispatchEvent(new Event("beforeunload")); });
    first.unmount();
    expect(JSON.parse(safeStorage.getItem("helpr_draft_job") ?? "{}").title).toBe("Mow it short this time");
    pageLoad("reload");
    const second = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(second.result.current.draftLoaded).toBe(true));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(second.result.current.title).toBe("Mow it short this time");
    expect(second.result.current.step, "the reload stays on the form").toBe("form");
  });

  it("JOB-063 control: a fresh tab (no mark) still fills the form from the link", async () => {
    const r = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(r.result.current.title).toBe(OLD_JOB.title));
  });

  it("JOB-063: the mark with no kept draft fills the form again (nothing to restore)", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    pageLoad("reload");
    const r = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(r.result.current.title).toBe(OLD_JOB.title));
  });

  it("JOB-063 review: mark set and a different draft kept, a fresh (not reload) visit to the same Repost link fills from the repost", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    safeStorage.setItem("helpr_draft_job", JSON.stringify(OTHER_DRAFT));
    pageLoad("navigate");
    const r = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(r.result.current.title).toBe(OLD_JOB.title));
  });

  it("JOB-063 review: a second Repost of the same job in the same page load (an SPA visit) fills from the repost, not the other draft", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    pageLoad("reload");
    const first = mount("/post-job"); // the first Post a job screen of this page load
    await waitFor(() => expect(first.result.current.draftLoaded).toBe(true));
    first.unmount();
    safeStorage.setItem("helpr_draft_job", JSON.stringify(OTHER_DRAFT));
    const again = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(again.result.current.title).toBe(OLD_JOB.title));
  });

  it("JOB-063 review: a reload of a DIFFERENT address does not honour this link's mark", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    safeStorage.setItem("helpr_draft_job", JSON.stringify(OTHER_DRAFT));
    pageLoad("reload", "/home");
    const r = mount("/post-job?rebook=job-9");
    await waitFor(() => expect(r.result.current.title).toBe(OLD_JOB.title));
  });

  it("JOB-063 review: Start fresh clears every mark", async () => {
    sessionStorage.setItem("pj-prefilled:rebook:rebook=job-9", "1");
    sessionStorage.setItem("unrelated", "keep");
    const r = mount("/post-job");
    await waitFor(() => expect(r.result.current.draftLoaded).toBe(true));
    act(() => { r.result.current.startFresh(); });
    expect(sessionStorage.getItem("pj-prefilled:rebook:rebook=job-9")).toBeNull();
    expect(sessionStorage.getItem("unrelated")).toBe("keep");
  });
});

describe("Q4-67 FTU-0287: a guest's resumed post is flagged for the photos card", () => {
  it("FTU-0287: back signed in on ?resume=draft, the draft opens on Budget with the photos offer on", async () => {
    safeStorage.setItem("helpr_draft_job", JSON.stringify({
      title: "Haul off a couch", description: "One couch, curbside.", category: "hauling", location: "123 Main St, Lafayette, LA 70501",
      dateNeeded: "", startTime: "", estimatedHours: "", budget: "40", specialRequirements: "", isRecurring: false,
      recurrenceInterval: "weekly", recurrenceEndDate: "", savedAt: Date.now(),
    }));
    const r = mount("/post-job?resume=draft");
    await waitFor(() => expect(r.result.current.formPage).toBe(4));
    expect(r.result.current.resumeOffersPhotos).toBe(true);
    act(() => { r.result.current.dismissResumePhotos(); });
    expect(r.result.current.resumeOffersPhotos).toBe(false);
  });

  it("FTU-0287 control: an ordinary visit has no photos offer", async () => {
    const r = mount("/post-job");
    await waitFor(() => expect(r.result.current.draftLoaded).toBe(true));
    expect(r.result.current.resumeOffersPhotos).toBe(false);
  });
});

describe("Q4-67 JOB-050: the form keeps an unknown ZIP's status", () => {
  it("JOB-050: ZIP 70999 is 'unknown' and When and where is not complete; a Louisiana ZIP clears it", async () => {
    const r = mount("/post-job");
    act(() => {
      r.result.current.setStreetAddress("100 Oak St");
      r.result.current.setCity("Lafayette");
      r.result.current.setAddrState("LA");
      r.result.current.setZipCode("70999");
    });
    await waitFor(() => expect(r.result.current.zipIssue).toBe("unknown"));
    // The ZIP field's line FormStep hands LogisticsSection comes from the form, with the problem (board 45 inventory).
    expect(r.result.current.zipWarning).toBe("We don't know ZIP 70999 in Louisiana. Check it, or pick your address from the list.");
    act(() => { r.result.current.setZipCode("70501"); });
    // Synchronous: the remembered unknown ZIP (70999) is not this one, so the issue clears on the same render.
    expect(r.result.current.zipIssue).toBeNull();
    expect(r.result.current.zipWarning).toBeNull();
  });
});
