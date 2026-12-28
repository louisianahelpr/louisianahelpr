/**
 * Fix queue 12-03, packet Q1-09, JOB-001: every job alert ("New job posted" from deliver_parish_match_alert, the
 * saved-search alert, native push taps) links /home?job=<id>, forwarded to /jobs?tab=browse&job=<id>. useDetailJob
 * opened the job only when it was on the feed pages already loaded, so a job past page 1, or one filled, cancelled or
 * expired, opened nothing, said nothing and left ?job= in the URL. Once the first page has settled it now reads the
 * job once (fetchJobForPin): it opens it, or says it isn't open anymore and drops the param.
 *
 * @mutate src/pages/home/useDetailJob.ts |     if (!feedSettled) return; |     return;
 * @mutate src/pages/home/useDetailJob.ts |         toast.error(wordInLang("jobs.linkJobGone", "That job isn’t open anymore."));\n        dropParam(); |         void 0;
 * @mutate src/pages/home/useDetailJob.ts |         if (job && !blocked) { |         if (job) {
 *
 * Review follow-up: the direct read skipped the feed's blocked-poster rule, so a link to a job by someone the viewer
 * blocked (or who blocked the viewer) opened it. It is now treated as not open, like the feed.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { EnrichedJob } from "@/components/dashboard/types";

const state = vi.hoisted(() => ({
  fetchAnswer: null as unknown,
  fetchError: null as unknown,
  fetched: [] as string[],
  toasts: [] as string[],
}));

vi.mock("@/components/browseMap/fetchJobForPin", () => ({
  fetchJobForPin: async (id: string) => {
    state.fetched.push(id);
    if (state.fetchError) throw state.fetchError;
    return state.fetchAnswer;
  },
}));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => { state.toasts.push(m); }, success: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));

const { useDetailJob } = await import("@/pages/home/useDetailJob");

const JOB = "40000000-0000-4000-8000-000000000004";
const onPage = { id: "50000000-0000-4000-8000-000000000005", title: "On page one" } as unknown as EnrichedJob;
const pastPage = { id: JOB, title: "Mow the back lot" } as unknown as EnrichedJob;

function mount(feedSettled: boolean, blockedUserIds?: ReadonlySet<string>) {
  let params = new URLSearchParams(`tab=browse&job=${JOB}`);
  const setSearchParams = vi.fn((fn: (p: URLSearchParams) => URLSearchParams) => { params = fn(params); });
  const hook = renderHook(
    ({ settled }: { settled: boolean }) =>
      useDetailJob({
        containerRef: { current: null },
        searchParams: params,
        setSearchParams: setSearchParams as unknown as Parameters<typeof useDetailJob>[0]["setSearchParams"],
        allJobs: [onPage],
        feedSettled: settled,
        blockedUserIds,
      }),
    { initialProps: { settled: feedSettled }, wrapper: MemoryRouter },
  );
  return { hook, setSearchParams, params: () => params };
}

beforeEach(() => {
  state.fetchAnswer = null;
  state.fetchError = null;
  state.fetched = [];
  state.toasts = [];
});

describe("Q1-09 JOB-001", () => {
  it("JOB-001: a ?job= link for a job not on the loaded page opens it, or says it isn't open and drops ?job=", async () => {
    // Not settled yet: no read (the feed may still bring it).
    const waiting = mount(false);
    expect(state.fetched).toEqual([]);
    expect(waiting.hook.result.current.detailJob).toBeNull();
    // The feed settles without it: one read, and the job opens.
    state.fetchAnswer = pastPage;
    waiting.hook.rerender({ settled: true });
    await waitFor(() => expect(waiting.hook.result.current.detailJob?.id).toBe(JOB));
    expect(state.fetched).toEqual([JOB]);
    expect(state.toasts).toEqual([]);
    waiting.hook.unmount();

    // Gone (filled, cancelled, expired): told so, and ?job= is dropped.
    state.fetched = [];
    state.fetchAnswer = null;
    const gone = mount(true);
    await waitFor(() => expect(state.toasts).toEqual(["That job isn’t open anymore."]));
    expect(gone.params().get("job")).toBeNull();
    expect(gone.params().get("tab")).toBe("browse");
    expect(gone.hook.result.current.detailJob).toBeNull();
    expect(state.fetched).toEqual([JOB]);
    gone.hook.unmount();

    // A failed read says so too, never a dead tap.
    state.toasts = [];
    state.fetchError = new Error("network down");
    const failed = mount(true);
    await waitFor(() => expect(state.toasts).toEqual(["Couldn’t open that job. Check your connection and try again."]));
    expect(failed.params().get("job")).toBeNull();
  });

  it("JOB-001 follow-up: a linked job by a blocked poster is treated as not open, like the feed", async () => {
    const POSTER = "60000000-0000-4000-8000-000000000006";
    state.fetchAnswer = { ...pastPage, customer_id: POSTER };
    const blocked = mount(true, new Set([POSTER]));
    await waitFor(() => expect(state.toasts).toEqual(["That job isn’t open anymore."]));
    expect(blocked.hook.result.current.detailJob).toBeNull();
    expect(blocked.params().get("job")).toBeNull();
    expect(state.fetched).toEqual([JOB]);
    blocked.hook.unmount();

    // Someone else's block list does not hide it.
    state.toasts = [];
    state.fetched = [];
    const open = mount(true, new Set(["70000000-0000-4000-8000-000000000007"]));
    await waitFor(() => expect(open.hook.result.current.detailJob?.id).toBe(JOB));
    expect(state.toasts).toEqual([]);
  });
});
