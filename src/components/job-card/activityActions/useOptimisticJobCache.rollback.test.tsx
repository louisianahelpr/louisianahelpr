/**
 * JOB-225 (Jobs deep audit 12-03): an optimistic card patch could be overwritten by a refetch already in flight, and a
 * rollback re-set the whole pre-patch core, throwing away fresher data a refetch brought in meanwhile.
 *
 * @mutate src/components/job-card/activityActions/useOptimisticJobCache.ts |         if (had) void queryClient.cancelQueries({ queryKey: key, exact: true }); |         void had;
 * @mutate src/components/job-card/activityActions/useOptimisticJobCache.ts |           prev ? { ...prev, postedJobs: prev.postedJobs.map((j) => (j.id === jobId ? { ...j, ...old } : j)) } : prev, |           ({ postedJobs: [] }) as never,
 */
import { describe, expect, it } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import type { PostedActivity } from "@/hooks/useActivityData";
import { useOptimisticJobCache } from "./useOptimisticJobCache";

const uid = "u-1";
type Row = { id: string; status: string; title: string };
const core = (jobs: Row[]) => ({ postedJobs: jobs }) as unknown as PostedActivity;
const rows = (qc: QueryClient) => qc.getQueryData<PostedActivity>(queryKeys.activity.posted(uid))!.postedJobs as unknown as Row[];

function setup() {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  const { result } = renderHook(() => useOptimisticJobCache({ id: uid } as never), { wrapper });
  return { qc, api: result.current };
}

describe("JOB-225: optimistic patches survive an in-flight refetch, and a rollback restores only the job's fields", () => {
  it("a refetch in flight when the patch lands is cancelled, so the card does not flip back", async () => {
    const { qc, api } = setup();
    qc.setQueryData(queryKeys.activity.posted(uid), core([{ id: "j1", status: "accepted", title: "Old" }]));
    let release: (v: PostedActivity) => void = () => {};
    const inflight = qc.fetchQuery({
      queryKey: queryKeys.activity.posted(uid),
      queryFn: () => new Promise<PostedActivity>((r) => { release = r; }),
      staleTime: 0,
    }).catch(() => undefined);
    api.optimisticallyPatchJob("j1", { status: "in_progress" } as never);
    release(core([{ id: "j1", status: "accepted", title: "Old" }]));
    await inflight;
    expect(rows(qc)[0].status).toBe("in_progress");
  });

  it("rollback puts back the patched field and keeps fresher data", () => {
    const { qc, api } = setup();
    qc.setQueryData(queryKeys.activity.posted(uid), core([{ id: "j1", status: "accepted", title: "Old" }, { id: "j2", status: "open", title: "Two" }]));
    const snap = api.optimisticallyPatchJob("j1", { status: "in_progress" } as never);
    // A refetch lands meanwhile with a new title on j1 and a new job.
    qc.setQueryData(queryKeys.activity.posted(uid), core([{ id: "j1", status: "in_progress", title: "Renamed" }, { id: "j2", status: "open", title: "Two" }, { id: "j3", status: "open", title: "New" }]));
    api.rollbackActivity(snap);
    const r = rows(qc);
    expect(r.map((j) => j.id)).toEqual(["j1", "j2", "j3"]);
    expect(r[0]).toEqual({ id: "j1", status: "accepted", title: "Renamed" });
  });
});
